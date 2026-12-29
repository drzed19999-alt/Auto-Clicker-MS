// OUTLAWS Auto-Clicker — content script (runs inside Outlook web)
// Finds folders by name and clicks them. The background worker sends one small
// step at a time ("begin", "click", "end"), so nothing here depends on page
// timers, which browsers slow down in background tabs.

(function () {
  // If an older copy is already in the page, switch it off and replace it.
  const previous = globalThis.__outlawsClicker;
  if (previous) { try { previous.dispose(); } catch (e) {} }

  const IDLE_MS = 20 * 1000;            // no input for this long = not in use
  const TYPING_IDLE_MS = 5 * 60 * 1000; // longer grace while a text box is focused

  // ---- Names ------------------------------------------------------------

  // Lower-case, no accents, no icon glyphs or direction marks, single spaces.
  function norm(s) {
    return (s || "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\ue000-\uf8ff]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  // Outlook translates its built-in folders. Any name in a group finds the others.
  const BUILT_IN = [
    ["Inbox", "Boîte de réception", "علبة الوارد", "صندوق الوارد", "Bandeja de entrada",
      "Posteingang", "Posta in arrivo", "Caixa de Entrada", "A Receber", "Postvak IN"],
    ["Sent Items", "Sent", "Éléments envoyés", "Courrier envoyé", "العناصر المرسلة",
      "Elementos enviados", "Gesendete Elemente", "Posta inviata", "Itens Enviados",
      "Verzonden items"],
    ["Drafts", "Brouillons", "المسودات", "مسودات", "Borradores", "Entwürfe", "Bozze",
      "Rascunhos", "Concepten"]
  ].map((group) => group.map(norm));

  // What may follow the name in a tooltip: "Inbox - 25 items (3 unread)", "Inbox (3)".
  // "Inbox 2024" or "Inbox - Old" is a different folder and must not match.
  const COUNT_SUFFIX = new RegExp(
    "^\\s*(?:\\(\\d[\\d.,\\s]*\\)|[-–—,:(]?\\s*\\d[\\d.,\\s]*" +
    "(?:items?|unread|elements?|non lus?|elementos?|no leidos?|elemente?|ungelesene?|" +
    "elementi|non letti|itens|nao lidos?|ongelezen|عناصر|عنصر|غير مقروءة?)(?!\\p{L}).*)$", "u"
  );

  function labelIs(label, target) {
    const l = norm(label);
    if (!l || !target) return false;
    if (l === target) return true;
    return l.startsWith(target) && COUNT_SUFFIX.test(l.slice(target.length));
  }

  // ---- Finding folders --------------------------------------------------

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const st = getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none" && st.pointerEvents !== "none";
  }

  // Each piece of text inside a tree item, leaving out its sub-folders.
  function ownTexts(item) {
    const out = [];
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        const role = n.getAttribute("role");
        return role === "treeitem" || role === "group"
          ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }
    });
    while (walker.nextNode()) {
      const t = norm(walker.currentNode.nodeValue);
      if (t) out.push(t);
    }
    return out;
  }

  function isNamed(item, target) {
    return ownTexts(item).includes(target) ||
      labelIs(item.getAttribute("title"), target) ||
      labelIs(item.getAttribute("aria-label"), target);
  }

  function visibleTreeItems() {
    return Array.from(document.querySelectorAll('[role="treeitem"]')).filter(isVisible);
  }

  function findExact(target, items) {
    // 1) Folders are tree items. Prefer the one nearest the top level, so a
    //    sub-folder that happens to be called "Drafts" doesn't win.
    let best = null;
    let bestLevel = Infinity;
    for (const item of items) {
      if (!isNamed(item, target)) continue;
      const level = Number(item.getAttribute("aria-level")) || 99;
      if (level < bestLevel) { best = item; bestLevel = level; }
    }
    if (best) return best;

    // 2) Otherwise a link or button in the navigation area only — never in the
    //    message list, where an email could carry the same words.
    const nav = document.querySelectorAll(
      ["nav", '[role="navigation"]', '[role="tree"]'].map((area) =>
        ["a", "button", '[role="link"]', '[role="menuitem"]', "span[title]", "div[title]"]
          .map((el) => `${area} ${el}`).join(",")).join(",")
    );
    for (const el of nav) {
      if (el.closest('[role="listbox"],[role="option"],[role="grid"],[role="row"],[role="main"]')) continue;
      if (!isVisible(el)) continue;
      if (norm(el.textContent) === target || labelIs(el.getAttribute("title"), target) ||
          labelIs(el.getAttribute("aria-label"), target)) return el;
    }
    return null;
  }

  function findFolder(name) {
    const target = norm(name);
    if (!target) return null;
    const items = visibleTreeItems();
    const exact = findExact(target, items);
    if (exact) return exact;
    const group = BUILT_IN.find((g) => g.includes(target));
    for (const other of group || []) {
      const el = other !== target && findExact(other, items);
      if (el) return el;
    }
    return null;
  }

  // ---- Clicking ---------------------------------------------------------

  function clickElement(el) {
    const hit = el.closest('[role="treeitem"],[role="link"],[role="menuitem"],a,button') || el;
    hit.scrollIntoView({ block: "nearest" });
    const opts = { bubbles: true, cancelable: true, view: window };
    for (const type of ["mouseover", "mousedown", "mouseup", "click"]) {
      hit.dispatchEvent(new MouseEvent(type, opts));
    }
    return hit;
  }

  // ---- Is the user working in this tab right now? -----------------------

  let lastInput = 0;
  const listeners = new AbortController();
  for (const type of ["keydown", "pointerdown", "pointermove", "wheel"]) {
    window.addEventListener(type, (e) => { if (e.isTrusted) lastInput = Date.now(); },
      { capture: true, passive: true, signal: listeners.signal });
  }

  function userIsBusy() {
    if (document.visibilityState !== "visible" || !document.hasFocus()) return false;
    const idle = Date.now() - lastInput;
    if (idle < IDLE_MS) return true;
    const a = document.activeElement;
    const typing = !!a && (a.isContentEditable || a.tagName === "INPUT" || a.tagName === "TEXTAREA");
    return typing && idle < TYPING_IDLE_MS;
  }

  // ---- Keep the tab awake while the schedule is on ----------------------
  // Chrome and Edge don't put a tab to sleep while it holds a Web Lock.

  let releaseLock = null;
  function keepAwake(on) {
    if (!navigator.locks) return;
    if (on && !releaseLock) {
      const held = new Promise((resolve) => { releaseLock = resolve; });
      navigator.locks.request("outlaws-clicker-" + crypto.randomUUID(), () => held).catch(() => {});
    } else if (!on && releaseLock) {
      releaseLock();
      releaseLock = null;
    }
  }
  function onStorage(changes, area) {
    if (area === "local" && changes.settings) {
      keepAwake(!!(changes.settings.newValue && changes.settings.newValue.enabled));
    }
  }
  chrome.storage.onChanged.addListener(onStorage);
  chrome.storage.local.get("settings").then((s) => keepAwake(!!(s.settings && s.settings.enabled)));

  // ---- Steps ------------------------------------------------------------

  let home = null; // the folder that was open before the run
  let lastClicked = null;

  const steps = {
    begin(msg) {
      const open = Array.from(document.querySelectorAll('[role="treeitem"][aria-selected="true"]')).find(isVisible);
      home = open ? { el: open, name: ownTexts(open).find((t) => /\p{L}/u.test(t)), at: Date.now() } : null;
      lastClicked = null;
      return {
        busy: userIsBusy(),
        hasFolders: visibleTreeItems().length > 0,
        ready: (msg.targets || []).some((t) => !!findFolder(t))
      };
    },
    click(msg) {
      const el = findFolder(msg.target);
      if (!el) return { found: false };
      lastClicked = clickElement(el);
      return { found: true };
    },
    end() {
      // Go back to the folder that was open, unless the user has since moved.
      if (!home || !lastClicked || lastInput > home.at) return {};
      const el = home.el.isConnected ? home.el : findFolder(home.name);
      if (el && el !== lastClicked) clickElement(el);
      return {};
    }
  };

  function onMessage(msg, sender, sendResponse) {
    if (!msg || msg.type !== "OUTLAWS_STEP" || !steps[msg.op]) return;
    // A step that was stuck in a sleeping tab must not click later, out of the blue.
    if (msg.expires && Date.now() > msg.expires) return;
    try {
      sendResponse(steps[msg.op](msg));
    } catch (e) {
      sendResponse({ error: String(e) });
    }
  }
  chrome.runtime.onMessage.addListener(onMessage);

  globalThis.__outlawsClicker = {
    dispose() {
      listeners.abort();
      keepAwake(false);
      chrome.storage.onChanged.removeListener(onStorage);
      chrome.runtime.onMessage.removeListener(onMessage);
    }
  };
})();
