// OUTLAWS Auto-Clicker — background service worker
// Owns the schedule and walks the Outlook tab(s) through the target folders.

const ALARM_INTERVAL = "outlaws-interval";
const ALARM_PREFIX_TIME = "outlaws-time-";   // one alarm per daily time
const ALARM_PREFIX_RETRY = "outlaws-retry-"; // a run put off because the user was busy

const OUTLOOK_URLS = [
  "https://outlook.cloud.microsoft/*",
  "https://outlook.office.com/*",
  "https://outlook.office365.com/*",
  "https://outlook.live.com/*"
];

const STEP_TIMEOUT_MS = 5000;     // a healthy tab answers in milliseconds
const FOLDERS_WAIT_MS = 3000;     // wait for the folder list in an open tab
const WAKE_WAIT_MS = 40000;       // ... and in a tab that had to be reloaded
const RETRY_MIN = 2;              // user busy: try again after this many minutes
const MAX_RETRIES = 5;

const DEFAULTS = {
  enabled: false,
  mode: "interval",          // "interval" | "times"
  intervalMin: 30,           // default: every 30 minutes
  times: ["09:00", "13:00", "17:00"], // used when mode === "times"
  targets: ["Inbox", "Sent Items", "Drafts"],
  waitWhenBusy: true,        // hold back while the user is working in Outlook
  stepDelayMs: 900,          // pause between clicks
  startedAt: null,           // when Start was last pressed
  checksDone: 0,             // since then: checks that clicked something ...
  checksSkipped: 0,          // ... and checks that couldn't
  lastRun: null,
  lastStatus: ""
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Settings -----------------------------------------------------------

async function getSettings() {
  const s = await chrome.storage.local.get("settings");
  return Object.assign({}, DEFAULTS, s.settings || {});
}

// Writes go one at a time, so a run finishing can't overwrite a save in progress.
// `patch` is an object, or a function that gets the current settings and returns one.
let writeQueue = Promise.resolve();
function setSettings(patch) {
  const write = writeQueue.then(async () => {
    const cur = await getSettings();
    const next = Object.assign(cur, typeof patch === "function" ? patch(cur) : patch);
    await chrome.storage.local.set({ settings: next });
    return next;
  });
  writeQueue = write.catch(() => {});
  return write;
}

function cleanTargets(list) {
  const names = (Array.isArray(list) ? list : []).map((t) => String(t).trim()).filter(Boolean);
  return [...new Set(names)];
}

function cleanSettings(s) {
  const times = (Array.isArray(s.times) ? s.times : [])
    .filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
  return {
    enabled: !!s.enabled,
    mode: s.mode === "times" ? "times" : "interval",
    intervalMin: Math.max(1, Math.min(1440, Math.round(Number(s.intervalMin)) || 30)),
    times: [...new Set(times)].sort(),
    targets: cleanTargets(s.targets),
    waitWhenBusy: s.waitWhenBusy !== false
  };
}

// A schedule that can't do anything must not be shown as ON.
function scheduleProblem(s) {
  if (!s.targets.length) return "Add at least one folder to click first.";
  if (s.mode === "times" && !s.times.length) return "Add at least one time first.";
  return "";
}

// ---- Scheduling ---------------------------------------------------------

function nextOccurrenceOf(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const now = new Date();
  const when = new Date(now);
  when.setHours(h, m, 0, 0);
  if (when.getTime() <= now.getTime()) when.setDate(when.getDate() + 1);
  return when.getTime();
}

async function rebuildAlarms() {
  await chrome.alarms.clearAll();
  const s = await getSettings();
  const active = s.enabled && !scheduleProblem(s);
  if (active && s.mode === "interval") {
    const period = Math.max(1, Number(s.intervalMin) || 30);
    await chrome.alarms.create(ALARM_INTERVAL, { delayInMinutes: period, periodInMinutes: period });
  } else if (active) {
    for (const t of s.times) {
      await chrome.alarms.create(ALARM_PREFIX_TIME + t, { when: nextOccurrenceOf(t) });
    }
  }
  await updateBadge(active);
}

// When the next check is due, or null if nothing is scheduled.
async function nextRunAt() {
  const due = (await chrome.alarms.getAll())
    .filter((a) => a.name.startsWith("outlaws-"))
    .map((a) => a.scheduledTime);
  return due.length ? Math.min(...due) : null;
}

async function updateBadge(on) {
  try {
    await chrome.action.setBadgeText({ text: on ? "ON" : "" });
    await chrome.action.setBadgeBackgroundColor({ color: "#e8c848" });
  } catch (e) {}
}

// ---- Talking to an Outlook tab ------------------------------------------

class TabProblem extends Error {}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new TabProblem("The Outlook tab isn't responding.")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function injectInto(tabId) {
  return withTimeout(
    chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] }), STEP_TIMEOUT_MS);
}

async function step(tabId, op, extra) {
  const msg = Object.assign({ type: "OUTLAWS_STEP", op, expires: Date.now() + STEP_TIMEOUT_MS }, extra);
  const res = await withTimeout(chrome.tabs.sendMessage(tabId, msg, { frameId: 0 }), STEP_TIMEOUT_MS);
  if (!res) throw new Error("No answer from the Outlook tab.");
  if (res.error) throw new Error(res.error);
  return res;
}

async function begin(tabId, targets) {
  try {
    return await step(tabId, "begin", { targets });
  } catch (e) {
    if (e instanceof TabProblem) throw e;
    // Our script isn't in the page yet (e.g. just installed) — add it and try once more.
    await injectInto(tabId);
    return step(tabId, "begin", { targets });
  }
}

// Clicks the targets in one tab. Never throws.
async function runInTab(tab, targets, s, manual) {
  const out = { clicked: [], missed: [], busy: false, problem: "" };
  try {
    if (tab.frozen) throw new TabProblem("The Outlook tab is asleep. Open it once to wake it.");
    const wake = !!tab.discarded;
    // An unloaded tab holds nothing that could be lost, so reloading it is safe.
    if (wake) await chrome.tabs.reload(tab.id);

    // Wait until the folder list is there.
    const giveUpAt = Date.now() + (wake ? WAKE_WAIT_MS : FOLDERS_WAIT_MS);
    let state = null;
    for (;;) {
      if (wake) await sleep(1000);
      try {
        state = await begin(tab.id, targets);
      } catch (e) {
        if (!wake || Date.now() >= giveUpAt) throw e;
      }
      if (state && state.busy && !manual && s.waitWhenBusy) { out.busy = true; return out; }
      if ((state && state.ready) || Date.now() >= giveUpAt) break;
      if (!wake) await sleep(500);
    }
    if (!state.hasFolders && !state.ready) {
      throw new TabProblem("Can't see Outlook's folder list. Is the folder pane hidden?");
    }

    for (const target of targets) {
      if (stopRequested) throw new TabProblem("Stopped.");
      const r = await step(tab.id, "click", { target });
      (r.found ? out.clicked : out.missed).push(target);
      if (r.found) await sleep(Math.max(200, s.stepDelayMs || 900));
    }
    await step(tab.id, "end");
  } catch (e) {
    out.problem = e instanceof TabProblem
      ? e.message : "Couldn't reach the Outlook tab. Check that you're signed in.";
  }
  return out;
}

// ---- A run --------------------------------------------------------------

function describe(best) {
  const parts = [];
  if (best.clicked.length) parts.push(`Clicked ${best.clicked.join(", ")}.`);
  if (best.missed.length) parts.push(`Not found: ${best.missed.join(", ")}.`);
  if (best.problem) parts.push(best.problem);
  return parts.join(" ") || "Nothing clicked.";
}

let running = false;
let stopRequested = false; // Stop was pressed while a run was under way

// opts: { manual, targets, retry }
async function runNow(opts = {}) {
  if (running) return { ok: false, status: "A run is already in progress." };
  running = true;
  stopRequested = false;
  try {
    const s = await getSettings();
    const targets = cleanTargets(opts.targets || s.targets);
    let ok = false;
    let clicked = false;
    let postponed = false;
    let status;

    const tabs = await chrome.tabs.query({ url: OUTLOOK_URLS });
    if (!targets.length) {
      status = "Add at least one folder to click first.";
    } else if (!tabs.length) {
      status = "No Outlook tab open — skipped.";
    } else {
      const results = [];
      for (const tab of tabs) results.push(await runInTab(tab, targets, s, !!opts.manual));
      const best = results.reduce((a, b) => (b.clicked.length > a.clicked.length ? b : a));
      ok = best.clicked.length === targets.length;
      clicked = best.clicked.length > 0;
      if (!clicked && results.some((r) => r.busy)) {
        ({ status, postponed } = await postpone(opts.retry || 0));
      } else {
        status = describe(best);
      }
    }
    await setSettings((cur) => ({
      lastRun: Date.now(),
      lastStatus: status,
      // Count only while the loop is on. A postponed check is counted when it's settled.
      checksDone: cur.checksDone + (cur.enabled && clicked ? 1 : 0),
      checksSkipped: cur.checksSkipped + (cur.enabled && !clicked && !postponed ? 1 : 0)
    }));
    return { ok, status };
  } catch (e) {
    return { ok: false, status: "Something went wrong: " + (e && e.message ? e.message : e) };
  } finally {
    running = false;
  }
}

async function postpone(retriesSoFar) {
  if (stopRequested) return { status: "Stopped.", postponed: false };
  const next = await nextRunAt();
  if (next && next <= Date.now() + RETRY_MIN * 60000) {
    return { status: "You're using Outlook — waiting for the next check.", postponed: false };
  }
  if (retriesSoFar >= MAX_RETRIES) return { status: "Skipped — you were using Outlook.", postponed: false };
  await chrome.alarms.create(ALARM_PREFIX_RETRY + (retriesSoFar + 1), { delayInMinutes: RETRY_MIN });
  return { status: `You're using Outlook — trying again in ${RETRY_MIN} min.`, postponed: true };
}

async function clearRetries() {
  for (const a of await chrome.alarms.getAll()) {
    if (a.name.startsWith(ALARM_PREFIX_RETRY)) await chrome.alarms.clear(a.name);
  }
}

// ---- Events -------------------------------------------------------------

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const s = await getSettings();
  if (!s.enabled) return;
  // Daily alarms fire once. Set tomorrow's first, so a stuck run can't lose it.
  if (alarm.name.startsWith(ALARM_PREFIX_TIME)) {
    const t = alarm.name.slice(ALARM_PREFIX_TIME.length);
    if (s.mode !== "times" || !s.times.includes(t)) return;
    await chrome.alarms.create(alarm.name, { when: nextOccurrenceOf(t) });
  }
  if (alarm.name.startsWith(ALARM_PREFIX_RETRY)) {
    const retry = Number(alarm.name.slice(ALARM_PREFIX_RETRY.length)) || 1;
    await runNow({ retry });
    return;
  }
  await clearRetries(); // this run replaces any that was waiting
  await runNow();
});

chrome.runtime.onInstalled.addListener(async () => {
  await rebuildAlarms();
  // Outlook tabs that were already open don't have our script yet.
  for (const tab of await chrome.tabs.query({ url: OUTLOOK_URLS })) {
    if (!tab.discarded && !tab.frozen) injectInto(tab.id).catch(() => {});
  }
});
chrome.runtime.onStartup.addListener(rebuildAlarms);

async function handle(msg) {
  switch (msg && msg.type) {
    case "OUTLAWS_GET": {
      const settings = await getSettings();
      let nextAt = settings.enabled ? await nextRunAt() : null;
      if (settings.enabled && !nextAt && !running) {
        await rebuildAlarms(); // the browser lost our alarms — put them back
        nextAt = await nextRunAt();
      }
      return { ok: true, settings, nextAt, running };
    }

    // Edits made while stopped are kept as they are made, even if incomplete.
    case "OUTLAWS_DRAFT": {
      if ((await getSettings()).enabled) return { ok: false, error: "Stop the schedule first." };
      const { enabled, ...draft } = cleanSettings(msg.settings || {});
      await setSettings(draft);
      return { ok: true };
    }

    case "OUTLAWS_START": {
      const next = cleanSettings({ ...msg.settings, enabled: true });
      const problem = scheduleProblem(next);
      if (problem) return { ok: false, error: problem };
      await setSettings({ ...next, startedAt: Date.now(), checksDone: 0, checksSkipped: 0 });
      await rebuildAlarms();
      return { ok: true, settings: await getSettings() };
    }

    case "OUTLAWS_STOP":
      stopRequested = true;
      await setSettings({ enabled: false });
      await rebuildAlarms();
      return { ok: true };

    case "OUTLAWS_RUN_NOW":
      await clearRetries();
      return runNow({ manual: true, targets: msg.targets });

    default:
      return { ok: false, error: "Unknown request." };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg)
    .then(sendResponse)
    .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true; // async
});
