/**
 * Claude Usage Meter — the workflow's own table of contents (ISOLATED world
 * content script).
 *
 * The contents list beside this one indexes the conversation you are in. This
 * one indexes the RUN: every step of it, in order, across all of its chats —
 * and clicking one takes you there, whichever conversation it happened in.
 *
 * That is the thing a multi-chat workflow otherwise makes hard. "What did the
 * advocate actually say about this paragraph" is a different tab, and finding
 * it by hand means remembering which. Here it is a click, and the step you
 * land on is scrolled to rather than merely opened.
 *
 * It appears only in a conversation a run owns. A chat you started yourself has
 * no run to index, and a button for it would be a button that does nothing.
 */
(function () {
  "use strict";

  const W = window.CUMWorkflow;
  const H = window.CUMHeaderSlot;
  const T = window.CUMToc;
  if (!W || !T) return;

  const ID = "cum-run";
  const BTN_ID = "cum-run-btn";
  const EC_ID = "cum-run-ecourt";
  const AG_ID = "cum-run-again";
  const AG_MENU_ID = "cum-run-again-menu";
  // Next run's "paste what I copied" switch, remembered (absent: on — the
  // owner asked for it, 2026-12-02).
  const AG_PASTE_KEY = "cum_again_paste";
  const POS_KEY = "cum_run_pos";
  const OPEN_KEY = "cum_run_open";
  const SCAN_MS = 2000;

  let el = null;
  let btn = null;
  let ecBtn = null; // the case's eCourt page, on a run set up from PDF+
  let agBtn = null; // Next run: a successive run of the same case, from its chat
  let agMenu = null;
  let listEl = null;
  let titleEl = null;
  let open = false;
  let pos = null;
  let run = null; // the run this conversation belongs to
  let here = null; // …and which of its chats this conversation is
  let steps = [];
  let convId = null;
  let reading = false;

  function storageGet(keys) {
    return new Promise((r) => {
      try {
        chrome.storage.local.get(keys, (x) => r(x || {}));
      } catch (e) {
        r({});
      }
    });
  }
  function storageSet(obj) {
    try {
      chrome.storage.local.set(obj);
    } catch (e) {
      /* ignore */
    }
  }

  // ---- which run this conversation belongs to -----------------------------
  async function readRun() {
    const uuid = W.conversationId(location.pathname);
    if (!uuid) {
      run = null;
      steps = [];
      return;
    }
    if (reading) return;
    reading = true;
    try {
      const store = await storageGet(W.RUN_IDS_KEY);
      const ids = (store && store[W.RUN_IDS_KEY]) || [];
      if (!ids.length) {
        run = null;
        steps = [];
        return;
      }
      const runs = await storageGet(ids.map((id) => W.runKey(id)));
      let best = null;
      let bestChat = null;
      for (const id of ids) {
        const r = runs[W.runKey(id)];
        const chatId = W.runHasConversation(r, uuid);
        if (!chatId) continue;
        // A conversation can be re-used by a later run of the same workflow.
        // The newest is the one you are looking at.
        if (!best || (r.startedAt || r.createdAt || 0) > (best.startedAt || best.createdAt || 0)) {
          best = r;
          bestChat = chatId;
        }
      }
      // Read for the conversation the page showed when the read began. If the
      // page has moved on since, this answer belongs to the chat before, and
      // painting it here would show one case's run in another case's chat.
      if (W.conversationId(location.pathname) !== uuid) return;
      run = best;
      here = bestChat;
      convId = uuid;
      steps = best ? W.runDirectory(best, null) : [];
    } finally {
      reading = false;
    }
  }

  // ---- the panel ----------------------------------------------------------
  function build() {
    if (el) return el;
    btn = document.createElement("button");
    btn.id = BTN_ID;
    btn.type = "button";
    btn.title = "The whole run — its controls and every step";
    btn.innerHTML = `<span class="cum-run-ico">⇄</span><span class="cum-run-count"></span>`;
    // The button opens the run CONSOLE now (the owner's spec — the margin
    // panel with the full controls, src/run-margin.js), which carries its own
    // Steps view. The little steps panel here survives only as the fallback
    // for a console that didn't load.
    btn.addEventListener("click", () => {
      const RM = window.CUMRunMargin;
      if (RM) return RM.toggle();
      setOpen(!open);
    });

    // eCourt: the case's page, for a run PDF+ set up for a case (the owner,
    // 2026-12-01: "a button that opens the e-court page inside any claude
    // runs for that case. That way I don't have to go back to PDF+ to do
    // it"). The worker opens it from the run's own record (cum-open-ecourt).
    ecBtn = document.createElement("button");
    ecBtn.id = EC_ID;
    ecBtn.type = "button";
    ecBtn.hidden = true;
    ecBtn.innerHTML = `<span class="cum-run-ico">⚖</span><span class="cum-run-ectxt">eCourt</span>`;
    ecBtn.addEventListener("click", openEcourt);

    // Next run: a successive run of the same case, without going back to
    // PDF+ (the owner, 2026-12-02). Pick a workflow; its papers come from the
    // case's folder again, read afresh through the E-Court host, exactly as
    // PDF+'s Claude button brings them (src/pdfplus-run.js, "&pdfplus-again").
    agBtn = document.createElement("button");
    agBtn.id = AG_ID;
    agBtn.type = "button";
    agBtn.hidden = true;
    agBtn.setAttribute("aria-haspopup", "true");
    agBtn.innerHTML = `<span class="cum-run-ico">▶</span><span class="cum-run-agtxt">Next run</span>`;
    agBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setAgainOpen(!(agMenu && !agMenu.hidden));
    });
    agMenu = document.createElement("div");
    agMenu.id = AG_MENU_ID;
    agMenu.hidden = true;
    agMenu.addEventListener("click", (e) => e.stopPropagation());
    // On the page itself, never in the tray: the tray is moved with a CSS
    // translate (src/dodge-run.js), which would carry a fixed menu with it.
    (document.body || document.documentElement).appendChild(agMenu);
    document.addEventListener("click", () => setAgainOpen(false));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") setAgainOpen(false);
    });

    el = document.createElement("div");
    el.id = ID;
    el.hidden = true;
    el.innerHTML =
      `<div class="cum-run-body">` +
      `<div class="cum-run-head"><span class="cum-run-title">Run</span>` +
      `<button class="cum-run-close" type="button" title="Minimize">–</button></div>` +
      `<div class="cum-run-list"></div></div>`;
    (document.body || document.documentElement).appendChild(el);
    listEl = el.querySelector(".cum-run-list");
    titleEl = el.querySelector(".cum-run-title");
    el.querySelector(".cum-run-close").addEventListener("click", () => setOpen(false));
    setupDrag();
    return el;
  }

  function place() {
    if (!btn) return;
    // In the tray beside claude.ai's own sidebar toggle (the owner's spec —
    // src/tray.js): button and panel share the run slot, the panel opening in
    // line with the button row. The header slot remains only as the fallback
    // for a tray that didn't load.
    const T = window.CUMTray;
    if (T) {
      btn.classList.remove("cum-run-loose", "cum-run-docked");
      if (el) el.classList.add("cum-inline");
      T.put("run", btn, el);
      if (ecBtn) {
        ecBtn.classList.remove("cum-run-loose", "cum-run-docked");
        T.put("ecourt", ecBtn);
      }
      if (agBtn) {
        agBtn.classList.remove("cum-run-loose", "cum-run-docked");
        T.put("again", agBtn);
      }
      return;
    }
    const where = H ? H.place(btn) : "loose";
    btn.classList.toggle("cum-run-loose", where === "loose");
    btn.classList.toggle("cum-run-docked", where === "docked");
    if (!H && btn.parentNode !== document.body) document.body.appendChild(btn);
    // No tray: beside the run button, wherever that went.
    if (ecBtn && btn.parentNode && btn.nextSibling !== ecBtn) btn.parentNode.insertBefore(ecBtn, btn.nextSibling);
    if (ecBtn) {
      ecBtn.classList.toggle("cum-run-loose", where === "loose");
      ecBtn.classList.toggle("cum-run-docked", where === "docked");
    }
    if (agBtn && ecBtn && ecBtn.parentNode && ecBtn.nextSibling !== agBtn) ecBtn.parentNode.insertBefore(agBtn, ecBtn.nextSibling);
    if (agBtn) {
      agBtn.classList.toggle("cum-run-loose", where === "loose");
      agBtn.classList.toggle("cum-run-docked", where === "docked");
    }
  }

  function setOpen(next) {
    open = !!next;
    storageSet({ [OPEN_KEY]: open });
    if (!el) return;
    if (btn) btn.classList.toggle("cum-run-on", open);
    render();
    if (open) keepOnScreen();
  }

  function clockOf(ms) {
    const d = new Date(ms);
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }

  // The run's case page, if PDF+ gave it one (W.caseWindowUrl), else "".
  function caseUrl() {
    return (run && W.caseWindowUrl && W.caseWindowUrl(run.caseWindowUrl || "")) || "";
  }

  function render() {
    if (!el) return;
    const has = steps.length > 0;
    if (btn) {
      btn.hidden = !has;
      btn.querySelector(".cum-run-count").textContent = has ? String(steps.length) : "";
    }
    if (ecBtn) {
      ecBtn.hidden = !has || !caseUrl();
      if (!ecBtn.classList.contains("cum-ec-bad"))
        ecBtn.title = "Open this case's eCourt page in this window (a tab here already showing it is brought forward)";
    }
    if (agBtn) {
      agBtn.hidden = !has || !hasOrigin();
      if (agBtn.hidden) setAgainOpen(false);
      if (!agBtn.classList.contains("cum-ec-bad"))
        agBtn.title = "Start the next run for this case — pick the workflow; its papers come from the case's folder again, anything added since included";
    }
    el.hidden = !open || !has;
    if (el.hidden) return;
    titleEl.textContent = (run && W.runLabel(run).title) || "Run";
    titleEl.title = titleEl.textContent;
    listEl.innerHTML = "";
    for (const s of steps) {
      const row = document.createElement("button");
      row.type = "button";
      const mine = s.chatId === here;
      row.className =
        "cum-run-row" +
        (s.done ? " done" : "") +
        (s.here ? " here" : "") +
        (mine ? " mine" : "") +
        (s.url || mine ? "" : " dead");
      row.innerHTML =
        `<span class="cum-run-n"></span>` +
        `<span class="cum-run-main"><span class="cum-run-label"></span>` +
        `<span class="cum-run-sub"></span></span>`;
      row.querySelector(".cum-run-n").textContent = s.label;
      // The step's own prompt, shortened the same way the contents list does
      // it — the first line that actually says something.
      row.querySelector(".cum-run-label").textContent = T.tocLabel(s.prompt) || "(no prompt)";
      const sub = row.querySelector(".cum-run-sub");
      sub.textContent =
        s.chatName +
        (mine ? " · this chat" : "") +
        (s.parallel ? " · at once" : "") +
        (s.at ? " · " + clockOf(s.at) : s.here ? " · now" : "");
      row.title =
        (mine ? "Jump to this step" : "Open " + s.chatName + " at this step") +
        "\n\n" +
        (s.prompt || "");
      row.addEventListener("click", () => goTo(s));
      listEl.appendChild(row);
    }
  }

  // ---- Next run ----------------------------------------------------------
  function hasOrigin() {
    const o = run && run.pdfplusOrigin;
    return !!(o && o.reqId && o.folderName);
  }

  function setAgainOpen(on) {
    if (!agMenu) return;
    if (!on) {
      agMenu.hidden = true;
      if (agBtn) agBtn.classList.remove("cum-run-on");
      return;
    }
    if (!run || !hasOrigin()) return;
    agMenu.hidden = false;
    if (agBtn) agBtn.classList.add("cum-run-on");
    placeAgainMenu();
    fillAgainMenu();
  }

  // Under the button, its right edge with the button's, kept in the window.
  function placeAgainMenu() {
    if (!agBtn || !agMenu || agMenu.hidden) return;
    const r = agBtn.getBoundingClientRect();
    agMenu.style.top = Math.round(r.bottom + 6) + "px";
    agMenu.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + "px";
  }

  async function fillAgainMenu() {
    const o = run.pdfplusOrigin;
    agMenu.innerHTML =
      `<div class="cum-ag-head"></div>` +
      `<div class="cum-ag-list"><div class="cum-ag-note">Loading your workflows…</div></div>` +
      `<label class="cum-ag-paste"><input type="checkbox"> Paste this chat's ruling, with the fakes, once the key is attached</label>` +
      `<div class="cum-ag-foot"></div>`;
    agMenu.querySelector(".cum-ag-head").textContent = "Next run for " + (o.caseName || o.folderName);
    agMenu.querySelector(".cum-ag-foot").textContent =
      "Its papers come from " + o.folderName + " again, read afresh — anything added since is included. " +
      "The ruling is copied too; a chat with none pastes nothing.";
    const box = agMenu.querySelector(".cum-ag-paste input");
    const st = await storageGet(AG_PASTE_KEY);
    box.checked = st[AG_PASTE_KEY] !== false;
    box.addEventListener("change", () => storageSet({ [AG_PASTE_KEY]: box.checked }));
    const list = agMenu.querySelector(".cum-ag-list");
    let res = null;
    try {
      res = await new Promise((resolve) =>
        chrome.runtime.sendMessage({ type: "cum-wf-names" }, (r) => {
          void chrome.runtime.lastError;
          resolve(r || null);
        })
      );
    } catch (e) {
      res = null;
    }
    list.innerHTML = "";
    const wfs = (res && res.ok && res.workflows) || [];
    if (!wfs.length) {
      const n = document.createElement("div");
      n.className = "cum-ag-note";
      n.textContent = res && res.ok ? "No workflows yet — make one in Options." : "Couldn't read your workflows (reload this tab).";
      list.appendChild(n);
      return;
    }
    for (const w of wfs) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cum-ag-item";
      b.textContent = w.name;
      b.addEventListener("click", () => startAgain(w, box.checked, b));
      list.appendChild(b);
    }
  }

  function startAgain(w, paste, item) {
    if (!run) return;
    const runId = run.id;
    // This chat's latest ruling as Claude wrote it — the fakes, whatever the
    // page shows (the owner, 2026-12-03: "next run in claude should copy the
    // ruling with fakes on such that that is what gets pasted"). Copied here,
    // inside the click, and carried to the new run, which pastes it once its
    // key is attached. No ruling: nothing is pasted.
    let pasteText = "";
    if (paste) {
      const CR = window.CUMCopyRuling;
      let r = null;
      try {
        r = CR && CR.rulingWithFakes ? CR.rulingWithFakes() : null;
      } catch (e) {
        r = null;
      }
      if (r && r.text) {
        pasteText = r.text;
        try {
          CR.copyRulingText(r);
        } catch (e) {
          /* carried to the run all the same */
        }
      }
    }
    item.disabled = true;
    item.textContent = "Opening " + w.name + "…";
    try {
      chrome.runtime.sendMessage({ type: "cum-pdfplus-again", runId, workflowId: w.id, paste: !!paste, pasteText }, (res) => {
        void chrome.runtime.lastError;
        if (res && res.ok) return setAgainOpen(false);
        item.disabled = false;
        item.textContent = w.name;
        const foot = agMenu && agMenu.querySelector(".cum-ag-foot");
        if (foot) {
          foot.textContent = (res && res.error) || "Couldn't start it (reload this tab).";
          foot.classList.add("cum-ag-bad");
        }
      });
    } catch (e) {
      item.disabled = false;
      item.textContent = w.name;
    }
  }

  function openEcourt() {
    if (!run || !caseUrl()) return;
    const bad = (what) => {
      if (!ecBtn) return;
      ecBtn.classList.add("cum-ec-bad");
      ecBtn.title = "eCourt: " + what;
      setTimeout(() => {
        ecBtn.classList.remove("cum-ec-bad");
        render();
      }, 2600);
    };
    try {
      chrome.runtime.sendMessage({ type: "cum-open-ecourt", runId: run.id }, (res) => {
        void chrome.runtime.lastError;
        if (!res || !res.ok) bad((res && res.error) || "couldn't open the case's page");
      });
    } catch (e) {
      bad("couldn't open the case's page (reload this tab)");
    }
  }

  // ---- moving between steps ----------------------------------------------
  function goTo(step) {
    // In this conversation: the contents list next door already knows how to
    // reach a message that may not be rendered at all.
    if (step.chatId === here && window.CUMTocJump) {
      if (window.CUMTocJump.toPrompt(step.prompt)) return;
    }
    if (!step.url && step.chatId !== here) return say(step, "hasn't run yet");
    // Somewhere else: the worker owns the tabs, so it does the moving. It
    // focuses that conversation and tells it where to scroll — this is the one
    // place a run's window is deliberately brought forward, because you asked
    // for it.
    try {
      chrome.runtime.sendMessage(
        {
          type: "cum-wf-goto",
          runId: run.id,
          stepIndex: step.index,
        },
        (res) => {
          void chrome.runtime.lastError;
          if (!res || !res.ok) say(step, (res && res.error) || "couldn't open that chat");
        }
      );
    } catch (e) {
      say(step, "couldn't open that chat");
    }
  }

  function say(step, what) {
    if (!listEl) return;
    const row = Array.from(listEl.children).find(
      (r) => r.querySelector(".cum-run-n").textContent === step.label
    );
    if (!row) return;
    const sub = row.querySelector(".cum-run-sub");
    const was = sub.textContent;
    sub.textContent = step.chatName + " · " + what;
    row.classList.add("bad");
    setTimeout(() => {
      sub.textContent = was;
      row.classList.remove("bad");
    }, 2600);
  }

  // Arriving from another chat's copy of this panel: scroll to the step that
  // was clicked. The page may still be rendering, so try for a while rather
  // than once.
  function receive(msg) {
    const want = msg && msg.prompt;
    if (!want) return;
    let tries = 0;
    (function attempt() {
      if (window.CUMTocJump && window.CUMTocJump.toPrompt(want)) return;
      if (++tries > 20) return;
      setTimeout(attempt, 500);
    })();
  }

  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || msg.type !== "cum-goto-step") return;
      receive(msg);
      sendResponse({ ok: true });
      return true;
    });
  } catch (e) {
    /* ignore */
  }

  // ---- drag, and staying on screen ---------------------------------------
  let dragged = false;
  function applyPos(p, persist) {
    if (!el || !p) return;
    // In the tray the panel is laid out by the row, not by stored coordinates.
    if (el.classList.contains("cum-inline")) return;
    const r = el.getBoundingClientRect();
    const left = Math.min(Math.max(0, p.left), Math.max(0, window.innerWidth - r.width));
    const top = Math.min(Math.max(0, p.top), Math.max(0, window.innerHeight - r.height));
    el.style.left = left + "px";
    el.style.top = top + "px";
    el.style.right = "auto";
    el.style.bottom = "auto";
    pos = { left, top };
    if (persist) storageSet({ [POS_KEY]: pos });
  }
  function keepOnScreen() {
    if (pos) applyPos(pos, false);
  }

  function setupDrag() {
    const h = el.querySelector(".cum-run-head");
    let sx = 0,
      sy = 0,
      ox = 0,
      oy = 0,
      on = false;
    h.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      // In the tray the panel is part of a row and doesn't drag.
      if (el.classList.contains("cum-inline")) return;
      // Not on the minimize button. A drag started here captures the pointer,
      // and a captured pointer sends the click that follows to the capturing
      // element — so the button would be pressed and the bar clicked.
      try {
        if (e.target && e.target.closest && e.target.closest("button")) return;
      } catch (err) {
        /* ignore */
      }
      on = true;
      dragged = false;
      sx = e.clientX;
      sy = e.clientY;
      const r = el.getBoundingClientRect();
      ox = r.left;
      oy = r.top;
      try {
        h.setPointerCapture(e.pointerId);
      } catch (err) {
        /* ignore */
      }
    });
    h.addEventListener("pointermove", (e) => {
      if (!on) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      dragged = true;
      el.classList.add("cum-run-dragging");
      applyPos({ left: ox + dx, top: oy + dy }, false);
    });
    const end = (e) => {
      if (!on) return;
      on = false;
      el.classList.remove("cum-run-dragging");
      if (dragged) applyPos(pos, true);
      setTimeout(() => (dragged = false), 0);
      try {
        h.releasePointerCapture(e.pointerId);
      } catch (err) {
        /* ignore */
      }
    };
    h.addEventListener("pointerup", end);
    h.addEventListener("pointercancel", end);
  }

  // ---- wiring -------------------------------------------------------------
  storageGet([POS_KEY, OPEN_KEY]).then((r) => {
    if (r[POS_KEY]) pos = r[POS_KEY];
    open = !!r[OPEN_KEY];
    readRun().then(() => {
      if (!steps.length) return;
      build();
      place();
      if (pos) applyPos(pos, false);
      setOpen(open);
    });
  });

  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      // A different conversation belongs to a different run — or to none.
      if (W.conversationId(location.pathname) !== convId) {
        run = null;
        steps = [];
        if (el) el.hidden = true;
        if (btn) btn.hidden = true;
        if (ecBtn) ecBtn.hidden = true;
        if (agBtn) agBtn.hidden = true;
        if (agMenu) setAgainOpen(false);
      }
    }
    readRun().then(() => {
      if (!steps.length) {
        if (el) el.hidden = true;
        if (btn) btn.hidden = true;
        if (ecBtn) ecBtn.hidden = true;
        if (agBtn) agBtn.hidden = true;
        if (agMenu) setAgainOpen(false);
        return;
      }
      build();
      render();
      place();
    });
  }, SCAN_MS);

  window.addEventListener("resize", keepOnScreen);
})();
