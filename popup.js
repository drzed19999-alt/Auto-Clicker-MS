// OUTLAWS Auto-Clicker — popup logic
// `state` is what the panel shows. It only becomes the live schedule on
// "Save schedule" or when the top switch is turned on.

const $ = (id) => document.getElementById(id);
let state = null;

function send(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(msg, (res) => {
    const err = chrome.runtime.lastError;
    resolve(res || { ok: false, error: (err && err.message) || "The extension didn't answer." });
  }));
}

function setStatus(text) { $("status").textContent = text; }
function markEdited() { setStatus("Not saved yet — press Save schedule."); }

function fmtTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const today = d.toDateString() === new Date().toDateString();
  return "Last run: " + (today ? "" : d.toLocaleDateString() + " ") + time;
}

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

// One removable pill per entry. Text is set as text, so any folder name displays as typed.
function renderPills(box, list, fill) {
  box.textContent = "";
  list.forEach((value, i) => {
    const pill = document.createElement("div");
    pill.className = "pill";
    fill(pill, value, i);
    const x = document.createElement("span");
    x.className = "x";
    x.textContent = "✕";
    x.title = "Remove";
    x.addEventListener("click", () => {
      list.splice(i, 1);
      renderPills(box, list, fill);
      markEdited();
    });
    pill.appendChild(x);
    box.appendChild(pill);
  });
}

function bold(text) {
  const b = document.createElement("b");
  b.textContent = text;
  return b;
}

function renderTimes() {
  renderPills($("timeList"), state.times, (pill, t) => pill.append(bold(t)));
}

function renderTargets() {
  renderPills($("targetList"), state.targets, (pill, t, i) => pill.append(bold(`${i + 1}.`), ` ${t} `));
}

function renderAll() {
  $("enabled").checked = !!state.enabled;
  $("intervalMin").value = state.intervalMin;
  renderMode();
  renderChips();
  renderTimes();
  renderTargets();
  setStatus(state.lastStatus || (state.enabled ? "Scheduled." : "Idle."));
  $("lastRun").textContent = fmtTime(state.lastRun);
}

function collect() {
  return {
    enabled: $("enabled").checked,
    mode: state.mode,
    intervalMin: Number($("intervalMin").value),
    times: state.times,
    targets: state.targets
  };
}

async function save() {
  const r = await send({ type: "OUTLAWS_SAVE", settings: collect() });
  if (!r.ok) {
    setStatus("Not saved. " + r.error);
    return false;
  }
  state = r.settings;
  renderAll();
  setStatus(!state.enabled
    ? "Saved — schedule is off."
    : state.mode === "interval"
      ? `Saved — running every ${state.intervalMin} min.`
      : `Saved — running at ${state.times.join(", ")}.`);
  return true;
}

// ---- events ----
function setMode(mode) {
  if (state.mode === mode) return;
  state.mode = mode;
  renderMode();
  markEdited();
}
$("modeInterval").addEventListener("click", () => setMode("interval"));
$("modeTimes").addEventListener("click", () => setMode("times"));

function setMinutes(n) {
  state.intervalMin = Math.max(1, Math.min(1440, n));
  $("intervalMin").value = state.intervalMin;
  renderChips();
  markEdited();
}
$("minusMin").addEventListener("click", () => setMinutes(Number($("intervalMin").value) - 5));
$("plusMin").addEventListener("click", () => setMinutes(Number($("intervalMin").value) + 5));
$("intervalMin").addEventListener("input", () => {
  state.intervalMin = Number($("intervalMin").value);
  renderChips();
  markEdited();
});
document.querySelectorAll(".chip").forEach((c) =>
  c.addEventListener("click", () => setMinutes(Number(c.dataset.min)))
);

$("addTime").addEventListener("click", () => {
  const v = $("timeInput").value;
  if (v && !state.times.includes(v)) {
    state.times.push(v);
    state.times.sort();
    renderTimes();
    markEdited();
  }
});
$("addTarget").addEventListener("click", () => {
  const v = $("targetInput").value.trim();
  if (v && !state.targets.includes(v)) {
    state.targets.push(v);
    $("targetInput").value = "";
    renderTargets();
    markEdited();
  }
});
$("targetInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("addTarget").click(); });

// Turning the switch on saves what the panel shows, so that is what runs.
// Turning it off only stops the schedule and leaves any edits on screen.
$("enabled").addEventListener("change", async () => {
  if ($("enabled").checked) {
    if (!(await save())) $("enabled").checked = false;
    return;
  }
  const r = await send({ type: "OUTLAWS_DISABLE" });
  if (r.ok) state.enabled = false;
  else $("enabled").checked = true;
  setStatus(r.ok ? "Schedule is off." : r.error);
});

$("save").addEventListener("click", save);

// Runs the folders shown in the panel, saved or not, and keeps the edits.
$("runNow").addEventListener("click", async () => {
  $("runNow").disabled = true;
  setStatus("Running…");
  const r = await send({ type: "OUTLAWS_RUN_NOW", targets: state.targets });
  setStatus(r.status || r.error);
  const latest = await send({ type: "OUTLAWS_GET" });
  if (latest.ok) $("lastRun").textContent = fmtTime(latest.settings.lastRun);
  $("runNow").disabled = false;
});

(async function load() {
  const r = await send({ type: "OUTLAWS_GET" });
  if (!r.ok) { setStatus(r.error); return; }
  state = r.settings;
  renderAll();
})();
