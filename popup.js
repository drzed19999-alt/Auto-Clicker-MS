// OUTLAWS Auto-Clicker — popup logic
// Two views: setup while stopped, and a live "Running" view while the loop is on.
// Edits are kept as they are made; Start turns what is on screen into the schedule.

const $ = (id) => document.getElementById(id);
let state = null;                          // settings shown in the panel
let live = { nextAt: null, running: false }; // what the background worker is doing

function send(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(msg, (res) => {
    const err = chrome.runtime.lastError;
    resolve(res || { ok: false, error: (err && err.message) || "The extension didn't answer." });
  }));
}

function setStatus(text) { $("status").textContent = text; }

// ---- Formatting ---------------------------------------------------------

function clock(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function sameDay(a, b) { return new Date(a).toDateString() === new Date(b).toDateString(); }

// Clock time, with the date in front when it wasn't today.
function moment(ts) {
  return (sameDay(ts, Date.now()) ? "" : new Date(ts).toLocaleDateString() + " ") + clock(ts);
}

function fmtLastRun(ts) { return ts ? "Last run: " + moment(ts) : ""; }

function fmtCountdown(ms) {
  const s = Math.ceil(ms / 1000);
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  const min = Math.ceil(s / 60);
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

// ---- Setup view ---------------------------------------------------------

function renderMode() {
  const interval = state.mode === "interval";
  $("modeInterval").classList.toggle("active", interval);
  $("modeTimes").classList.toggle("active", !interval);
  $("paneInterval").classList.toggle("hidden", !interval);
  $("paneTimes").classList.toggle("hidden", interval);
}

function renderChips() {
  document.querySelectorAll(".chip").forEach((c) => {
    c.classList.toggle("active", Number(c.dataset.min) === Number(state.intervalMin));
  });
}

function bold(text) {
  const b = document.createElement("b");
  b.textContent = text;
  return b;
}

function makePill(...parts) {
  const pill = document.createElement("div");
  pill.className = "pill";
  pill.append(...parts);
  return pill;
}

// One removable pill per entry. Text is set as text, so any folder name displays as typed.
function renderPills(box, list, parts) {
  box.textContent = "";
  list.forEach((value, i) => {
    const x = document.createElement("span");
    x.className = "x";
    x.textContent = "✕";
    x.title = "Remove";
    x.addEventListener("click", () => {
      list.splice(i, 1);
      renderPills(box, list, parts);
      edited();
    });
    box.appendChild(makePill(...parts(value, i), x));
  });
}

function renderTimes() { renderPills($("timeList"), state.times, (t) => [bold(t)]); }
function renderTargets() { renderPills($("targetList"), state.targets, (t, i) => [bold(`${i + 1}.`), ` ${t} `]); }

function collect() {
  return {
    mode: state.mode,
    intervalMin: Number($("intervalMin").value),
    times: state.times,
    targets: state.targets,
    waitWhenBusy: $("waitWhenBusy").checked
  };
}

async function edited() {
  const r = await send({ type: "OUTLAWS_DRAFT", settings: collect() });
  setStatus(r.ok ? "Press Start to run." : r.error);
}

// ---- Running view -------------------------------------------------------

function renderPlan() {
  $("runPlan").textContent = state.mode === "interval"
    ? `Every ${state.intervalMin} min`
    : `Daily at ${state.times.join(", ")}`;
  $("runTargets").replaceChildren(
    ...state.targets.map((t, i) => makePill(bold(`${i + 1}.`), ` ${t}`)));
}

function renderCountdown() {
  if (!state || !state.enabled) return;
  const left = live.nextAt ? live.nextAt - Date.now() : null;
  const counting = !live.running && left !== null && left > 0;
  $("countdown").textContent = live.running ? "Checking now…" : counting ? fmtCountdown(left) : "Any moment…";
  $("countdown").classList.toggle("small", !counting);
  $("nextAt").textContent = !counting ? "\u00a0"
    : (sameDay(live.nextAt, Date.now()) ? "at " : "tomorrow at ") + clock(live.nextAt);
}

function renderTally() {
  $("checksDone").textContent = state.checksDone;
  $("tallyNote").textContent = [
    state.startedAt ? "since " + moment(state.startedAt) : "",
    state.checksSkipped ? `${state.checksSkipped} skipped` : ""
  ].filter(Boolean).join(" · ");
}

// ---- Both views ---------------------------------------------------------

function renderLast() {
  setStatus(state.lastStatus || (state.enabled ? "Waiting for the first check." : "Press Start to run."));
  $("lastRun").textContent = fmtLastRun(state.lastRun);
  renderTally();
}

function renderAll() {
  const on = !!state.enabled;
  $("enabled").checked = on;
  $("runView").hidden = !on;
  $("setupView").hidden = on;
  $("startStop").textContent = on ? "Stop" : "Start";
  $("startStop").className = on ? "btn stop" : "btn gold";
  if (on) {
    renderPlan();
    renderCountdown();
  } else {
    $("intervalMin").value = state.intervalMin;
    $("waitWhenBusy").checked = state.waitWhenBusy;
    renderMode();
    renderChips();
    renderTimes();
    renderTargets();
  }
  renderLast();
}

async function refresh() {
  const r = await send({ type: "OUTLAWS_GET" });
  if (!r.ok) { setStatus(r.error); return; }
  live = { nextAt: r.nextAt, running: r.running };
  // Redraw only what changed, so typing in the setup view is never disturbed.
  if (!state || r.settings.enabled !== state.enabled) {
    state = r.settings;
    renderAll();
  } else if (r.settings.lastRun !== state.lastRun) {
    for (const key of ["lastRun", "lastStatus", "checksDone", "checksSkipped"]) state[key] = r.settings[key];
    renderLast();
  }
  renderCountdown();
}

async function start() {
  const r = await send({ type: "OUTLAWS_START", settings: collect() });
  await refresh();
  if (!r.ok) {
    renderAll();
    setStatus("Not started. " + r.error);
  }
}

async function stop() {
  const r = await send({ type: "OUTLAWS_STOP" });
  await refresh();
  const n = state.checksDone;
  setStatus(r.ok ? `Stopped — ${n} ${n === 1 ? "check" : "checks"} done.` : r.error);
}

async function toggle(on) {
  $("startStop").disabled = $("enabled").disabled = true;
  await (on ? start() : stop());
  $("startStop").disabled = $("enabled").disabled = false;
}

// ---- events ----
$("startStop").addEventListener("click", () => toggle(!state.enabled));
$("enabled").addEventListener("change", () => toggle($("enabled").checked));

function setMode(mode) {
  if (state.mode === mode) return;
  state.mode = mode;
  renderMode();
  edited();
}
$("modeInterval").addEventListener("click", () => setMode("interval"));
$("modeTimes").addEventListener("click", () => setMode("times"));

function setMinutes(n) {
  state.intervalMin = Math.max(1, Math.min(1440, n));
  $("intervalMin").value = state.intervalMin;
  renderChips();
  edited();
}
$("minusMin").addEventListener("click", () => setMinutes(Number($("intervalMin").value) - 5));
$("plusMin").addEventListener("click", () => setMinutes(Number($("intervalMin").value) + 5));
$("intervalMin").addEventListener("input", () => {
  state.intervalMin = Number($("intervalMin").value);
  renderChips();
  edited();
});
document.querySelectorAll(".chip").forEach((c) =>
  c.addEventListener("click", () => setMinutes(Number(c.dataset.min)))
);
$("waitWhenBusy").addEventListener("change", () => {
  state.waitWhenBusy = $("waitWhenBusy").checked;
  edited();
});

$("addTime").addEventListener("click", () => {
  const v = $("timeInput").value;
  if (v && !state.times.includes(v)) {
    state.times.push(v);
    state.times.sort();
    renderTimes();
    edited();
  }
});
$("addTarget").addEventListener("click", () => {
  const v = $("targetInput").value.trim();
  if (v && !state.targets.includes(v)) {
    state.targets.push(v);
    $("targetInput").value = "";
    renderTargets();
    edited();
  }
});
$("targetInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("addTarget").click(); });

// One check right away, with the folders on screen. The schedule isn't affected.
$("runNow").addEventListener("click", async () => {
  $("runNow").disabled = true;
  setStatus("Checking now…");
  const r = await send({ type: "OUTLAWS_RUN_NOW", targets: state.targets });
  await refresh();
  setStatus(r.status || r.error);
  $("runNow").disabled = false;
});

refresh();
setInterval(refresh, 1000);
