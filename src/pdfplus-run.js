/**
 * Claude Usage Meter — a run set up from PDF+'s Home (Options page wiring).
 *
 * The decisions are src/pdfplusrun.js's; this is the native host and the page.
 *
 * PDF+'s Claude button writes a request into Downloads and opens claude.ai
 * with a bare marker; content.js sees it and the worker opens Options on
 * Workflows (or tells an open one to look again). Here the request is read
 * through the E-Court Suite's native host (com.lacourt.ecourt_host, which
 * serves only the folder the request names, read-only) and shown as a banner
 * above the workflows. Nothing else about the page changes: you choose a
 * workflow and press its Create run, exactly as always, and the run's editor
 * then receives the case folder through takeFromPdfPlus — the same door, and
 * every check, a picked folder goes through. Dismiss lets the request go.
 * Without a request there is no banner and nothing different at all.
 */
(function () {
  "use strict";

  const R = window.CUMPdfPlusRun;
  const HOST = "com.lacourt.ecourt_host";
  let pending = null; // the checked request, while one waits
  let ui = null;
  let hooks = {}; // options.js: { createRun(workflowId) → whether that workflow's Create run was pressed }

  // One connection for a whole transfer: the host answers each message in
  // turn, so a queue of waiters is the whole protocol.
  function hostSession() {
    let port;
    try {
      port = chrome.runtime.connectNative(HOST);
    } catch (e) {
      return null;
    }
    const waiting = [];
    let dead = null;
    port.onMessage.addListener((m) => {
      const w = waiting.shift();
      if (w) w.resolve(m);
    });
    port.onDisconnect.addListener(() => {
      dead = (chrome.runtime.lastError && chrome.runtime.lastError.message) || "the native host closed";
      while (waiting.length) waiting.shift().reject(new Error(dead));
    });
    return {
      ask(msg, ms) {
        if (dead) return Promise.reject(new Error(dead));
        return new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error("the native host did not answer")), ms || 30000);
          waiting.push({
            resolve: (m) => (clearTimeout(t), resolve(m)),
            reject: (e) => (clearTimeout(t), reject(e)),
          });
          try {
            port.postMessage(msg);
          } catch (e) {
            reject(e);
          }
        });
      },
      close() {
        try {
          port.disconnect();
        } catch (e) {
          /* gone */
        }
      },
    };
  }

  function bytesOf(b64) {
    const bin = atob(String(b64 || ""));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function say(text, warn) {
    if (!ui) return;
    ui.text.textContent = text || "";
    ui.box.classList.toggle("warn", !!warn);
    ui.box.hidden = !text;
  }

  /**
   * Read the request PDF+ left, and show it. `opts.act` false: show it only,
   * set nothing up (another Options page is the one acting on it).
   */
  // Only the Options page the worker opened for a request acts on it (the
  // owner, 2026-11-25: launching several runs from PDF+, "they are not all
  // getting their own window. I think the open claude options tab might be
  // interecepting them"): any Options page that loads reads the request, and
  // one in another run's window (its pinned copy) or a reloaded one used to
  // set the next case's run up in that window. Read once, then taken off, so
  // a reload of this page does not act again.
  let opener = /(?:^#|&)pdfplus-(?:run|again)(?:&|$)/.test(location.hash || "");
  // A Next run from a run's chat (src/run-panel.js; the request is in
  // storage, R.AGAIN_KEY, not in Downloads).
  let againOpener = /(?:^#|&)pdfplus-again(?:&|$)/.test(location.hash || "");
  async function check(opts) {
    const act = (!opts || opts.act !== false) && opener;
    const again = againOpener;
    againOpener = false;
    if (opener) {
      opener = false;
      try {
        history.replaceState(null, "", location.pathname + location.search + "#workflows");
      } catch (e) {
        /* the marker stays; autoDone and the claim still stop a second run */
      }
    }
    if (!R) return;
    if (again) return checkAgain(act);
    // A Next run being set up here is not replaced by PDF+'s own request.
    if (pending && pending.again) return;
    const s = hostSession();
    if (!s) return;
    let resp = null;
    try {
      resp = await s.ask({ action: "readRunRequest" }, 10000);
    } catch (e) {
      resp = null; // no host, or an older one: no banner, and nothing changes
    }
    s.close();
    const res = R.checkRequest(resp && resp.ok ? resp.request : null);
    pending = res.ok ? res.request : null;
    if (pending) say(R.bannerText(pending), false);
    else if (ui && !ui.box.classList.contains("warn")) say("", false);
    if (pending && pending.workflowId && act) autoCreate(pending);
  }

  async function checkAgain(act) {
    const got = await new Promise((resolve) => {
      try {
        chrome.storage.local.get(R.AGAIN_KEY, (r) => resolve((r || {})[R.AGAIN_KEY] || null));
      } catch (e) {
        resolve(null);
      }
    });
    try {
      chrome.storage.local.remove(R.AGAIN_KEY);
    } catch (e) {
      /* it ages out (R.AGAIN_MAX_AGE_MS) */
    }
    const res = R.checkAgain(got);
    if (!res.ok) {
      if (res.why !== "none") say("The Next run request had " + (res.why === "old" ? "expired" : "a problem") + " — press Next run in the run's chat again.", true);
      return;
    }
    const req = res.request;
    // The chat's ruling comes with the request (src/run-panel.js), or nothing
    // is pasted: never the clipboard (the owner, 2026-12-03: "if there is no
    // ruling in the chat, paste nothing").
    req.pasteNote = "";
    pending = req;
    say(R.bannerText(req), false);
    if (act) autoCreate(req);
  }

  // One Options page sets a request's run up, however many are open (a run's
  // own window carries one): the first to claim its id in storage. A second
  // page, or one loading while the papers come over, leaves it alone.
  const CLAIM_KEY = "cum_pdfplus_claim";
  const CLAIM_MS = 10 * 60 * 1000;
  const myClaim = Math.random().toString(36).slice(2);
  function claim(id) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(CLAIM_KEY, (r) => {
          const c = (r || {})[CLAIM_KEY];
          if (c && c.id === id && c.by !== myClaim && Date.now() - (c.at || 0) < CLAIM_MS) return resolve(false);
          chrome.storage.local.set({ [CLAIM_KEY]: { id, by: myClaim, at: Date.now() } }, () => {
            // Two pages at the same moment: whoever's write stands wins.
            setTimeout(() => chrome.storage.local.get(CLAIM_KEY, (r2) => {
              const c2 = (r2 || {})[CLAIM_KEY];
              resolve(!!c2 && c2.id === id && c2.by === myClaim);
            }), 150);
          });
        });
      } catch (e) {
        resolve(true);
      }
    });
  }

  // A workflow chosen from PDF+'s Claude menu (the owner, November 2026: "a
  // drop down menu that lets me select the workflow to run. That way it can
  // initiate the full thing for me, upload the documents and fill in the date
  // I can just hit the save and start this run button"): its Create run is
  // pressed here, once a request, which makes the run as a draft (nothing
  // starts) and brings the papers and the hearing date into its editor
  // (afterCreate). Starting it is still the owner's press.
  const autoDone = new Set();
  async function autoCreate(req) {
    if (!hooks.createRun || autoDone.has(req.id)) return;
    autoDone.add(req.id);
    if (!(await claim(req.id))) {
      say(R.bannerText(req) + " (Another Options tab is setting it up.)", false);
      return;
    }
    // The list may still be drawing: a few looks before giving up.
    for (let i = 0; i < 20; i++) {
      if (!pending || pending.id !== req.id) return; // dismissed, or another request came
      if (hooks.createRun(req.workflowId)) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (pending && pending.id === req.id) say(R.failText("noworkflow", req), true);
  }

  /**
   * After Create run has opened the new run's editor: bring the case folder
   * over and hand it to the editor's own door. Answers { ok, why }.
   */
  async function afterCreate(form) {
    if (!pending || !R) return { ok: false, why: "none" };
    const req = pending;
    // Save and start held until the papers and the key are in, then pressed
    // for you where the banner's switch is on (CUMWorkflowForm holdForKey).
    const auto = await autoStartOn();
    const held = !!(form && form.holdForKey && form.holdForKey({ auto, paste: req.pasteText || "" }));
    // The host knows the folder by the request PDF+ wrote: for a Next run,
    // the one its first run came from.
    const hostId = req.hostId || req.id;
    const letGo = () => {
      if (held && form.releaseHold) form.releaseHold();
    };
    const s = hostSession();
    if (!s) {
      letGo();
      say(R.failText("host", req), true);
      return { ok: false, why: "host" };
    }
    try {
      say("Bringing " + req.folderName + "'s papers over from PDF+…", false);
      const list = await s.ask({ action: "listRunFolder", id: hostId });
      if (!list || !list.ok) {
        const why =
          list && list.error === "gone"
            ? "gone"
            : list && list.error === "no such request"
            ? req.again
              ? "forgotten"
              : "taken"
            : "host";
        letGo();
        say(R.failText(why, req) + (list && list.error && why === "host" ? " (" + list.error + ")" : ""), true);
        return { ok: false, why };
      }
      // Every text file goes unless the banner's "Pick the text files"
      // switch is on; then the run's editor asks which, all ticked, before
      // a byte is read across (the owner, 2026-12-18).
      let entries = list.entries || [];
      if ((await pickFilesOn()) && form.pickTextFiles) {
        const choices = R.textFileChoices(entries, req.folderName);
        if (choices.length) {
          say("Pick the text files to upload for " + req.folderName + " in the run's Documents, then press Use these.", false);
          const chosen = await form.pickTextFiles(choices);
          if (!chosen) {
            letGo();
            say("The text files were not picked (the run's editor was closed), so nothing was added. Press the Claude button in PDF+ again.", true);
            return { ok: false, why: "unpicked" };
          }
          entries = R.keepChosen(entries, req.folderName, chosen);
          say("Bringing " + req.folderName + "'s papers over from PDF+…", false);
        }
      }
      const files = [];
      for (const e of entries) {
        if (!R.safeRel(e.rel, req.folderName)) continue;
        const name = e.rel.slice(e.rel.lastIndexOf("/") + 1);
        let f;
        if (R.needsBytes(e.rel)) {
          const parts = [];
          let off = 0;
          for (;;) {
            const r = await s.ask({ action: "readRunFile", id: hostId, rel: e.rel, offset: off });
            if (!r || !r.ok) throw new Error((r && r.error) || "a file could not be read");
            const bytes = bytesOf(r.data);
            parts.push(bytes);
            off += bytes.length;
            if (r.eof || !bytes.length) break;
          }
          f = new File(parts, name, { lastModified: e.mtime || Date.now() });
        } else {
          // An original the case-folder split leaves where it is: its path
          // only, so the gate and the split see the folder whole.
          f = new File([], name, { lastModified: e.mtime || Date.now() });
          Object.defineProperty(f, "__cumStandIn", { value: true });
        }
        // As a picked folder's files carry it (DD.fromPicked reads it).
        Object.defineProperty(f, "webkitRelativePath", { value: e.rel });
        files.push(f);
      }
      const res = form.takeFromPdfPlus(files, { root: req.folderName, runDate: req.hearingDate, caseWindowUrl: req.ecourtUrl || "" });
      if (!res.ok) {
        letGo();
        say(R.failText(res.why, req), true);
        return res;
      }
      // PDF+'s request file is cleared once taken; a Next run's lives only in
      // storage, gone already, and PDF+'s current request (some other case,
      // perhaps) is left alone.
      if (!req.again) {
        try {
          await s.ask({ action: "clearRunRequest", id: req.id }, 10000);
        } catch (e) {
          /* it ages out on its own (R.MAX_AGE_MS) */
        }
      }
      pending = null;
      const pasting = held && (req.pasteText || "").trim();
      say(
        (req.again ? req.folderName + "'s papers, read afresh," : "PDF+'s papers for " + (req.caseName || req.folderName)) +
          " went to the run through Choose folder…'s checks — " +
          "see what was taken just above its documents. " +
          (!held
            ? req.workflowId
              ? "Look it over and press Save and start this run."
              : "Choose its workflow steps and start it as usual."
            : auto
            ? "It starts on its own once the pseudonym key is attached" +
              (pasting ? " and the chat's ruling is pasted in" : "") +
              " (Save and start this run is held until then)."
            : "Save and start this run is held until the pseudonym key is attached" +
              (pasting ? " and the chat's ruling is pasted in." : ".")) +
          (req.pasteNote || ""),
        false
      );
      return res;
    } catch (e) {
      letGo();
      say(R.failText("host", req) + " (" + ((e && e.message) || e) + ")", true);
      return { ok: false, why: "host" };
    } finally {
      s.close();
    }
  }

  async function dismiss() {
    const req = pending;
    pending = null;
    say("", false);
    if (!req || req.again) return;
    const s = hostSession();
    if (!s) return;
    try {
      await s.ask({ action: "clearRunRequest", id: req.id }, 10000);
    } catch (e) {
      /* it ages out on its own */
    }
    s.close();
  }

  // Start on its own once the key is attached (the owner, 2026-12-02). An
  // automation that acts for you, so it has its own switch, on the banner;
  // it ships ON at the owner's request. Absent means on.
  const AUTO_KEY = "cum_pdfplus_autostart";
  function autoStartOn() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(AUTO_KEY, (r) => resolve(!r || r[AUTO_KEY] !== false));
      } catch (e) {
        resolve(true);
      }
    });
  }

  // Pick which text files go, by hand (the owner, 2026-12-18). Off unless
  // turned on, so every text file goes, as it always did. Remembered.
  const PICK_KEY = "cum_pdfplus_pickfiles";
  function pickFilesOn() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(PICK_KEY, (r) => resolve(!!(r && r[PICK_KEY] === true)));
      } catch (e) {
        resolve(false);
      }
    });
  }

  /** Mount the banner above the Workflows toolbar (`anchor`), and look for a request. */
  function init(anchor, opts) {
    if (!anchor || !anchor.parentNode || !R) return;
    hooks = opts || {};
    const box = document.createElement("div");
    box.className = "pdfplus-banner";
    box.hidden = true;
    box.innerHTML =
      '<span class="pdfplus-text"></span>' +
      '<label class="pdfplus-auto" title="Once the case folder\'s papers are in and its pseudonym key is attached, press Save and start this run for me">' +
      '<input type="checkbox"> Start once the key is attached</label>' +
      '<label class="pdfplus-auto pdfplus-pick" title="Before the papers come over, list the case folder\'s text files in the run\'s Documents, every one ticked, and upload only the ones left ticked. Off: every text file goes.">' +
      '<input type="checkbox"> Pick the text files</label>' +
      '<button type="button" class="pdfplus-dismiss">Dismiss</button>';
    anchor.parentNode.insertBefore(box, anchor);
    ui = { box, text: box.querySelector(".pdfplus-text") };
    box.querySelector(".pdfplus-dismiss").addEventListener("click", dismiss);
    const autoBox = box.querySelector(".pdfplus-auto:not(.pdfplus-pick) input");
    const pickBox = box.querySelector(".pdfplus-pick input");
    pickFilesOn().then((on) => (pickBox.checked = on));
    pickBox.addEventListener("change", () => {
      try {
        chrome.storage.local.set({ [PICK_KEY]: pickBox.checked });
      } catch (e) {
        /* this page's choice only */
      }
    });
    autoStartOn().then((on) => (autoBox.checked = on));
    autoBox.addEventListener("change", () => {
      try {
        chrome.storage.local.set({ [AUTO_KEY]: autoBox.checked });
      } catch (e) {
        /* this page's choice only */
      }
    });
    check();
  }

  window.CUMPdfPlusBridge = {
    init, check, afterCreate,
    hasPending: () => !!pending,
    // The case's eCourt page, for the run's window (background.js cum-wf-run).
    pendingEcourtUrl: () => (pending && pending.ecourtUrl) || "",
    // Where the run came from, kept on it for its chats' Next run (no path).
    pendingOrigin: () => (pending && R ? R.originOf(pending) : null),
    // A Next run's chat window, where its chats go when the case has none.
    pendingHomeWindow: () => (pending && pending.again && typeof pending.windowId === "number" ? pending.windowId : null),
  };
})();
