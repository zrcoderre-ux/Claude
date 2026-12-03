/**
 * Claude Usage Meter — pseudonym translation on claude.ai (ISOLATED world).
 *
 * The decisions live in src/pseudo.js (pure, tested); this is the wiring.
 * Three jobs, one key:
 *
 *   1. DISPLAY translation. In a conversation a pseudonym key is attached to
 *      (through the popup, or riding a workflow run), every fake in the
 *      rendered messages — and in the chat's own TITLE, in the header, in the
 *      sidebar and on the tab — is swapped for its real value — READ side
 *      only. The stored title stays the fake claude.ai was given: the swap is
 *      this tab's rendering, and everything that NAMES something from the
 *      title (Save chat's filename, the scheduler's "this chat") reads it
 *      back through CUMPseudoView.docTitle, which answers what claude.ai
 *      wrote.
 *
 *      Claude's own state is untouched: the swap edits text nodes in message
 *      turns and titles, never the composer. The KEY BUTTON beside Save
 *      (src/key-panel.js) says translation is on and counts the swaps, so what
 *      you see is never silently different from what Claude sees — this module
 *      publishes state()/clean()/setPaused()/subscribe() for it and draws no
 *      furniture of its own beyond the two warnings. While a run is moving,
 *      the MESSAGES stand down to the fakes and the titles do not — a hand-off
 *      can fall back to a rendered message, and nothing reads a title off the
 *      screen at all.
 *
 *   2. The COMPOSER warning. While a key is attached, the draft message is
 *      watched for REAL values from the key; each one found gets a loud
 *      banner naming the fake to use instead. Warn, never rewrite — the
 *      composer belongs to the user.
 *
 *      A PASTE is read before claude.ai takes it, because claude.ai turns a
 *      long one into an attachment the draft warning never sees. One carrying
 *      a real value is held behind a question — with the fakes, as is, or not
 *      at all — and the answer is handed back to claude.ai as the paste.
 *
 *      Anything else on the page you can TYPE INTO is the composer for this
 *      purpose, and Claude's draft-email card is the case that raised it: it
 *      renders inside the reply but is editable in place, so what it holds is
 *      what would be sent. Translating it would put the real names into the
 *      thing that leaves — back through Claude and out to a recipient — which
 *      is precisely what the key exists to prevent. So it stays in the fakes,
 *      and that is a deliberate limitation the repo owner has accepted rather
 *      than a gap to close (skippable() below is what holds it). Do not make
 *      an editable surface translate.
 *
 *   3. The KEY-UPLOAD guard, active on every claude.ai page whether or not a
 *      key is attached anywhere. The key spreadsheet is the whole real↔fake
 *      map, so it must never ride an upload into a chat by accident: a file
 *      picked, dropped or pasted that is pseudonym_key*.xlsx by name — or any
 *      .xlsx whose sheets carry the key's header fingerprint — is held back
 *      and only goes through on an affirmative "Upload anyway". Other files
 *      in the same batch pass through untouched. What goes through is handed
 *      back through the composer's own attach ladder and CONFIRMED (the file
 *      input, then a drop), and a release that never landed is said out loud
 *      rather than left to be noticed at send time — one bare re-dispatched
 *      event used to be the whole hand-off, and claude.ai ignored it.
 *
 *      The same guard asks about a PDF (src/pdfflag.js): one picked through
 *      claude.ai's own upload button, dropped or pasted by a person is held
 *      until "Upload anyway", because the pseudonymized papers go up as text
 *      and a PDF is most often an original. Only a person's own event is
 *      asked about — the extension's sends carry files asked about where they
 *      were picked — and only the PDFs wait: the rest of the batch goes on.
 *
 * Cowork note (see CLAUDE.md): the guard intercepts the page's file-chooser,
 * drop and paste events, which are generic DOM mechanics — but it is CONFIRMED
 * only on Chat. Cowork's upload traffic runs in a worker no page hook sees, so
 * treat the guard there as best-effort until seen working.
 */
(function () {
  "use strict";

  const P = window.CUMPseudo;
  const X = window.CUMXlsx;
  const M = window.CUMMasterKey;
  if (!P || !X) return;

  const KEYS_KEY = "cum_pseudo_keys"; // id -> parsed key (see popup.js)
  const CHATS_KEY = "cum_pseudo_chats"; // conversation key -> key id
  const MASTER_KEY = "cum_pseudo_master"; // every case, distilled (see masterkey.js)
  // The id the master key answers to. Not a library id — nothing is stored
  // under it — so every lookup into `keys` has to go through masterOr().
  const MASTER_ID = "cum-master-key";

  const MSG_SEL =
    '[data-testid="user-message"],[data-testid="assistant-message"],' +
    ".font-user-message,.font-claude-response,.font-claude-message";

  // Where a chat's NAME is written. The header one is this conversation's; the
  // links are other conversations, each of which gets its own chat's key
  // rather than this one's. Text nodes only, never attributes: the Cowork
  // rename confirms itself by reading the title control's aria-label, and that
  // label has to keep saying what claude.ai stored — the fake.
  const HEAD_TITLE_SEL =
    '[data-testid="chat-menu-trigger"],[data-testid="conversation-title"],' +
    '[data-testid="chat-title"],header h1,header h2,' +
    '[aria-label*="rename session" i]';
  const CONV_LINK_SEL = 'a[href*="/chat/"],a[href*="/cowork/"],a[href*="/code/"]';

  // ---- which key this conversation gets -----------------------------------

  let keys = {}; // the stored key library
  let chatMap = {}; // conversation -> key id
  let runsCache = { at: 0, runs: [], groups: [], beats: {} };
  const RUNS_TTL_MS = 20000;

  let active = null; // { id, key, compiled, compiledReals, via }
  let lastConv = null;

  function convKey() {
    const W = window.CUMWorkflow;
    return W && W.conversationKey
      ? W.conversationKey(location.href)
      : P.conversationKeyFromUrl(location.href);
  }

  function storageGet(what) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(what, (r) => resolve(r || {}));
      } catch (e) {
        resolve({});
      }
    });
  }

  // The runs, their groups, and the heartbeats of the ones claiming to be
  // moving — the hold below reads its ceiling off those. Beats are fetched only
  // for running runs: the key is rewritten every 20 seconds, and carrying it for
  // runs that finished last week would be a read per tab for nothing.
  async function refreshRuns(force) {
    const W = window.CUMWorkflow;
    if (!W || !W.RUN_IDS_KEY) return runsCache;
    if (!force && Date.now() - runsCache.at < RUNS_TTL_MS) return runsCache;
    const idsRes = await storageGet([W.RUN_IDS_KEY, "cum_run_groups"]);
    const ids = idsRes[W.RUN_IDS_KEY] || [];
    const runs = [];
    if (ids.length) {
      const res = await storageGet(ids.map((id) => W.RUN_PREFIX + id));
      for (const id of ids) if (res[W.RUN_PREFIX + id]) runs.push(res[W.RUN_PREFIX + id]);
    }
    const beats = {};
    const live = runs.filter((r) => r && r.status === "running");
    if (live.length && W.beatKey) {
      const res = await storageGet(live.map((r) => W.beatKey(r.id)));
      for (const r of live) beats[r.id] = res[W.beatKey(r.id)] || 0;
    }
    runsCache = {
      at: Date.now(),
      runs: runs,
      groups: idsRes.cum_run_groups || [],
      beats: beats,
    };
    return runsCache;
  }

  // A run carries its key the way it carries its documents — on the run. Any
  // run whose recorded chats include this conversation attaches its key here
  // without the popup being involved — and a run with no key of its own
  // answers to its GROUP's: related runs are one matter, and one matter has
  // one key (W.runPseudoKey settles whose wins).
  async function runKeyFor(conv) {
    const W = window.CUMWorkflow;
    if (!W || !W.RUN_IDS_KEY) return null;
    await refreshRuns(false);
    return runKeyIdSync(conv);
  }

  // The same answer off the runs already in hand. The title sweep asks it once
  // per conversation on screen, and a storage read per row per sweep is not a
  // thing to do to a sidebar.
  function runKeyIdSync(conv) {
    const W = window.CUMWorkflow;
    if (!W || !W.RUN_IDS_KEY || !conv) return null;
    for (const run of runsCache.runs) {
      if (!run) continue;
      const chats = run.chats || {};
      for (const cid of Object.keys(chats)) {
        const url = chats[cid] && chats[cid].url;
        if (url && P.conversationKeyFromUrl(url) === conv) {
          const id = W.runPseudoKey
            ? W.runPseudoKey(run, runsCache.runs, runsCache.groups || [])
            : run.pseudoKeyId;
          if (id) return id;
        }
      }
    }
    return null;
  }

  // Whether this conversation is one a workflow RUN opened — key or no key.
  // A run's chats take no paste until the run has a key (P.runChatPasteHold).
  function inRunChatSync(conv) {
    if (!conv) return false;
    for (const run of runsCache.runs || []) {
      const chats = (run && run.chats) || {};
      for (const cid of Object.keys(chats)) {
        const url = chats[cid] && chats[cid].url;
        if (url && P.conversationKeyFromUrl(url) === conv) return true;
      }
    }
    return false;
  }

  async function resolveActive(force) {
    const conv = convKey();
    // With a key active, only a navigation matters; without one, keep looking —
    // a run records this conversation's URL a beat after opening it.
    if (!force && conv === lastConv && active) return;
    if (conv !== lastConv) {
      // A different chat: the peek, and the key the badge was naming for the
      // titles, both belonged to the one we left.
      paused = false;
      titleKeyId = null;
      restoreDocTitle();
      // A kept occurrence belongs to the draft it was kept in.
      spots = { text: "", list: [] };
    }
    lastConv = conv;
    // The ADDRESS decides whether there is a conversation here to have a key,
    // not the identity string. "/new" is a perfectly good identity, and a key
    // found under it would be applied to every new page ever opened — which is
    // how the last matter's names came to be sitting over the next one's blank
    // composer. convKey() stays as it is: the TITLES still want an identity for
    // any page, and only this lookup wants a conversation.
    const real = P.conversationFromUrl ? P.conversationFromUrl(location.href) : conv;
    // Keep the runs fresh whatever key this chat has: a run's chat takes no
    // paste without the run's key (inRunChatSync), chat-level key or not.
    if (real) refreshRuns(false);
    let id = real ? chatMap[real] : null;
    let via = "chat";
    if (!id && real) {
      id = await runKeyFor(real);
      via = "run";
    }
    const key = id ? keys[id] : null;
    if (!key) {
      if (active) {
        active = null;
        setHold(null);
        render();
      }
      return;
    }
    // Same key object, same chat → nothing to rebuild. A RELOADED key is a new
    // object under the same id, so it falls through and recompiles.
    if (active && active.id === id && active.conv === conv && active.key === key) return;
    active = {
      id: id,
      conv: conv,
      key: key,
      compiled: P.compile(key),
      compiledReals: P.compileReals(key),
      // real → fake, for the badge's cleaner box.
      forward: P.compileForward(key),
      // the as-you-type prompt's entries (space or → to swap).
      ahead: P.compileTypeahead(key),
      via: via,
    };
    // Out with the old map's work before the memo that explains it is dropped:
    // a swap nothing can put back is a real name stranded on screen under a
    // key that no longer says why.
    restoreFakes();
    swapped = new WeakMap();
    titleClaim = new WeakMap();
    shown = 0;
    // The draft is read again under the new map: a name removed from the key
    // stops being marked, and the banner and the gate stop asking about it.
    draftSoon();
    paused = false; // a peek never outlives its chat
    // A different key means a different map, and a cleaner still holding the
    // last case's answer would be worse than an empty one. The panel clears
    // its own boxes off the key id in the state below — this side no longer
    // knows what the cleaner looks like, which is the point of the seam.
    render();
    sweepSoon();
    // The hold belongs to the RUN rather than to the tab, so a chat arrived at
    // mid-run is held from the first sweep — not from the next run write.
    refreshHold(true);
  }

  async function loadState() {
    const res = await storageGet([KEYS_KEY, CHATS_KEY, MASTER_KEY]);
    // A key loaded, replaced or attached elsewhere changes what every title on
    // this page should read. Put back what we wrote under the old library
    // before adopting the new one — a swap left standing under a map that no
    // longer explains it is exactly the silent difference the badge promises
    // there isn't.
    restoreFakes();
    swapped = new WeakMap();
    compiledLib = null;
    fwdById = new Map();
    realsById = new Map();
    titleClaim = new WeakMap();
    keys = res[KEYS_KEY] || {};
    chatMap = res[CHATS_KEY] || {};
    setMaster(res[MASTER_KEY]);
    await resolveActive(true);
  }

  try {
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== "local") return;
      if (ch[KEYS_KEY] || ch[CHATS_KEY] || ch[MASTER_KEY]) loadState();
      else if (
        ch.cum_run_groups ||
        Object.keys(ch).some((k) => k.indexOf("cum_wf_run") === 0)
      ) {
        // Every run write lands here — including the one that starts a run and
        // the one that pauses, fails or finishes it. This is what makes the
        // hold immediate in both directions rather than something a poll
        // catches up with a step later.
        runsCache.at = 0;
        // A run can be what attaches a key to a chat, so the claims the titles
        // made under the old run state are asked again.
        titleClaim = new WeakMap();
        resolveActive(true).then(() => refreshHold(true));
      }
    });
  } catch (e) {
    /* translation stays off */
  }

  // ---- display translation --------------------------------------------------

  // node -> the text this script last wrote there, so re-observing our own
  // write (or React writing the same fake back mid-stream) never loops.
  let swapped = new WeakMap();
  // Every node a swap was written into, for the marks (WeakMap can't be
  // walked). Validated against the memo on every paint, so a node restored,
  // re-rendered by claude.ai or dropped from the page simply falls out.
  const markNodes = new Set();
  // The marks' state (see "the marks", below).
  const PM = window.CUMPseudoMark;
  let mark = PM ? PM.normalizeMark(null) : null;
  let markStyle = null;
  let markTip = null;
  let hovered = null; // { node, span } under the pointer
  // The composer's own marks: the real names that go as their fakes, { range,
  // span } with span P.sendSwaps', repainted as you type.
  let draftMarks = [];
  let draftTimer = null;
  // Show the real names in the draft and send their fakes (PM.AUTOSWAP_KEY);
  // and the names kept as typed with Esc on the caret prompt, by folded real
  // value, for as long as the draft carries them.
  let autoSwap = PM ? PM.normalizeAutoSwap(undefined) : false;
  const kept = new Set();
  // The occurrences kept as typed with the composer's right-click, "Send this
  // one as typed": spans of the draft's text, carried across every edit
  // (P.shiftSpots) and dropped the moment an edit touches one. `text` is the
  // draft they were last carried to.
  let spots = { text: "", list: [] };
  const canMark = !!(PM && typeof CSS !== "undefined" && CSS.highlights && typeof Highlight === "function");
  let shown = 0; // occurrences currently swapped, for the badge
  let sweepTimer = null;

  function skippable(el) {
    if (!el) return true;
    if (el.closest('[contenteditable="true"],input,textarea,script,style')) return true;
    if (el.closest('[class*="cum-pseudo"]')) return true;
    // The extension's own furniture — the pill, the panels, the run list —
    // says what it says; it is not claude.ai's rendering to translate.
    if (el.closest('[id^="cum-"],[class*="cum-"]')) return true;
    return false;
  }

  // ---- one element's text nodes ---------------------------------------------
  //
  // The memo is per NODE and carries three things: what we wrote, what
  // claude.ai wrote, and how many swaps that was. Re-observing our own write
  // (or React writing the same fake back mid-stream) is then a no-op rather
  // than a loop, the peek has the original to put back, and a node that
  // matched nothing is remembered too so a long conversation isn't re-scanned
  // node by node on every streaming tick.
  /**
   * A text walker that can REJECT a whole subtree in one question rather than
   * asking the same one of every text node inside it.
   *
   * That difference is what makes a page-wide pass affordable: skippable()
   * costs three closest() calls, and a conversation is mostly text nodes but
   * comparatively few branches worth pruning.
   */
  function textWalker(root, prune) {
    if (!prune) return document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    return document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode: (n) =>
          n.nodeType === 1
            ? prune(n)
              ? NodeFilter.FILTER_REJECT
              : NodeFilter.FILTER_SKIP
            : NodeFilter.FILTER_ACCEPT,
      }
    );
  }

  // EVERY fake is shown as its real value, in a message as in a title — a
  // case name in a citation included (the owner, November 2026: "Every real
  // value should be shown highlighted where the fake value actually is"). A
  // message used to hold a fake inside an italic run or before a citation's
  // tail, as a published party's own name; PDF-Linker fakes inside case names
  // too (a trial-court case's parties, this case's own prior appeal, a writ's
  // real party in interest), and those stood on the page as stand-ins.
  // `messages` is kept in the signature for the callers; nothing reads it.
  function swapIn(el, compiled, messages) {
    if (!el || !compiled || !compiled.rx) return 0;
    let total = 0;
    const walker = textWalker(el);
    let node;
    while ((node = walker.nextNode())) {
      const text = node.nodeValue;
      if (!text || text.length < 2) continue;
      const prior = swapped.get(node);
      if (prior && prior.text === text) {
        total += prior.count;
        continue;
      }
      if (skippable(node.parentElement)) continue;
      const r = P.translate(compiled, text);
      if (r.count > 0) {
        node.nodeValue = r.text;
        swapped.set(node, { text: r.text, orig: text, count: r.count, spans: r.spans });
        markNodes.add(node);
        total += r.count;
      } else {
        swapped.set(node, { text: text, orig: text, count: 0 });
      }
    }
    return total;
  }

  function restoreIn(el, prune) {
    if (!el) return;
    const walker = textWalker(el, prune);
    let node;
    while ((node = walker.nextNode())) {
      const p = swapped.get(node);
      if (p && p.count > 0 && node.nodeValue === p.text) {
        node.nodeValue = p.orig;
        swapped.delete(node);
      }
    }
  }

  // What claude.ai wrote in this element, whatever this tab is showing — the
  // memo's originals where we have swapped, the live text where we haven't.
  // Every question about WHOSE title this is has to be asked of the fake: ask
  // it of a translated title and the key that translated it no longer
  // recognises its own work.
  function originalText(el) {
    let out = "";
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const p = swapped.get(node);
      out += p && p.text === node.nodeValue ? p.orig : node.nodeValue;
    }
    return out;
  }

  // Paused = "let me peek at what claude.ai is actually showing": the fakes
  // are put back and no new text is translated until resumed. Per-tab and
  // deliberately NOT persisted — a peek that silently outlived the visit
  // would be a translation quietly off. The composer warning, the typeahead
  // and the upload guard stay on: they are safety, not display.
  let paused = false;

  // The other way the display stands down, and this one is not the user's
  // choice: while a workflow run is MOVING through this chat (or through this
  // chat's matter), the MESSAGES show the fakes, because a run's hand-off can
  // fall back to the rendered message and the rendered message is what we
  // rewrite — see P.runTranslationHold, which owns the decision. It covers the
  // messages and nothing else (see translationOff/titlesOff below). Held is a
  // reading of the run's status rather than a switch: pause the run, or let it
  // fail, hold or finish, and the real names come back on their own.
  let hold = null; // { runId, name, via } or null

  // The MESSAGES stand down for either reason. The TITLES NEVER DO — not for a
  // run's hold, and not for the peek either (the repo owner's rule, September
  // 2026: the title always reads in the real names, whatever the body is
  // showing).
  //
  // Both halves of that come from the same fact. What a stand-down protects
  // against is a real name being CARRIED somewhere — a run's hand-off falling
  // back to the rendered message and pasting it into the next chat. A title is
  // not that. Nothing reads one that way: the Chat rename asks the
  // conversation API what the conversation is called, the Cowork one reads the
  // control's aria-label (never translated), Save chat and the scheduler read
  // what claude.ai wrote rather than what is on screen, and the title a run
  // WRITES is its own name run through the key by the worker first
  // (background.js, chatTitleFor). So there is nothing for a real name in a
  // title to ride.
  //
  // What standing them down DID cost was the one line telling you which case
  // you are looking at, and it cost it in both directions. Mid-run: the very
  // minutes a run is working the matter. Mid-peek: a peek asks what claude.ai
  // actually holds in the BODY, and a sidebar that goes to fakes along with it
  // is a sidebar you cannot find your way back out of.
  //
  // titlesOff is kept as a function rather than deleted: the sweep and the
  // restore both ask the question, and the answer is worth having in one place
  // if it ever stops being "never".
  function translationOff() {
    return paused || !!hold;
  }

  function titlesOff() {
    return false;
  }

  // Put back the fakes exactly as claude.ai rendered them.
  function restoreMessages() {
    for (const turn of document.querySelectorAll(MSG_SEL)) restoreIn(turn);
    shown = 0;
  }

  function restoreTitles() {
    for (const t of titleTargets()) restoreIn(t.el);
    restoreLoose();
    restoreDocTitle();
    titleShown = 0;
  }

  // Everything, for the moments when the MAP changes rather than the display:
  // a swap whose memo is about to be dropped has to go back first.
  function restoreFakes() {
    restoreMessages();
    restoreTitles();
  }

  function applyTranslationState() {
    if (translationOff()) restoreMessages();
    if (titlesOff()) restoreTitles();
    else sweepSoon();
    paintMarks();
    render();
  }

  function setPaused(on) {
    // A peek is a choice about the display; the run's hold is not one to make.
    if (hold) return;
    paused = !!on;
    applyTranslationState();
  }

  function setHold(next) {
    const before = hold ? hold.runId + "|" + hold.via : "";
    const after = next ? next.runId + "|" + next.via : "";
    if (before === after) return;
    hold = next || null;
    applyTranslationState();
  }

  // Recomputed from the runs themselves — on every run write (the storage
  // listener), and on a timer WHILE HELD so the ceiling can end a hold whose
  // driver died without one.
  async function refreshHold(force) {
    const mine = active;
    if (!mine) return setHold(null);
    const W = window.CUMWorkflow;
    if (!W || !W.RUN_IDS_KEY) return setHold(null);
    // The TTL does the pacing while held — forcing a re-read on every tick
    // would be a storage read a second, per tab, for a ceiling measured in
    // minutes.
    await refreshRuns(!!force);
    // Navigated (or the key changed) while we were reading: this answer is
    // about a chat that isn't on screen any more, and applying it would hold
    // the wrong one.
    if (active !== mine) return;
    setHold(
      P.runTranslationHold(runsCache.runs, {
        conv: mine.conv,
        beats: runsCache.beats,
      })
    );
  }

  function sweep() {
    sweepTimer = null;
    let total = 0;
    if (active && !translationOff()) {
      for (const turn of document.querySelectorAll(MSG_SEL)) total += swapIn(turn, active.compiled, true);
    }
    // The titles are swept in every state — a peek and a run's hold are both
    // about the BODY (see titlesOff), so neither has an owner to clear.
    const titles = sweepTitles();
    if (total !== shown || titles !== titleShown) {
      shown = total;
      titleShown = titles;
      render();
    }
    paintMarks();
  }

  // ---- the marks ---------------------------------------------------------------
  //
  // Every swapped name lightly highlighted, and the pseudonym under the pointer
  // when you hover one — the PDF viewer's text reader, on claude.ai. Painted
  // with the CSS Custom Highlight API over Ranges, so claude.ai's DOM is never
  // split and nothing copied carries a mark (src/pseudomark.js says why).

  // The memo entry for a node whose swap is still what the page shows, or null.
  function liveSwap(node) {
    const p = swapped.get(node);
    return p && p.count > 0 && p.spans && node.isConnected && node.nodeValue === p.text ? p : null;
  }

  function paintMarks() {
    if (!canMark) return;
    try {
      if (!mark.on) {
        CSS.highlights.delete("cum-pseudo");
        clearHover();
        return;
      }
      if (!markStyle || !markStyle.isConnected) {
        markStyle = document.createElement("style");
        markStyle.id = "cum-pseudo-mark-style";
        (document.head || document.documentElement).appendChild(markStyle);
      }
      const css = PM.markCss(mark);
      if (markStyle.textContent !== css) markStyle.textContent = css;
      const hl = new Highlight();
      for (const node of markNodes) {
        const p = liveSwap(node);
        if (!p) {
          markNodes.delete(node);
          continue;
        }
        for (const sp of p.spans) {
          const r = document.createRange();
          r.setStart(node, sp[0]);
          r.setEnd(node, sp[1]);
          hl.add(r);
        }
      }
      CSS.highlights.set("cum-pseudo", hl);
      if (hovered && !hovered.draft && !liveSwap(hovered.node)) clearHover();
    } catch (e) {
      /* a page that cannot take a highlight shows the names unmarked */
    }
  }

  function clearHover() {
    hovered = null;
    if (canMark) CSS.highlights.delete("cum-pseudo-hover");
    if (markTip) markTip.hidden = true;
  }

  // The caret under the pointer, as a text node and an offset — or null when
  // the pointer is not over text (caretRangeFromPoint snaps to the nearest
  // character wherever it is, so the answer is checked against the name's own
  // boxes before it is believed).
  function swapUnder(x, y) {
    const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
    if (!cr || cr.startContainer.nodeType !== 3) return null;
    const node = cr.startContainer;
    const p = markNodes.has(node) ? liveSwap(node) : null;
    const span = p ? PM.spanAt(p.spans, cr.startOffset) : null;
    if (!span) return null;
    const r = document.createRange();
    r.setStart(node, span[0]);
    r.setEnd(node, span[1]);
    for (const b of r.getClientRects()) {
      if (x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1) return { node: node, span: span, range: r, box: b };
    }
    return null;
  }

  function showHover(hit, x, y) {
    if (!hovered || hovered.node !== hit.node || hovered.span !== hit.span) {
      hovered = { node: hit.node, span: hit.span, draft: !!hit.draft };
      const hl = new Highlight();
      hl.add(hit.range);
      CSS.highlights.set("cum-pseudo-hover", hl);
    }
    if (!markTip || !markTip.isConnected) {
      markTip = document.createElement("div");
      markTip.className = "cum-pseudo-tip";
      markTip.setAttribute("role", "tooltip");
      document.body.appendChild(markTip);
    }
    markTip.textContent = hit.kept
      ? PM.keptTipText()
      : hit.draft
      ? PM.draftTipText(hit.span.replacement)
      : PM.tipText(hit.span[2]);
    markTip.hidden = false;
    // Under the name, kept on screen.
    const w = markTip.offsetWidth || 160;
    markTip.style.left = Math.max(4, Math.min(window.innerWidth - w - 4, x - w / 2)) + "px";
    markTip.style.top = Math.min(window.innerHeight - 30, hit.box.bottom + 6) + "px";
  }

  if (canMark) {
    let pending = null;
    document.addEventListener(
      "mousemove",
      (ev) => {
        if (!mark.on || (!markNodes.size && !draftMarks.length)) return;
        const x = ev.clientX;
        const y = ev.clientY;
        if (pending) return;
        pending = requestAnimationFrame(() => {
          pending = null;
          try {
            const hit = swapUnder(x, y) || draftUnder(x, y);
            if (hit) showHover(hit, x, y);
            else if (hovered) clearHover();
          } catch (e) {
            clearHover();
          }
        });
      },
      { passive: true }
    );
    window.addEventListener("scroll", () => hovered && clearHover(), { passive: true, capture: true });
  }

  function setMark(v) {
    mark = PM ? PM.normalizeMark(v) : mark;
    paintMarks();
    draftSoon();
    render();
  }

  // Remembered per browser, and shared by every tab on claude.ai: a change in
  // one tab's panel repaints the rest through the storage listener.
  if (PM) {
    try {
      chrome.storage.local.get([PM.MARK_KEY, PM.AUTOSWAP_KEY], (r) => {
        autoSwap = PM.normalizeAutoSwap(r && r[PM.AUTOSWAP_KEY]);
        setMark(r && r[PM.MARK_KEY]);
      });
      chrome.storage.onChanged.addListener((ch, area) => {
        if (area !== "local") return;
        if (ch[PM.AUTOSWAP_KEY]) {
          autoSwap = PM.normalizeAutoSwap(ch[PM.AUTOSWAP_KEY].newValue);
          hideTip();
          draftSoon();
          checkComposer();
          render();
        }
        if (ch[PM.MARK_KEY]) setMark(ch[PM.MARK_KEY].newValue);
      });
    } catch (e) {
      /* the defaults stand */
    }
  }

  // ---- the titles ------------------------------------------------------------
  //
  // Every chat's name the page is showing, each translated by ITS OWN chat's
  // key: the one attached to that conversation, or — where nothing is attached
  // — the one key in the library that claims the title (P.titleKeyFor). A title
  // no key claims, or one two keys claim differently, keeps the fake.
  //
  // This runs whether or not THIS chat has a key: the sidebar is where a case
  // is found, and a list of fakes is a list you cannot navigate. The badge
  // follows — it appears for titles alone and counts them — so a real name on
  // screen still always has something on screen saying why.

  let titleShown = 0; // title occurrences currently swapped, for the badge
  let titleKeyId = null; // whose key did that, for the badge's label
  let compiledLib = null; // [{ id, compiled }] — every key in the library
  let fwdById = new Map(); // key id -> forward matcher, for the cleaner
  let titleClaim = new WeakMap(); // element -> { text, id } — the last claim it made
  let docMemo = null; // { wrote, orig, count, id } while the TAB title is ours

  function libEntries() {
    if (!compiledLib) {
      compiledLib = Object.keys(keys).map((id) => ({ id: id, compiled: P.compile(keys[id]) }));
    }
    return compiledLib;
  }

  // ---- the master key --------------------------------------------------------
  //
  // Every case ever loaded, distilled to what a chat title needs and kept up
  // to date by the worker off the library's own writes (src/masterkey.js). It is
  // what makes Recents readable once a case's spreadsheet is no longer in the
  // library — the case it names is a case whose key you loaded once, for
  // anything, and never had to keep.
  //
  // Strictly a LAST resort, and strictly for TITLES:
  //
  //   Last resort, because a distilled key knows the caption and nothing else.
  //   Where a real key claims the row it wins outright, so adding this can
  //   never take a translation away or change one — only supply one where
  //   there wasn't one.
  //
  //   Titles only, because those are the two properties a message doesn't
  //   have. A caption is short enough to come out all-or-nothing; a brief run
  //   through a key that knows four names comes out half in one language and
  //   half in the other, with nothing on screen saying which half you are
  //   reading. The message sweep never sees this.
  let masterKey = null; // the synthetic pseudonym key, or null for an empty one
  let masterEntry = null; // { id, compiled } — built on first use

  function setMaster(stored) {
    masterKey = M ? M.asKey(stored) : null;
    masterEntry = null;
  }

  function masterFor() {
    if (!masterKey) return null;
    if (!masterEntry) masterEntry = { id: MASTER_ID, compiled: P.compile(masterKey) };
    return masterEntry && masterEntry.compiled.rx ? masterEntry : null;
  }

  /** The key behind an id, master included — nothing is STORED under MASTER_ID. */
  function masterOr(id) {
    if (id === MASTER_ID) return masterKey;
    return id ? keys[id] : null;
  }

  function attachedKeyId(conv) {
    if (!conv) return null;
    return chatMap[conv] || runKeyIdSync(conv);
  }

  // The compiled key one title gets, or null for "leave the fake". Memoised
  // per element against the fake it was asked about, since the answer only
  // changes when the title does.
  function titleKeyEntry(el, conv, text) {
    const cached = el && titleClaim.get(el);
    let id;
    if (cached && cached.text === text) id = cached.id;
    else {
      const pick = P.titleKeyFor({
        attachedId: attachedKeyId(conv),
        entries: libEntries(),
        text: text,
      });
      id = pick ? pick.id : null;
      // Nothing in the library claimed it. The master key answers here and
      // only here, under the same one-claimant rule the library is held to —
      // P.claimsTitle, so a short fake matching by coincidence still gets
      // nothing. It is asked LAST so it can never override a real key.
      if (!id) {
        const master = masterFor();
        if (master && P.claimsTitle(P.matchedValues(master.compiled, text))) id = MASTER_ID;
      }
      if (el) titleClaim.set(el, { text: text, id: id });
    }
    if (!id || !masterOr(id)) return null;
    if (id === MASTER_ID) return masterFor();
    const entry = libEntries().find((e) => e.id === id);
    return entry && entry.compiled.rx ? entry : null;
  }

  /**
   * The open conversation's name as CLAUDE.AI wrote it, from the one place it
   * is always written: the tab. Our own swap is unwound first, since the whole
   * point of asking is to get the fake back.
   */
  function nameOnTab() {
    const raw = docMemo && document.title === docMemo.wrote ? docMemo.orig : document.title;
    return P.docTitleParts(raw).name.trim();
  }

  const squash = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();

  /**
   * The header element carrying THIS conversation's name, where none of the
   * hooks above found it.
   *
   * Cowork's title control announces itself — aria-label="<name>, rename
   * session" — and HEAD_TITLE_SEL catches it. A CHAT's does not, and the
   * data-testids above are shapes claude.ai has been seen using rather than a
   * rule it keeps: when it stopped using them the chat header quietly stopped
   * translating, so a Cowork session read back in the real names and a chat
   * sat there in the fakes, which is exactly the sort of silent half-working
   * this feature cannot afford.
   *
   * So the fallback anchors on claude.ai's own data instead of its markup: it
   * writes the conversation's name into the TAB, and an element whose WHOLE
   * text is exactly that name is that name on the page. Whole-text equality
   * and nothing looser — an element that merely CONTAINS the title is the
   * header, or the page, and translating those would drag in text belonging to
   * no conversation at all. Links are left out: a sidebar row is another
   * conversation's title and gets its own key below.
   */
  const HEAD_FALLBACK_SEL = 'h1,h2,button,[role="heading"]';
  function headTitleFallback() {
    const want = squash(nameOnTab());
    if (want.length < 2) return null;
    let best = null;
    for (const el of document.querySelectorAll(HEAD_FALLBACK_SEL)) {
      // Cheap first, since this runs over every button on the page each sweep:
      // a title is about as long as the title, and anything wildly longer is a
      // container that happens to hold one. Only what survives that is worth
      // walking text node by text node.
      const len = el.textContent ? el.textContent.length : 0;
      if (!len || len > want.length * 4 + 20) continue;
      if (skippable(el) || el.closest(MSG_SEL) || el.closest("a[href]")) continue;
      if (squash(originalText(el)) !== want) continue;
      // The deepest one: an element and its wrapper both read as the title,
      // and the wrapper carries whatever else sits beside it.
      if (!best || best.contains(el)) best = el;
    }
    return best;
  }

  function titleTargets() {
    const found = [];
    const here = convKey();
    if (here) {
      for (const el of document.querySelectorAll(HEAD_TITLE_SEL)) found.push({ el: el, conv: here });
      // Always, not only where the hooks above found nothing: one of them
      // landing says a header heading exists, not that it is this
      // conversation's name. A duplicate is dropped below.
      const el = headTitleFallback();
      if (el && !found.some((t) => t.el === el)) found.push({ el: el, conv: here });
    }
    for (const a of document.querySelectorAll(CONV_LINK_SEL)) {
      // A link to a chat INSIDE a message is part of the message — Claude
      // writes them — and it belongs to the message sweep, under this chat's
      // key. Left in here it would be a title target with another chat's
      // identity, and the two sweeps would take turns undoing each other.
      if (a.closest(MSG_SEL)) continue;
      // The href PROPERTY, which is absolute — the same shape convKey() reads
      // off location, so a sidebar row and the chat it opens are one identity.
      const conv = P.conversationKeyFromUrl(a.href || "");
      if (conv) found.push({ el: a, conv: conv });
    }
    // One title, once. Two of these selectors can land on nested elements —
    // a row's link around a heading — and the outer one already carries the
    // inner one's text nodes, so counting both would double every swap on the
    // badge.
    return found.filter(
      (t, i) =>
        found.findIndex((o) => o.el === t.el) === i &&
        !found.some((o, j) => j !== i && o.el !== t.el && o.el.contains(t.el))
    );
  }

  // ---- everywhere else a case's name is written ------------------------------
  //
  // titleTargets() above finds a title by being told where one is: the header
  // controls, and links whose href IS a conversation. That covers the chat
  // you are in and a sidebar row that happens to be an anchor, and it misses
  // every list claude.ai builds some other way — the Recents page, a project's
  // own page, the Chats and Tasks margin, where a row is a button, a div with
  // a click handler, or a link to somewhere that is not /chat/. Those are
  // exactly the lists a case gets FOUND in, and they were the ones still
  // reading in the fakes.
  //
  // Naming those shapes would be guessing at unversioned markup and would go
  // stale the same way. So the rest of the page is swept as a whole, with the
  // MASTER KEY, which is the one matcher that does not need to know which row
  // belongs to which case — it holds every case at once, so each row comes out
  // in its own case's real name from a single pass.
  //
  // Four limits keep a page-wide pass honest:
  //
  //   ONE CLAIMANT PER ROW. The targeted pass gets that from P.titleKeyFor;
  //   here it is asked of each text node, which in a list IS a row. Without
  //   it a case binding the fake "Doe" would rename a chat called "Doe hours"
  //   that has nothing to do with the matter — a wrong case name over a chat
  //   being worse than the pseudonym it replaced, on this path as on that one.
  //
  //   RENDERED TURNS ARE PRUNED. A message belongs to the message sweep, under
  //   this chat's own full key. A distilled key must never touch one (see
  //   src/masterkey.js) and it never gets the chance.
  //
  //   TITLE-LENGTH TEXT ONLY. A chat title is capped at 100 characters; a
  //   paragraph is not. The ceiling is what keeps this about names in lists
  //   rather than prose that a turn selector happened to miss.
  //
  //   IT STANDS DOWN WITH THE TITLES, for the peek and nothing else. It used
  //   to stand down for a run's hold too, on the reasoning that something we
  //   merely BELIEVE is a title is something a hand-off might read — but a
  //   hand-off reads TURNS, and the prune above is now the run's own list of
  //   them rather than the message sweep's shorter one. Holding this pass on
  //   top of that bought nothing and cost the reader half their sidebar: the
  //   chats a run had not opened as links sat in the fakes for the length of
  //   the run, beside the ones that did not.
  //
  // The library is not merged in beside the master key, and does not need to
  // be: the worker folds every library key INTO the master key already, so
  // the cases here are the library's own cases plus the ones whose
  // spreadsheets have since gone. Merging the full keys would put every
  // declarant and address in one matcher, which is the merged library
  // src/masterkey.js exists to avoid being.
  //
  // The turn prune is P.turnSelector() rather than MSG_SEL: MSG_SEL is what
  // the MESSAGE sweep translates, and it is a SUBSET of the shapes a run will
  // read a reply out of (workflow-run.js falls through to [data-is-streaming]
  // when nothing else matches). Pruning the smaller list left a turn shape the
  // run can reach and this pass would rewrite — the exact leak that made
  // standing the whole pass down look like the only safe answer.
  const LOOSE_PRUNE_SEL =
    P.turnSelector() +
    ',[contenteditable="true"],input,textarea,script,style,svg,' +
    '[id^="cum-"],[class*="cum-"]';
  const LOOSE_MAX = 160; // a title, with room for the "· 2 days ago" beside it

  function loosePrune(el) {
    try {
      return el.matches(LOOSE_PRUNE_SEL);
    } catch (e) {
      return true; // unreadable is not walked into
    }
  }

  function looseRoot() {
    return document.body || document.documentElement || null;
  }

  function sweepLoose() {
    // No stand-down at all. This is a TITLE pass — the one that reaches the
    // lists claude.ai does not draw as links — and titles never stand down
    // (see titlesOff). It used to go down with the messages, which mid-run
    // left one chat reading back by name and the chat beside it in the fake,
    // decided by nothing but which of the two title passes happened to reach
    // it: a title drawn as a link the targeted pass proves and keeps, and
    // every other list (Recents, a project's page, the Chats and Tasks margin,
    // a header the data-testids no longer name) is this pass's alone.
    //
    // What made that look necessary was the worry that something this pass
    // merely BELIEVES is a title could be prose a hand-off then reads. That is
    // a question about the PRUNE, and it is answered there: the walk skips
    // every turn shape the run itself can find (LOOSE_PRUNE_SEL, above), so
    // what a run can read is what this pass can never touch. The ceiling and
    // the one-claimant rule below are unchanged.
    const master = masterFor();
    const root = looseRoot();
    if (!master || !root) return 0;
    let total = 0;
    const walker = textWalker(root, loosePrune);
    let node;
    while ((node = walker.nextNode())) {
      const text = node.nodeValue;
      if (!text || text.length < 2 || text.length > LOOSE_MAX) continue;
      const prior = swapped.get(node);
      if (prior && prior.text === text) {
        total += prior.count;
        continue;
      }
      // The one-claimant rule, asked of each TEXT NODE — which in a list is a
      // row. It is what the targeted pass gets from P.titleKeyFor and what a
      // whole-page pass would otherwise have thrown away: a key binding "Doe"
      // would rename a chat called "Doe hours" that has nothing to do with the
      // case. A distinctive fake claims a row; a short one has to bring a
      // second fake from the same case with it.
      const r = P.claimsTitle(P.matchedValues(master.compiled, text))
        ? P.translate(master.compiled, text)
        : { text: text, count: 0 };
      if (r.count > 0) {
        node.nodeValue = r.text;
        swapped.set(node, { text: r.text, orig: text, count: r.count, spans: r.spans });
        markNodes.add(node);
        total += r.count;
      } else {
        swapped.set(node, { text: text, orig: text, count: 0 });
      }
    }
    return total;
  }

  function restoreLoose() {
    const root = looseRoot();
    if (root) restoreIn(root, loosePrune);
  }

  function sweepTitles() {
    const master = masterFor();
    // An empty LIBRARY is not an empty map any more: the master key is the
    // whole point of a case whose spreadsheet is no longer loaded, and this
    // guard was refusing to sweep anything at all for exactly that operator.
    if (!Object.keys(keys).length && !master) return 0;
    let claimed = 0;
    let owner = null;
    for (const t of titleTargets()) {
      const fake = originalText(t.el);
      if (!fake || fake.length < 2) continue;
      const entry = titleKeyEntry(t.el, t.conv, fake);
      if (!entry) {
        restoreIn(t.el);
        continue;
      }
      const n = swapIn(t.el, entry.compiled);
      if (n) {
        claimed += n;
        owner = owner || entry.id;
      }
    }
    // Then the rest of the page. This runs SECOND so a real key always gets
    // first refusal on a title it knows — the master key fills in behind it
    // and can never overwrite it, since a node already swapped comes back off
    // the memo untouched.
    const loose = sweepLoose();
    // ...and that memo is why `loose` is the page's whole count rather than a
    // second one to add: it re-walks what the pass above just swapped and
    // counts it from the memo. Adding the two would double every sidebar row.
    let total = loose || claimed;
    if (!owner && loose) owner = MASTER_ID;
    const doc = sweepDocTitle();
    total += doc;
    if (doc && !owner) owner = docMemo && docMemo.id;
    // Cleared when this pass found nobody, not just set when it found someone.
    // It is a statement about what is on screen NOW: a page whose titles have
    // gone (a sidebar closed, a list re-rendered, a blank composer opened) but
    // whose owner stayed behind left the button lit and naming a case with
    // nothing on the page translated at all.
    titleKeyId = owner || null;
    return total;
  }

  // The tab, which is a title like any other — claude.ai's own tail ("… -
  // Claude") left exactly as written, and the swap held in a memo so our own
  // write is never mistaken for the site's and CUMPseudoView.docTitle below
  // can still answer with what the site wrote.
  function sweepDocTitle() {
    const cur = document.title;
    if (docMemo && cur === docMemo.wrote) return docMemo.count;
    const parts = P.docTitleParts(cur);
    const conv = convKey();
    if (!parts.name.trim()) {
      docMemo = null;
      return 0;
    }
    const entry = titleKeyEntry(null, conv, parts.name);
    if (!entry) {
      docMemo = null;
      return 0;
    }
    const r = P.translate(entry.compiled, parts.name);
    if (!r.count) {
      docMemo = null;
      return 0;
    }
    docMemo = { wrote: r.text + parts.tail, orig: cur, count: r.count, id: entry.id };
    document.title = docMemo.wrote;
    return r.count;
  }

  function restoreDocTitle() {
    if (docMemo && document.title === docMemo.wrote) document.title = docMemo.orig;
    docMemo = null;
  }

  // The tab title as CLAUDE.AI wrote it — the fake — whatever this tab is
  // showing. Anything that reads the title to NAME something (Save chat's
  // filename, the scheduler's "this chat") reads it through here, so a swap
  // made for the eyes never becomes a name that leaves the browser.
  //
  // plainText is the same answer for an ELEMENT: what claude.ai rendered
  // inside it, with this tab's swaps taken back out. Save chat's incognito
  // fallback reads the mounted turns off the page when there is no
  // conversation record to fetch, and a file on disk is not display.
  window.CUMPseudoView = {
    docTitle: function () {
      return docMemo && document.title === docMemo.wrote ? docMemo.orig : document.title;
    },
    plainText: function (el) {
      return el ? originalText(el) : "";
    },
    // ---- for a copy of a reply kept off the page (src/copy-ruling.js) -------
    // claude.ai unloads replies scrolled out of view, so the bottom Ruling
    // button keeps a copy of the ruling. It is kept as claude.ai WROTE it (the
    // fakes), and shown the way the page is showing names at the moment of the
    // copy — real names with translation on, the fakes with the fakes toggle
    // on or a run's hold — so a kept copy never carries names the page is not
    // showing.
    /** What claude.ai wrote in one text node, whatever this tab shows there. */
    nodeOriginal: function (node) {
      const p = node ? swapped.get(node) : null;
      return p && p.text === node.nodeValue ? p.orig : node ? node.nodeValue : "";
    },
    /** A clone of `el` with every swap put back: claude.ai's own text. */
    originalClone: function (el) {
      const copy = el.cloneNode(true);
      const a = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const b = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
      let n;
      let m;
      while ((n = a.nextNode()) && (m = b.nextNode())) {
        const p = swapped.get(n);
        if (p && p.count > 0 && p.text === n.nodeValue) m.nodeValue = p.orig;
      }
      return copy;
    },
    /** `el` (a detached or off-screen copy) translated as the messages are now. */
    showLike: function (el) {
      if (!el || !active || !active.compiled || !active.compiled.rx || translationOff()) return 0;
      let total = 0;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const text = node.nodeValue;
        if (!text || text.length < 2) continue;
        const r = P.translate(active.compiled, text);
        if (r.count > 0) {
          node.nodeValue = r.text;
          total += r.count;
        }
      }
      return total;
    },
    // ---- what the key button in the tray renders from ----------------------
    // This module owns the keys, the sweep and the peek; src/key-panel.js owns
    // the button and its panel. The seam is deliberately data and verbs, not
    // DOM: nothing about how it looks lives on this side of it.
    state: function () {
      return viewState();
    },
    clean: function (text) {
      return clean(text);
    },
    setPaused: function (on) {
      setPaused(on);
    },
    /** The marks' settings ({ on, color, alpha }), and whether this browser can paint them. */
    mark: function () {
      return { on: mark ? mark.on : false, color: mark ? mark.color : "", alpha: mark ? mark.alpha : 0, can: canMark };
    },
    /** Whether a real name typed into the composer is swapped once the caret leaves it. */
    autoSwap: function () {
      return { on: autoSwap, can: !!PM };
    },
    /** Called on every render with the new state; answers an unsubscribe. */
    subscribe: function (fn) {
      if (typeof fn !== "function") return function () {};
      watchers.push(fn);
      try {
        fn(viewState());
      } catch (e) {
        /* the next render will try it again */
      }
      return function () {
        const i = watchers.indexOf(fn);
        if (i !== -1) watchers.splice(i, 1);
      };
    },
  };

  function sweepSoon() {
    if (sweepTimer) return;
    sweepTimer = setTimeout(sweep, 180);
  }

  const mo = new MutationObserver(() => {
    // Titles are translated with or without a key on THIS chat, so the sweep
    // runs whenever there is anything at all to translate with — the master
    // key included. Asking only the LIBRARY was the same mistake sweepTitles
    // made: an operator whose cases are all in the master key and whose
    // library is empty got no sweep at all, on any page.
    if (active || Object.keys(keys).length || masterFor()) sweepSoon();
  });

  // ---- what the key button shows, and the composer warning -------------------
  //
  // There is no floating badge any more. It said the right things — which case
  // this tab is translating, how many swaps are showing, whether a run is
  // holding the messages — and it said them from a draggable lozenge sitting
  // over claude.ai's page, which is one more thing to move out of the way.
  // Everything it said now belongs to the key button in the tray
  // (src/key-panel.js), beside Save.
  //
  // The invariant it existed for is untouched, and is the reason the button
  // carries a live count rather than only opening a panel: a real name on
  // screen must always have something on screen saying why. A closed panel
  // would break that; a button reading "🔑 12" does not.
  //
  // So this module keeps the machinery and publishes it. state() is what the
  // badge used to render, as data; clean() is the cleaner's translation;
  // subscribe() fires on every render so the button follows the sweep without
  // polling it.

  let warnBox = null;
  const watchers = [];

  // The key this tab is translating WITH, for the badge and the cleaner: the
  // chat's own where one is attached, and otherwise whichever key is doing the
  // title swaps. A sidebar read in real names is still translation, and the
  // badge is the thing that says so.
  function displayKey() {
    if (active) return { id: active.id, key: active.key, forward: active.forward };
    const key = masterOr(titleKeyId);
    if (!key) return null;
    if (!key.master && !fwdById.has(titleKeyId))
      fwdById.set(titleKeyId, P.compileForward(key));
    // The CLEANER is a write-side tool — you type a paragraph and paste what
    // comes back into a chat — so it may only ever run on a key that knows the
    // whole case. The master key knows a caption: it would swap the parties,
    // hand back everything else verbatim, and it would LOOK cleaned. That is
    // the one direction a distilled key must not be pointed in, so it labels
    // the badge and translates the titles and offers no cleaner at all.
    return {
      id: titleKeyId,
      key: key,
      forward: key.master ? null : fwdById.get(titleKeyId),
    };
  }

  /**
   * What the key button shows. The badge's own sentence, taken apart into the
   * pieces that made it, so the button can show a count and its panel can show
   * the whole thing.
   */
  function viewState() {
    const disp = displayKey();
    const held = hold ? { name: hold.name || "", via: hold.via || "" } : null;
    // Attachment or evidence — P.keyInPlay owns that rule, and it is the same
    // rule for the key button and the fakes toggle because they make the same
    // claim. A key that is merely AVAILABLE (the master key stands by on every
    // page there is) lights neither.
    const inPlay =
      !!disp &&
      P.keyInPlay({
        attached: !!active,
        names: shown,
        titles: titleShown,
        paused: paused,
        held: !!hold,
      });
    if (!inPlay) return { on: false, names: 0, titles: 0, paused: paused, hold: held };
    return {
      on: true,
      id: disp.id,
      // Attached to THIS conversation, as against a key that is only reading
      // the chat names in the lists back. The panel says which; so must the
      // button, or a lit button on a page with no conversation to attach to
      // reads as an attachment that cannot exist.
      attached: !!active,
      // What this key is CALLED (P.keyTitle): the case folder it was picked
      // from where there is one, the case hint where there isn't. With two
      // cases open in two tabs, every key file is named pseudonym_key.xlsx and
      // the button has to say WHICH case this tab is translating. (The tab
      // already shows the real names — the label reveals nothing the
      // translation doesn't.)
      name: P.keyTitle ? P.keyTitle(disp.key) : disp.key.name || "pseudonym key",
      master: !!disp.key.master,
      caseCount: disp.key.caseCount || 0,
      names: shown,
      titles: titleShown,
      paused: paused,
      hold: held,
      // A distilled key must never be pointed at the write side (see
      // displayKey), so the panel is told whether there is a cleaner at all
      // rather than being left to work it out.
      canClean: !!disp.forward,
    };
  }

  function render() {
    const st = viewState();
    if (!st.on) {
      if (warnBox) {
        warnBox.remove();
        warnBox = null;
      }
      // Nothing is translated, so there is no key to hold a send against: a
      // hold that outlived its key would be a composer wedged by a warning
      // with nowhere left to show itself.
      sendHeld = null;
      hideTip();
    }
    for (const fn of watchers) {
      try {
        fn(st);
      } catch (e) {
        /* one bad watcher must not stop the rest, or the sweep */
      }
    }
  }

  // ---- the cleaner: type real names, read out fakes --------------------------
  //
  // The ReAnonymize direction — longest real first, keeps left verbatim,
  // common English never touched. It writes nothing into the composer: pasting
  // the cleaned text is deliberately the user's own move, and it is the key
  // button's panel that shows the boxes now.
  //
  // Only ever run on a key that knows the WHOLE case (see displayKey): a
  // distilled master key would swap the parties, hand back everything else
  // verbatim, and look cleaned.

  function clean(text) {
    const disp = displayKey();
    const src = String(text == null ? "" : text);
    if (!disp || !disp.forward) return { text: src, count: 0, can: false };
    const r = P.translate(disp.forward, src);
    return { text: r.text, count: r.count, can: true };
  }

  function warnHtmlFor(hits) {
    const bits = hits.slice(0, 4).map((h) => {
      const real = document.createElement("b");
      real.textContent = "“" + h.real + "”";
      const fake = document.createElement("b");
      fake.textContent = "“" + h.fake + "”";
      const line = document.createElement("div");
      line.className = "cum-pseudo-warn-line";
      line.append(real, " is a real value — the chat should say ", fake, ".");
      return line;
    });
    return bits;
  }

  // The banner the operator closed, by what it was warning about
  // (P.draftWarnSig): it stays closed while the draft carries exactly those
  // real names and comes back the moment a different one appears. Never
  // remembered past the tab — a closed warning that outlived the draft would
  // be a warning quietly off.
  let warnDismissed = "";

  // The send this gate is holding — { sig, head, note } — or null. Declared
  // beside the closing it is lifted by; the gate itself is further down.
  let sendHeld = null;

  // The editor's text the way the banner reads it for a rewrite: every text
  // node in order, with a line break wherever the block changes, so a name
  // cannot be matched across two paragraphs that merely touch. `nodes`
  // carries each node's offset into the text so a span can be selected.
  const BLOCK_SEL = "p,div,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th";
  function editorText(ed) {
    const walker = document.createTreeWalker(ed, 4 /* SHOW_TEXT */);
    const nodes = [];
    let text = "";
    let lastBlock = null;
    let n;
    while ((n = walker.nextNode())) {
      const block = n.parentElement && n.parentElement.closest ? n.parentElement.closest(BLOCK_SEL) : null;
      if (nodes.length && block !== lastBlock) text += "\n";
      lastBlock = block;
      nodes.push({ node: n, at: text.length });
      text += n.nodeValue || "";
    }
    return { text: text, nodes: nodes };
  }

  // The DOM point for an offset into editorText's text, or null.
  function pointAt(nodes, offset) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const e = nodes[i];
      const len = (e.node.nodeValue || "").length;
      if (offset >= e.at && offset <= e.at + len) return { node: e.node, offset: offset - e.at };
    }
    return null;
  }

  // The other way: a DOM point (a text node and an offset in it) as an offset
  // into editorText's text, or -1 where the point is not in one of its nodes.
  function offsetOf(nodes, node, offset) {
    for (const e of nodes) if (e.node === node) return e.at + offset;
    return -1;
  }

  // The kept-as-typed occurrences, carried to the draft as it reads now.
  function liveSpots(text) {
    if (spots.text !== text) {
      spots.list = spots.list.length ? P.shiftSpots(spots.text, text, spots.list) : [];
      spots.text = text;
    }
    return spots.list;
  }

  // The draft as every matcher reads it: the kept occurrences blanked out, the
  // same length, so the marks, the send's fakes, the banner and the gate all
  // pass over them and every offset still points into the draft.
  function keptText(text) {
    return P.maskSpots(text, liveSpots(text));
  }

  // Whether the caret stands at the end of a kept occurrence — the typeahead
  // offers nothing there, and space and → swap nothing.
  function caretOnKept(ed) {
    if (!spots.list.length) return false;
    const sel = window.getSelection();
    if (!ed || !sel || !sel.rangeCount) return false;
    const r = sel.getRangeAt(0);
    const read = editorText(ed);
    const at = offsetOf(read.nodes, r.startContainer, r.startOffset);
    return at !== -1 && liveSpots(read.text).some((sp) => at >= sp.start && at <= sp.end);
  }

  /**
   * Type the fake over every span `spansOf(text)` finds in the draft. One
   * occurrence at a time, re-reading the editor after each, because the
   * rewrite moves everything after it. The same door the typeahead uses
   * (select, then insertText): ProseMirror takes it as ordinary typing, so
   * Ctrl+Z brings the real name back.
   *
   * Returns how many were rewritten. Bounded, so an editor that refuses the
   * edit cannot hold the page in a loop that never ends.
   */
  function typeOver(spansOf) {
    if (!active || !active.compiledReals.rx) return 0;
    const ed = editorEl();
    if (!ed) return 0;
    const sel = window.getSelection();
    let done = 0;
    for (let guard = 0; guard < 200; guard++) {
      const read = editorText(ed);
      const spans = spansOf(read.text);
      if (!spans.length) break;
      const span = spans[0];
      const from = pointAt(read.nodes, span.start);
      const to = pointAt(read.nodes, span.end);
      if (!from || !to || !sel) break;
      const range = document.createRange();
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
      sel.removeAllRanges();
      sel.addRange(range);
      ed.focus();
      const ok = document.execCommand("insertText", false, span.replacement);
      // An editor that did not take the edit would hand back the same span
      // forever; the text is compared rather than the verdict trusted.
      if (!ok && editorText(ed).text === read.text) break;
      done++;
    }
    hideTip();
    return done;
  }

  /** The banner's Accept: the fake over every occurrence of `real` — all warned values when empty. */
  function acceptInDraft(real) {
    return typeOver((t) => P.draftSpans(active.compiledReals, keptText(t), real));
  }

  /**
   * Accept with the draft showing real names: a name kept with Esc is let go,
   * so it is marked again and goes as its fake at the send, and only what
   * still would not (a party inside a citation) is typed over now.
   */
  function acceptName(real) {
    if (!autoSwap) return acceptInDraft(real);
    if (real) kept.delete(P.fold(real));
    else kept.clear();
    const read = draftReals();
    for (const h of read ? read.hits : []) if (!real || P.fold(h.real) === P.fold(real)) acceptInDraft(h.real);
    draftSoon();
  }

  function closeWarn(sig) {
    warnDismissed = sig;
    // Closing IS the release: a send this gate held for exactly these values
    // goes the next time it is pressed (see sendGate below). Never a send of
    // its own — the ✕ lifts the hold and stops there.
    if (sendHeld && sendHeld.sig === sig) sendHeld = null;
    if (warnBox) warnBox.hidden = true;
  }

  function acceptButton(label, real, title) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cum-pseudo-warn-accept";
    b.textContent = label;
    b.title = title;
    // The click must not take the caret away from the composer before the
    // rewrite: the edit is typed into whatever is focused.
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      acceptName(real);
      checkComposer();
    });
    return b;
  }

  // What stands in the draft right now — one reading, shared by the banner and
  // by the send gate, so the two can never disagree about what is in the box.
  // null when there is nothing to read it against (no key attached).
  //
  // `swaps` are the real names the send fakes (P.sendSwaps, with the switch
  // on): they are marked, not warned about. The hits are what would still
  // reach Claude as written once those are faked — a name kept with Esc, a
  // party inside a citation, every name with the switch off — the caret
  // prompt's value included: the banner filters that one out because the
  // prompt is already offering it, but a send carries it like any other name.
  function draftReals() {
    if (!active || !active.compiledReals.rx) return null;
    const ed = editorEl();
    const text = ed ? ed.innerText || ed.textContent || "" : "";
    // A draft opening with a Cross-Opener report — pincites, an opinion, a
    // code section or a Shepard's report copied out of Lexis+ or Westlaw — is
    // published law, declared safe. The warning stands down for that draft
    // (P.isLawReport), and so does the gate.
    const report = !!text && P.isLawReport(text);
    if (!text || report) return { text: text, report: report, swaps: [], hits: [] };
    let swaps = [];
    const read = editorText(ed);
    // An occurrence kept as typed with the right-click is not faked, not
    // warned about and not held: it is blanked out of what is read here.
    const base = keptText(read.text);
    let left = base;
    if (autoSwap) {
      // A kept name the draft no longer carries is forgotten: typed again, it
      // is marked again.
      if (kept.size) {
        const here = new Set(P.findReals(active.compiledReals, read.text).map((h) => P.fold(h.real)));
        for (const k of Array.from(kept)) if (!here.has(k)) kept.delete(k);
      }
      swaps = P.sendSwaps(active.compiledReals, base, kept);
      left = P.swappedText(base, swaps);
    }
    return { text: text, report: report, swaps: swaps, hits: P.findReals(active.compiledReals, left) };
  }

  function checkComposer() {
    const read = draftReals();
    if (!read) {
      sendHeld = null;
      if (warnBox) warnBox.hidden = true;
      return;
    }
    const all = read.hits;
    // A hold belongs to the set of names it was taken over; once the draft
    // says something else, it is a fresh reading and the banner goes back to
    // being a warning. Cleared before the filter below, which reads it.
    if (sendHeld && sendHeld.sig !== P.draftWarnSig(all)) sendHeld = null;
    const hits = all.filter(
      // The value the caret prompt is offering right now is being handled —
      // the banner covers everything the caret is NOT on. A HELD send shows
      // them all: the prompt is moot once the draft has tried to leave.
      (h) =>
        sendHeld ||
        !(tipHit && tipEl && !tipEl.hidden && P.fold(h.real) === P.fold(tipHit.real))
    );
    if (!hits.length) {
      sendHeld = null;
      if (warnBox) warnBox.hidden = true;
      warnDismissed = ""; // a clean draft forgets the closing; the next real name warns again
      return;
    }
    const sig = P.draftWarnSig(hits);
    if (sig === warnDismissed) {
      if (warnBox) warnBox.hidden = true;
      return;
    }
    // Redrawing the same warning on every 900ms tick would pull the buttons
    // out from under a click; the box is rebuilt only when what it says
    // changes — and a held send changes what it says, so it is part of the
    // signature the redraw is judged on rather than a repaint nothing asks for.
    const drawSig = (sendHeld ? "held|" : "") + sig;
    if (warnBox && !warnBox.hidden && warnBox.dataset.sig === drawSig) return;
    if (!warnBox) {
      warnBox = document.createElement("div");
      warnBox.className = "cum-pseudo-warn";
      document.documentElement.appendChild(warnBox);
    }
    warnBox.hidden = false;
    warnBox.dataset.sig = drawSig;
    warnBox.classList.toggle("cum-pseudo-warn-held", !!sendHeld);
    warnBox.textContent = "";
    const x = document.createElement("button");
    x.className = "cum-pseudo-warn-x";
    x.type = "button";
    x.textContent = "✕";
    x.title = sendHeld
      ? "Close — keeps the real name and releases the held send, so the next Enter goes as written"
      : "Close — until a different real name is in the draft";
    x.addEventListener("mousedown", (e) => e.preventDefault());
    x.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeWarn(sig);
    });
    warnBox.appendChild(x);
    const head = document.createElement("div");
    head.className = "cum-pseudo-warn-head";
    head.textContent = sendHeld ? sendHeld.head : "⚠ Real name in your draft";
    warnBox.appendChild(head);
    const shown = hits.slice(0, 4);
    const lines = warnHtmlFor(shown);
    for (let i = 0; i < lines.length; i++) {
      lines[i].appendChild(
        acceptButton("Accept", shown[i].real, "Type “" + shown[i].fake + "” over “" + shown[i].real + "” in the draft")
      );
      warnBox.appendChild(lines[i]);
    }
    if (hits.length > 4) {
      const more = document.createElement("div");
      more.className = "cum-pseudo-warn-line";
      more.textContent = "…and " + (hits.length - 4) + " more.";
      warnBox.appendChild(more);
    }
    if (hits.length > 1) {
      const row = document.createElement("div");
      row.className = "cum-pseudo-warn-row";
      row.appendChild(acceptButton("Accept all", "", "Type the fakes over every real name in the draft"));
      warnBox.appendChild(row);
    }
    // A send that did nothing has to say so in words, and say what the two
    // ways out do — a composer that swallowed an Enter and only showed the
    // same warning as before would read as claude.ai being slow.
    if (sendHeld) {
      const note = document.createElement("div");
      note.className = "cum-pseudo-warn-note";
      note.textContent = sendHeld.note;
      warnBox.appendChild(note);
    }
  }

  // ---- the send gate ----------------------------------------------------------
  //
  // The decision is P.sendHold (pure, tested, and documented there — what
  // opens the gate, what it refuses to do, and why it has no timeout). This is
  // the wiring: the two ways a human sends on claude.ai, each caught in the
  // capture phase before the page's own handler, and the banner redrawn as the
  // reason nothing happened.
  //
  // Cowork note (CLAUDE.md): keydown capture on window is generic mechanics and
  // is confirmed on both surfaces, so the Enter path carries the gate on Chat
  // and Cowork alike. The CONTROL is the surface-specific half — Cowork's reads
  // "Start Task" — so it is found the way this repo finds controls now: what it
  // says about itself, through the same tested caption test the Cowork driver
  // uses (CUMCowork.isSendCaption), with both drivers' own finders consulted
  // first. A control neither recognizes still cannot get a real name out of a
  // held draft by mouse alone: the draft is unchanged, so the next Enter holds,
  // and the banner is already on screen naming what is in it.

  /**
   * Judge a send. Returns true when it must not go, and leaves the banner
   * showing why.
   */
  function sendGate(ev) {
    const read = draftReals();
    if (!read) return false;
    const v = P.sendHold({
      hits: read.hits,
      dismissed: warnDismissed,
      report: read.report,
      // A send the extension itself made is not a keystroke of the operator's
      // and is never held here; the events our own drivers dispatch are
      // untrusted by construction.
      trusted: !ev || ev.isTrusted !== false,
    });
    if (!v.hold) {
      sendHeld = null;
      return false;
    }
    sendHeld = { sig: v.sig, head: v.head, note: v.note };
    // The caret prompt is moot: the value it was offering is in the draft that
    // just tried to leave, and the banner is about to name it with the rest.
    hideTip();
    checkComposer();
    // A second Enter against the same hold draws the same banner, and a banner
    // that does not move is a keystroke with no answer at all. The flash is
    // restarted by hand because the class is already on the box.
    if (warnBox) {
      warnBox.classList.remove("cum-pseudo-warn-flash");
      void warnBox.offsetWidth;
      warnBox.classList.add("cum-pseudo-warn-flash");
    }
    return true;
  }

  // The gate covers exactly the editor the banner reads (draftReals above), so
  // the two can never disagree about which box is being judged. An Enter
  // anywhere else on the page — a search field, a rename — is not a send and is
  // left alone.
  function inEditor(node) {
    const ed = editorEl();
    if (!ed || !node) return false;
    return node === ed || (ed.contains && ed.contains(node));
  }

  // Every control that says it sends: both drivers' own finders (Chat's
  // "Send message", Cowork's "Start Task"), then the caption test on whatever
  // was actually clicked, so a relabelled button is still recognized. The
  // caption test is prefix-anchored in the tested module, which is why
  // "Send feedback" cannot press as sending.
  const SEND_TESTID_RE = /^send[-_ ]?(button|message)?$/i;

  function saysSend(el) {
    const K = window.CUMCowork;
    const attr = (n) => (el.getAttribute && el.getAttribute(n)) || "";
    if (SEND_TESTID_RE.test(attr("data-testid").trim())) return true;
    if (!K || !K.isSendCaption) return false;
    return (
      K.isSendCaption(attr("aria-label")) ||
      K.isSendCaption(attr("title")) ||
      K.isSendCaption(el.textContent)
    );
  }

  function sendControlOf(node) {
    const el = node && node.closest ? node.closest('button,[role="button"]') : null;
    if (!el) return null;
    // Never one of ours. The extension's own controls are not claude.ai's send
    // button, and a gate that swallowed a click on Accept or on the key button
    // would hold the draft shut with its own way out.
    const C = window.CUMComposer;
    if (C && C.isOurs && C.isOurs(el)) return null;
    // What the clicked control says about itself, first: it costs two attribute
    // reads and answers for the button this gate is actually about.
    if (saysSend(el)) return el;
    // Only then the drivers' own finders, for a control that says nothing —
    // an icon with no label, which both surfaces have worn.
    for (const driver of [window.CUMCoworkSend, window.CUMComposer]) {
      let found = null;
      try {
        found = driver && driver.findSend ? driver.findSend() : null;
      } catch (e) {
        found = null; // a finder that throws must not decide the gate
      }
      if (found && (found === el || found.contains(el) || el.contains(found))) return el;
    }
    return null;
  }

  // ---- the fakes typed in as the draft leaves ----------------------------------
  //
  // With the switch on (PM.AUTOSWAP_KEY) the draft shows the real names you
  // type, marked, and the send carries their fakes. claude.ai sends what stands
  // in the box, so the fakes are typed over the marked names at the send: a
  // person's send of a draft with a marked name is held for the moment it
  // takes to type them in, through the Accept door (select, insertText), and
  // then made again through the composer's own control. The boundary stays
  // structural — what leaves is what stands in the box — and the draft is read
  // again before the send is pressed: one that still carries a marked name is
  // not sent, and says so.
  //
  // It runs after the real-name gate and the PDF question, so a held draft and
  // an unanswered PDF are still asked about first; the PDF question's yes comes
  // through here too (fakeThenSend), since our own click passes every gate.

  let faking = false;

  function fakeAtSend(ev) {
    if (!ev || ev.isTrusted === false) return false; // the extension's own sends
    if (faking) return true; // the rest of the same click, or a second Enter
    const read = draftReals();
    if (!read || !read.swaps.length) return false;
    // Claude mid-turn: claude.ai would not send this, so the draft is left as is.
    const C = window.CUMComposer;
    if (C && C.isGenerating && C.isGenerating()) return false;
    faking = true;
    hideTip();
    const control = ev.type === "keydown" ? null : sendControlOf(ev.target);
    fakeThenSend(control, true)
      .catch(() => false)
      .then(() => setTimeout(() => (faking = false), 400));
    return true;
  }

  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  function enabledSend(control) {
    let btn = control && control.isConnected ? control : null;
    try {
      const CW = window.CUMCoworkSend;
      const C = window.CUMComposer;
      btn = btn || (CW && CW.findSend && CW.findSend()) || (C && C.findSend && C.findSend()) || null;
    } catch (e) {
      btn = null;
    }
    if (!btn || btn.disabled || btn.getAttribute("aria-disabled") === "true") return null;
    return btn;
  }

  /**
   * Type the fakes over the marked names, read the draft back, and press send.
   * True when send was pressed. `enter` lets a draft with no control to press
   * go by the Enter it was sent with.
   */
  async function fakeThenSend(control, enter) {
    const ed = editorEl();
    const before = draftReals();
    if (autoSwap && before && before.swaps.length) {
      typeOver((t) => P.sendSwaps(active.compiledReals, keptText(t), kept));
      // A beat for the editor to take the typing into its own state, which is
      // what claude.ai sends from, before the draft is judged and pressed.
      await frame();
      await frame();
      await pause(120);
      const after = draftReals();
      if (after && after.swaps.length) {
        const names = Array.from(new Set(after.swaps.map((sp) => sp.real)));
        guardNotice(
          "Nothing was sent. The pseudonyms could not be typed over " +
            (names.length === 1 ? "“" + names[0] + "”" : names.length + " real names (" + names.join(", ") + ")") +
            " in your draft, so it still carries the real " +
            (names.length === 1 ? "name" : "names") +
            ". Send again to retry.",
          "Not sent — the pseudonyms did not go in"
        );
        draftSoon();
        return false;
      }
      draftSoon();
    }
    const btn = enabledSend(control);
    const C = window.CUMComposer;
    if (btn && C && C.robustClick) {
      C.robustClick(btn);
      return true;
    }
    if (enter && ed) {
      ed.focus();
      ed.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true })
      );
      return true;
    }
    guardNotice(
      (before && before.swaps.length ? "The pseudonyms are in your draft, but the" : "The") +
        " send control could not be found to send it. Press Enter or the send button to send it.",
      "Not sent yet"
    );
    return false;
  }

  // ---- the last door for a PDF: the send ---------------------------------------
  //
  // The decision is CUMPdfFlag.sendAsks (pure, tested, and documented there).
  // The upload guard further down holds a PDF at the pick — when the pick
  // reaches the page as an event. claude.ai's own "+ Add files" was seen to get
  // one past it (owner's report, October 2026), so the message is asked about
  // too, whatever door the PDF came in by: before a person's Enter or click
  // sends, the composer is read for the PDFs it is carrying, and one nobody
  // has said yes to holds the send behind the question.
  //
  // Not a pseudonym matter, so it does not wait for a key: it runs on every
  // page with a composer. It runs after the real-name gate, so a draft held for
  // a real name says that first.

  let pdfAsking = false;
  let pdfForgetTimer = null;
  // PDFs claude.ai's own upload responses reported, where the page can see them
  // (Chat). Names only, since the last message went, in this conversation.
  let pdfUploads = { conv: "", names: [] };

  try {
    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      const C = window.CUMComposer;
      const m = event.data;
      if (!C || !m || m.__channel !== C.CHANNEL || !m.payload || !m.payload.upload) return;
      const name = String(m.payload.upload.file_name || "").trim();
      const PF = window.CUMPdfFlag;
      if (!name || !PF || !(PF.isHeldName || PF.isPdfName)(name)) return;
      const conv = location.pathname;
      if (pdfUploads.conv !== conv) pdfUploads = { conv: conv, names: [] };
      if (pdfUploads.names.indexOf(name) === -1) pdfUploads.names.push(name);
    });
  } catch (e) {
    /* the composer's own words still say what it carries */
  }

  /**
   * The composer box: the smallest ancestor of the editor that also holds the
   * send control — on both surfaces that box holds the attachment cards too.
   * Never one that holds the conversation's turns: a PDF named in a reply is
   * not a PDF in this message.
   */
  function composerBox() {
    const ed = editorEl();
    if (!ed) return null;
    let send = null;
    try {
      const CW = window.CUMCoworkSend;
      const C = window.CUMComposer;
      send = (CW && CW.findSend && CW.findSend()) || (C && C.findSend && C.findSend()) || null;
    } catch (e) {
      send = null;
    }
    const tooWide = (el) => {
      try {
        return !!el.querySelector(MSG_SEL);
      } catch (e) {
        return true;
      }
    };
    let el = ed.parentElement;
    for (let i = 0; el && el !== document.body && i < 12; i++, el = el.parentElement) {
      if (tooWide(el)) break;
      if (send && el.contains(send)) return el;
    }
    const form = ed.closest && ed.closest("form");
    if (form && !tooWide(form)) return form;
    const up = ed.parentElement && ed.parentElement.parentElement;
    return up && !tooWide(up) ? up : null;
  }

  /**
   * The composer's own words outside the draft: each leaf's text, and each
   * label, title and alt. The draft is left out — a file NAMED in the message
   * is not a file attached to it — and so is anything of the extension's own.
   */
  function composerWords() {
    const box = composerBox();
    if (!box) return [];
    const ed = editorEl();
    const C = window.CUMComposer;
    const ours = (el) => {
      try {
        return !!(C && C.isOurs && C.isOurs(el));
      } catch (e) {
        return false;
      }
    };
    const out = [];
    const stack = [box];
    let seen = 0;
    while (stack.length && seen < 3000) {
      const el = stack.pop();
      seen++;
      if (!el || el === ed || ours(el)) continue;
      for (const a of ["aria-label", "title", "alt"]) {
        const v = el.getAttribute && el.getAttribute(a);
        if (v) out.push(v);
      }
      const kids = el.children || [];
      if (!kids.length) {
        const t = (el.textContent || "").trim();
        if (t && t.length <= 300) out.push(t);
      } else for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
    return out;
  }

  /** Whether the composer is showing an attachment at all, as far as it can tell. */
  function composerShowsAttachment(words) {
    const C = window.CUMComposer;
    try {
      if (C && C.countChips && C.countChips() > 0) return true;
    } catch (e) {
      /* the words below still answer */
    }
    const PF = window.CUMPdfFlag;
    const shown = PF ? PF.pdfsShown(words) : { names: [], unnamed: 0 };
    return shown.names.length > 0 || shown.unnamed > 0;
  }

  /** Forget what was said yes to, once the message carrying it has gone. */
  function pdfSent() {
    if (pdfForgetTimer) clearTimeout(pdfForgetTimer);
    pdfForgetTimer = setTimeout(() => {
      pdfForgetTimer = null;
      const PC = window.CUMPdfConfirm;
      if (PC && PC.forget) PC.forget();
      pdfUploads = { conv: location.pathname, names: [] };
    }, 3000);
  }

  /**
   * Judge a send for PDFs. Returns true when it must not go — and puts the
   * question, whose yes sends it.
   */
  function pdfGate(ev) {
    if (!ev || ev.isTrusted === false) return false; // the extension's own sends
    const PF = window.CUMPdfFlag;
    const PC = window.CUMPdfConfirm;
    if (!PF || !PF.sendAsks) return false;
    if (pdfAsking) return true; // the question is already up: this is the same send
    const words = composerWords();
    const said = PC && PC.confirmed ? PC.confirmed() : { names: [], sig: "" };
    const v = PF.sendAsks({
      shown: PF.pdfsShown(words),
      uploaded: pdfUploads.conv === location.pathname ? pdfUploads.names : [],
      attachments: composerShowsAttachment(words),
      confirmed: said.names,
      confirmedSig: said.sig,
      trusted: true,
    });
    if (!v.hold) {
      if (v.names.length || v.unnamed) pdfSent();
      return false;
    }
    if (!PC || !PC.ask) {
      // Nothing to ask with: the send stays held, and says why. A PDF is never
      // let through because the thing that asks about it is missing.
      guardNotice(
        "Not sent: this message carries a PDF or Word document (" + (v.names.join(", ") || "a file") +
          "), and the upload question isn't loaded on this page to ask about it. Reload the page, or " +
          "remove the file."
      );
      return true;
    }
    pdfAsking = true;
    PC.ask(document, PF.sendPrompt(v.names, v.unnamed, v.unnamedWord)).then((ok) => {
      // Released a beat later: the click that raised the question is still
      // delivering its mousedown and click, and they belong to this send.
      setTimeout(() => (pdfAsking = false), 400);
      if (!ok) return;
      if (PC.rememberSend) PC.rememberSend(v.sig, v.names);
      // The yes sends it — through the composer's own control, as a click the
      // gates know is not a person's. Where there is no control to press, it
      // says so, and the next Enter goes, because the yes is remembered. The
      // marked real names go as their fakes on this send too: our own click
      // passes every gate unjudged, so they are typed over first.
      setTimeout(() => {
        fakeThenSend(null, false).then((sent) => {
          // That send is the one the yes was for: forget it once it has gone,
          // so the next message's PDF — even one of the same name — is asked
          // about afresh. Our own click passes the gate unjudged, so it would
          // never reach the forgetting a person's own send does.
          if (sent) pdfSent();
        });
      }, 450);
    });
    return true;
  }

  // Enter is how a draft leaves on both surfaces. Shift+Enter is a newline and
  // is left alone, and so is an Enter mid-composition (an IME candidate being
  // accepted is not a send).
  window.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key !== "Enter" || ev.shiftKey || ev.isComposing) return;
      if (!inEditor(ev.target)) return;
      if (sendGate(ev) || pdfGate(ev) || fakeAtSend(ev)) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    },
    true
  );

  // The button, on every event a page could send from — a control that acts on
  // pointerdown must not slip through a gate that only watches clicks.
  for (const type of ["pointerdown", "mousedown", "click"]) {
    window.addEventListener(
      type,
      (ev) => {
        if (ev.button != null && ev.button !== 0) return;
        if (!sendControlOf(ev.target)) return;
        if (sendGate(ev) || pdfGate(ev) || fakeAtSend(ev)) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
        }
      },
      true
    );
  }

  // And the form, where a composer is wired as one: the keydown above is what
  // normally raises the submit, but a submit that arrives any other way is
  // still this draft leaving.
  window.addEventListener(
    "submit",
    (ev) => {
      const form = ev.target;
      const ed = editorEl();
      if (!ed || !form || !form.contains || !form.contains(ed)) return;
      if (sendGate(ev) || pdfGate(ev) || fakeAtSend(ev)) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    },
    true
  );

  // ---- a paste, read before claude.ai takes it ---------------------------------
  //
  // The decision is P.pasteHold (pure, tested, and documented there). The gap
  // it closes: claude.ai turns a long paste into an attachment rather than text
  // in the draft, and the banner and the gate above read only the draft — so a
  // long paste of a party's real name used to ride the message unseen. The
  // paste is read here, in the capture phase, before claude.ai's handlers
  // decide what shape it takes; one carrying a real value is held and asked
  // about, and whatever the operator chooses is handed back to claude.ai as a
  // paste, so claude.ai still decides the shape.
  //
  // Scope is the draft warning's own: the composer's editor, in a chat with a
  // key attached. Fail-open the same way — no key, no hits, nothing held.
  //
  // Cowork note (CLAUDE.md): paste capture on window and a dispatched paste are
  // generic mechanics; the hand-back is judged first by whether a handler took
  // the event (it prevents the default), which needs no Chat-only chip
  // selector. Treat Cowork as best-effort until seen working there.

  // A Paste as is that claude.ai didn't take back: the same text, pasted again
  // within this window, goes straight through — the operator already answered.
  const PASTE_ALLOW_MS = 120000;
  let pasteAllow = null; // { text, until }

  const pasteWait = (ms) => new Promise((r) => setTimeout(r, ms));

  function pasteLines(hits) {
    const out = [];
    for (const h of hits.slice(0, 4)) {
      const line = document.createElement("div");
      line.className = "cum-pseudo-paste-line";
      const real = document.createElement("b");
      real.textContent = "“" + h.real + "”";
      const fake = document.createElement("b");
      fake.textContent = "“" + h.fake + "”";
      line.append(real, " — the chat should say ", fake);
      out.push(line);
    }
    if (hits.length > 4) {
      const more = document.createElement("div");
      more.className = "cum-pseudo-paste-line";
      more.textContent = "…and " + (hits.length - 4) + " more.";
      out.push(more);
    }
    return out;
  }

  /**
   * Ask. Resolves "clean", "asis" or "cancel". The safe answers are the easy
   * ones: focus starts on Paste with the fakes where there is one (else on
   * Don't paste), and Escape and a click outside both mean don't paste.
   */
  function pasteDialog(hits, words, canClean) {
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "cum-pseudo-guard";
      const box = document.createElement("div");
      box.className = "cum-pseudo-guard-box";
      const h = document.createElement("div");
      h.className = "cum-pseudo-guard-head";
      h.textContent = words.head;
      box.appendChild(h);
      for (const line of pasteLines(hits)) box.appendChild(line);
      const p = document.createElement("p");
      p.textContent = words.body;
      box.appendChild(p);
      const row = document.createElement("div");
      row.className = "cum-pseudo-guard-row";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = words.cancel;
      const asIs = document.createElement("button");
      asIs.type = "button";
      asIs.className = "cum-pseudo-guard-send";
      asIs.textContent = words.asIs;
      let clean = null;
      if (canClean) {
        clean = document.createElement("button");
        clean.type = "button";
        clean.className = "cum-pseudo-guard-keep";
        clean.textContent = words.clean;
      } else {
        cancel.className = "cum-pseudo-guard-keep";
      }
      row.append(cancel, asIs);
      if (clean) row.appendChild(clean);
      box.appendChild(row);
      overlay.appendChild(box);
      let settled = false;
      const done = (choice) => {
        if (settled) return;
        settled = true;
        overlay.remove();
        resolve(choice);
      };
      cancel.addEventListener("click", () => done("cancel"));
      asIs.addEventListener("click", () => done("asis"));
      if (clean) clean.addEventListener("click", () => done("clean"));
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) done("cancel");
      });
      overlay.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        done("cancel");
      });
      document.documentElement.appendChild(overlay);
      (clean || cancel).focus();
    });
  }

  /** The hand-back that did not land, said out loud — with the way out on it. */
  function pasteMissNotice(text, cleaned) {
    const overlay = document.createElement("div");
    overlay.className = "cum-pseudo-guard";
    const box = document.createElement("div");
    box.className = "cum-pseudo-guard-box";
    const h = document.createElement("div");
    h.className = "cum-pseudo-guard-head";
    h.textContent = "That paste did not go in";
    const p = document.createElement("p");
    p.textContent = text;
    const row = document.createElement("div");
    row.className = "cum-pseudo-guard-row";
    const ok = document.createElement("button");
    ok.type = "button";
    ok.textContent = "OK";
    row.appendChild(ok);
    if (cleaned) {
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "cum-pseudo-guard-keep";
      copy.textContent = "Copy the cleaned text";
      copy.addEventListener("click", () => {
        const said = (t) => (copy.textContent = t);
        try {
          navigator.clipboard.writeText(cleaned).then(
            () => said("Copied — paste it now"),
            () => said("Couldn't copy — use the key button's cleaner")
          );
        } catch (e) {
          said("Couldn't copy — use the key button's cleaner");
        }
      });
      row.appendChild(copy);
    } else {
      ok.className = "cum-pseudo-guard-keep";
    }
    box.append(h, p, row);
    overlay.appendChild(box);
    const done = () => overlay.remove();
    ok.addEventListener("click", done);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) done();
    });
    document.documentElement.appendChild(overlay);
    ok.focus();
  }

  /**
   * Give the paste back to claude.ai, where it was made, and say whether it
   * landed. The editor gets its focus and selection back first — the dialog
   * took both — and a moment to take them, so the paste replaces what the
   * operator had selected rather than landing wherever the caret drifted.
   *
   * Landed means a handler TOOK it (prevented the default: claude.ai's editor
   * does that for every paste it handles, attachment or text), or the draft or
   * the attachment row visibly changed.
   */
  async function handBackPaste(dt, target, range) {
    const ed = editorEl();
    if (!ed) return false;
    const el = target && target.isConnected && ed.contains(target) ? target : ed;
    try {
      ed.focus();
      const sel = window.getSelection();
      if (range && sel && ed.contains(range.startContainer)) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch (e) {
      /* the paste goes wherever the editor puts it */
    }
    await pasteWait(60);
    const C = window.CUMComposer;
    const textOf = () => {
      const e = editorEl();
      return e ? e.innerText || e.textContent || "" : "";
    };
    const chips = () => {
      try {
        return C && C.countChips ? C.countChips() : 0;
      } catch (e) {
        return 0;
      }
    };
    const beforeText = textOf();
    const beforeChips = chips();
    let taken = false;
    try {
      taken = !el.dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt })
      );
    } catch (e) {
      taken = false;
    }
    if (taken) return true;
    for (let i = 0; i < 6; i++) {
      await pasteWait(250);
      if (textOf() !== beforeText || chips() > beforeChips) return true;
    }
    return false;
  }

  /**
   * Paste as is landed: the operator has just said, with the names in front of
   * them, that these go as written — the same decision as the banner's ✕. So a
   * draft carrying only those names is not warned about and held all over
   * again. A draft with any other real name in it still is.
   */
  function releasePasted(hits) {
    const names = new Set(hits.map((h) => P.fold(h.real)));
    setTimeout(() => {
      const read = draftReals();
      if (!read || !read.hits.length) return;
      if (!read.hits.every((h) => names.has(P.fold(h.real)))) return;
      warnDismissed = P.draftWarnSig(read.hits);
      if (sendHeld && sendHeld.sig === warnDismissed) sendHeld = null;
      checkComposer();
    }, 300);
  }

  /**
   * Put a held paste into the draft as typed text, through the door the
   * typeahead and Accept use (insertText), which claude.ai's editor takes as
   * ordinary typing — never as a paste it could turn into an attachment.
   * Plain text: the formatted copy is not carried. True when the draft took
   * it.
   */
  async function typePaste(text, range) {
    const ed = editorEl();
    if (!ed) return false;
    try {
      ed.focus();
      const sel = window.getSelection();
      if (range && sel && ed.contains(range.startContainer)) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch (e) {
      /* it goes wherever the caret is */
    }
    const before = editorText(ed).text;
    let ok = false;
    try {
      ok = document.execCommand("insertText", false, text);
    } catch (e) {
      ok = false;
    }
    await pasteWait(30);
    const now = editorEl();
    const landed = !!now && editorText(now).text !== before;
    if (landed) {
      draftSoon();
      setTimeout(checkComposer, 0);
    }
    return landed || (ok && !text);
  }

  async function askPaste(snap, hits, text, carried, target, range) {
    const master = !!(snap.key && snap.key.master);
    const cleaned = master ? null : P.cleanPaste(snap.forward, snap.compiledReals, text);
    const canClean = !!(cleaned && cleaned.ok);
    const words = P.pasteNote(hits, { canClean: canClean, master: master, left: cleaned ? cleaned.left : [] });
    const choice = await pasteDialog(hits, words, canClean);
    if (choice !== "clean" && choice !== "asis") return;
    const dt = new DataTransfer();
    if (choice === "clean") dt.setData("text/plain", cleaned.text);
    else for (const [type, value] of carried) dt.setData(type, value);
    const landed = await handBackPaste(dt, target, range);
    if (landed) {
      if (choice === "asis") releasePasted(hits);
      return;
    }
    if (choice === "asis") pasteAllow = { text: text, until: Date.now() + PASTE_ALLOW_MS };
    const note = P.pasteMissNote(choice);
    try {
      console.warn("[claude-usage-meter] paste check: " + note);
    } catch (e) {
      /* ignore */
    }
    pasteMissNotice(note, choice === "clean" ? cleaned.text : "");
  }

  // ---- a run's chats: the workflow's paste rule ------------------------------
  //
  // A chat a workflow run opened is the workflow's, so its composer follows the
  // editor's rule (src/paste-guard.js): nothing is pasted until the run has a
  // key, and a paste carrying the key's real values is HELD and listed, each
  // with "Not a real name — remove from key" for a value flagged in error.
  // The way through is "Paste — faked at the send": the real names go into the
  // draft as typed text, marked, and their fakes are typed over them at the
  // send — the composer never shows the fake for a name you typed. A value
  // that is not this case's (an unrelated appellate case sharing the name)
  // can be let through with "Keep as pasted": this paste only, the key left
  // alone, its occurrences in the pasted stretch kept as typed — the
  // right-click's "Send this one as typed" spots (P.pastedSpots) — so they are
  // neither faked at the send nor held by the gate. Decision:
  // P.runChatPasteHold (tested). Runs before the composer's own check below.
  let runPasteAllow = null; // { text, until } — the one paste let through

  function runChatPaste(ev) {
    if (!P.runChatPasteHold || !window.CUMPasteNotice) return false;
    if (!inEditor(ev.target)) return false;
    const conv = P.conversationFromUrl ? P.conversationFromUrl(location.href) : convKey();
    const keyConv = conv ? P.conversationKeyFromUrl(location.href) : null;
    if (!keyConv || !inRunChatSync(keyConv)) return false;
    const dt = ev.clipboardData;
    if (!dt) return false;
    let text = "";
    try {
      text = dt.getData("text/plain") || "";
    } catch (e) {
      text = "";
    }
    const files = !!(dt.files && dt.files.length);
    const allowed = !!(runPasteAllow && runPasteAllow.text === text && Date.now() < runPasteAllow.until);
    if (allowed) runPasteAllow = null;
    const compiled = active && active.compiledReals;
    const v = P.runChatPasteHold({
      runChat: true,
      hasKey: !!active,
      text: text,
      files: files,
      report: !!text && P.isLawReport(text),
      allowed: allowed,
      hits: compiled && compiled.rx && text && !files ? P.findReals(compiled, text) : [],
    });
    if (!v.hold) return allowed;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    let range = null;
    try {
      const sel = window.getSelection();
      range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    } catch (e) {
      range = null;
    }
    hideTip();
    showRunPasteHold(v, text, range, ev.target);
    return true;
  }

  // Into the draft as typed text — the names marked and faked at the send,
  // save the ones let through as pasted (`allow`), kept as typed.
  function runPasteLand(text, range, target, allow) {
    const ed0 = editorEl();
    const before = ed0 ? editorText(ed0).text : "";
    typePaste(text, range).then((ok) => {
      if (ok) {
        if (allow && allow.length && active && active.compiledReals) {
          const ed = editorEl();
          const after = ed ? editorText(ed).text : "";
          const add = P.pastedSpots(before, after, active.compiledReals, allow);
          if (add.length) {
            const list = liveSpots(after).filter((sp) => !add.some((a) => a.start === sp.start && a.end === sp.end));
            spots = { text: after, list: list.concat(add) };
            afterDraftChange();
          }
        }
        return;
      }
      // The editor would not take it: let the very same paste through once,
      // to the composer's own check, rather than lose it.
      runPasteAllow = { text: text, until: Date.now() + PASTE_ALLOW_MS };
      window.CUMPasteNotice.note("The editor did not take the paste. Paste again to put it in.", null);
    });
  }

  function showRunPasteHold(v, text, range, target, lead, allow) {
    const N = window.CUMPasteNotice;
    const let_ = allow || [];
    const words = P.runChatPasteNote(v);
    if (lead) words.body = lead + words.body;
    if (v.why === "nokey") return N.refuse(words, null, null);
    const id = removableKeyId();
    const rows = v.names.map((h) => ({
      real: h.real,
      fake: h.fake,
      onRemove: id ? () => runPasteRemove(id, h.real, v, text, range, target, let_) : null,
      onAllow: () => runPasteAllowName(h.real, text, range, target, let_),
    }));
    N.refuse(words, () => runPasteLand(text, range, target, let_), rows, "Paste — faked at the send");
  }

  // The flagged values the paste still carries once `allow` is let through.
  function runPasteLeft(compiled, text, allow) {
    const let_ = new Set((allow || []).map((r) => P.fold(r)));
    return P.findReals(compiled, text).filter((h) => !let_.has(P.fold(h.real)));
  }

  // "Keep as pasted": this paste only, the key untouched.
  function runPasteAllowName(real, text, range, target, allow) {
    const N = window.CUMPasteNotice;
    const let_ = allow.concat([real]);
    const said = "“" + real + "” goes in as pasted — not faked at the send, and still in the key. ";
    const left = active && active.compiledReals ? runPasteLeft(active.compiledReals, text, let_) : [];
    if (left.length) return showRunPasteHold({ hold: true, why: "reals", names: left }, text, range, target, said, let_);
    runPasteLand(text, range, target, let_);
    N.note(said + "Pasted.", null);
  }

  async function runPasteRemove(id, real, v, text, range, target, allow) {
    const N = window.CUMPasteNotice;
    const label = keyName(keys[id]);
    const ok = await changeKey(id, (k) => P.unfakeKey(k, real));
    kept.delete(P.fold(real));
    if (!ok) {
      N.note("“" + real + "” could not be removed from " + label + " — nothing was changed.", null);
      return;
    }
    const undo = async () => {
      const back = await changeKey(id, (k) => P.refakeKey(k, real));
      N.note(
        back
          ? "“" + real + "” is back in " + label + ". What was pasted stays — check it."
          : "“" + real + "” could not be put back — the Key panel can do it.",
        null
      );
    };
    // What is left of the hold, read off the removed key rather than waiting
    // for the page to re-read the library.
    const res = await storageGet([KEYS_KEY]);
    const now = (res[KEYS_KEY] || {})[id];
    const left = now ? runPasteLeft(P.compileReals(now), text, allow) : [];
    const said = "“" + real + "” is out of " + label + ": no longer faked, warned about or translated. ";
    if (left.length) return showRunPasteHold({ hold: true, why: "reals", names: left }, text, range, target, said, allow);
    runPasteLand(text, range, target, allow);
    N.note(said + "Pasted.", undo);
  }

  window.addEventListener(
    "paste",
    (ev) => {
      if (!ev.isTrusted) return; // the extension's own pastes, this check's hand-back included
      if (runChatPaste(ev) && ev.defaultPrevented) return;
      if (!active || !active.compiledReals || !active.compiledReals.rx) return;
      if (!inEditor(ev.target)) return;
      const dt = ev.clipboardData;
      if (!dt) return;
      const text = dt.getData("text/plain") || "";
      const files = !!(dt.files && dt.files.length);
      const allowed = !!(pasteAllow && pasteAllow.text === text && Date.now() < pasteAllow.until);
      if (allowed) pasteAllow = null;
      const draft = draftReals();
      const v = P.pasteHold({
        hits: text && !files ? P.findReals(active.compiledReals, text) : [],
        report: P.isLawReport(text) || !!(draft && draft.report),
        trusted: true,
        files: files,
        allowed: allowed,
        autoSwap: autoSwap,
      });
      if (!v.hold) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      let range = null;
      try {
        const sel = window.getSelection();
        range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      } catch (e) {
        range = null;
      }
      hideTip();
      // With the draft showing real names, no question: the paste goes into
      // the draft as typed text, its names marked and faked at the send. Only
      // if the editor would not take it is the question put after all, so a
      // paste is never silently lost.
      if (!v.ask) {
        typePaste(text, range).then((ok) => {
          if (!ok) askPaste(active, v.hits, text, [["text/plain", text]], ev.target, range);
        });
        return;
      }
      // Everything the paste carried, read NOW: clipboardData is unreadable
      // once this handler returns, and Paste as is has to hand back exactly
      // what was pasted — the formatted copy as well as the plain one.
      const carried = [];
      for (const type of Array.from(dt.types || [])) {
        if (type === "Files") continue;
        try {
          carried.push([type, dt.getData(type)]);
        } catch (e) {
          /* a type the browser won't hand over is not pasted back */
        }
      }
      if (!carried.some(([type]) => type === "text/plain")) carried.push(["text/plain", text]);
      askPaste(active, v.hits, text, carried, ev.target, range);
    },
    true
  );

  // ---- a copy that carries the real names ------------------------------------
  //
  // Every copy on the page, not just the extension's own button. The rule the
  // README states — what LEAVES the page reads claude.ai's own state, which
  // still holds the fakes — has one exception, and the exception has grown:
  // Copy ruling copies the RENDERED message now, so it takes the real names;
  // and ⌘C, right-click Copy and claude.ai's own selection copies always did.
  // Usually that is exactly right, since a tentative ruling is pasted into a
  // minute order and a minute order says the parties' real names. It is
  // catastrophic in one direction only — back into a chat — and on the
  // clipboard the two are indistinguishable. So the copy says what it carried.
  //
  // Read off the SELECTION rather than the clipboard: at capture time a copy
  // event's clipboardData is empty (the browser fills it afterwards), and a
  // handler that writes its own — src/copy-ruling.js does, off an off-screen
  // holder holding the rendered blocks — has not run yet. The selection is
  // what both of them are about to copy, so it is what both are judged on.
  //
  // Warn, never rewrite. The clipboard is the user's, exactly as the composer
  // is: this names what went onto it and gets out of the way.

  let copyBox = null;
  let realsById = new Map(); // key id -> compiled reals, built on demand

  const COPY_SCAN_MAX = 200000; // a whole conversation's worth, and no further

  /**
   * The keys whose REAL values could be on this page: the one translating the
   * messages, and the one translating the titles. Not the whole library — a
   * name belonging to a case this tab is not showing is not on the clipboard
   * because of anything we did, and warning about it would be crying wolf
   * about every chat that happens to mention a common surname.
   */
  function realMatchers() {
    const out = [];
    const add = (id, key) => {
      if (!id || !key || out.some((e) => e.id === id)) return;
      if (!realsById.has(id)) realsById.set(id, P.compileReals(key));
      const compiled = realsById.get(id);
      if (compiled && compiled.rx) out.push({ id: id, key: key, compiled: compiled });
    };
    if (active) add(active.id, active.key);
    if (titleKeyId) add(titleKeyId, masterOr(titleKeyId));
    return out;
  }

  function closeCopyBox() {
    if (copyBox) copyBox.remove();
    copyBox = null;
  }

  // What the last copy carried, for the run and scheduled-send forms, which
  // refuse a paste of those names (P.lastCopyRecord, src/paste-guard.js). A
  // copy that carried none clears it.
  function rememberCopy(hits) {
    if (!P.LAST_COPY_KEY) return;
    try {
      chrome.storage.local.set({ [P.LAST_COPY_KEY]: P.lastCopyRecord(hits, Date.now()) }, () => {
        void chrome.runtime.lastError;
      });
    } catch (e) {
      /* the banner still says it; only the forms' refusal is missing */
    }
  }

  function onCopy() {
    // A peek is the user asking to see exactly what claude.ai renders. Nothing
    // is swapped, so nothing swapped can be on the clipboard.
    if (paused) {
      rememberCopy([]);
      return closeCopyBox();
    }
    let text = "";
    try {
      text = String(window.getSelection() || "");
    } catch (e) {
      return;
    }
    if (!text) return closeCopyBox();
    if (text.length > COPY_SCAN_MAX) text = text.slice(0, COPY_SCAN_MAX);
    let hits = [];
    let owner = null;
    for (const m of realMatchers()) {
      const found = P.findReals(m.compiled, text);
      if (!found.length) continue;
      owner = owner || m.key;
      hits = hits.concat(found);
    }
    const warn = P.copyWarning(hits, {
      // The master key is many cases at once, so it cannot name the one this
      // value belongs to — and "for master key · 3 recent cases" would be a
      // worse sentence than no name at all.
      caseName: owner && !owner.master && P.keyTitle ? P.keyTitle(owner) : "",
    });
    rememberCopy(warn ? hits : []);
    if (!warn) return closeCopyBox();
    showCopyWarning(warn);
  }

  function showCopyWarning(warn) {
    closeCopyBox();
    copyBox = document.createElement("div");
    copyBox.className = "cum-pseudo-copy";
    const x = document.createElement("button");
    x.className = "cum-pseudo-copy-x";
    x.type = "button";
    x.textContent = "✕";
    x.title = "Dismiss";
    x.addEventListener("click", closeCopyBox);
    copyBox.appendChild(x);
    const head = document.createElement("div");
    head.className = "cum-pseudo-warn-head";
    head.textContent = warn.head;
    copyBox.appendChild(head);
    for (const n of warn.names) {
      const line = document.createElement("div");
      line.className = "cum-pseudo-warn-line";
      const real = document.createElement("b");
      real.textContent = "“" + n.real + "”";
      line.append(real, n.fake ? " — the chat says “" + n.fake + "”." : ".");
      copyBox.appendChild(line);
    }
    if (warn.more) {
      const more = document.createElement("div");
      more.className = "cum-pseudo-warn-line";
      more.textContent = "…and " + warn.more + " more.";
      copyBox.appendChild(more);
    }
    const body = document.createElement("div");
    body.className = "cum-pseudo-copy-body";
    body.textContent = warn.body;
    copyBox.appendChild(body);
    document.documentElement.appendChild(copyBox);
  }

  // Capture, so it is seen before a handler that calls preventDefault and
  // writes its own clipboard data — which is what Copy ruling does.
  try {
    document.addEventListener("copy", onCopy, true);
  } catch (e) {
    /* the translation still works; only the warning is missing */
  }

  // ---- the as-you-type prompt: finish a real name, space or → for the fake --
  //
  // The moment the caret sits at the end of a just-typed REAL value, a small
  // prompt appears at the caret offering the pseudonym. The SPACE BAR swaps
  // it as an autocorrect — the name goes, the fake and the space land — and
  // ArrowRight swaps it too, both in place (via the selection + insertText,
  // which ProseMirror handles as ordinary typing). Escape dismisses for that
  // spot, and any other typing moves the caret past the word and the prompt
  // goes on its own.
  //
  // One name the space bar leaves alone: a real that OPENS a longer real in
  // the key ("Helen" beside "Helen Rasho"). A space there may be the middle
  // of the longer name, so it only types on; the arrow still swaps the short
  // one, and the whole phrase is offered — and space-swapped — the moment
  // it is finished. The decision is P.swapsOnSpace, in the tested module.
  //
  // The space path recomputes from the caret rather than trusting the tip,
  // which shows 80ms behind the keystrokes: a fast typist's space lands
  // before the prompt for the word has drawn, and the swap still has to
  // happen. The banner below stays as the net for everything the caret is
  // NOT on — pasted text, a dismissed prompt — but never doubles the value
  // currently being offered.
  //
  // With the draft showing real names (autoSwap), nothing is typed here: the
  // name stays as typed and marked, and goes as its fake at the send. The
  // prompt only says so, and its Escape keeps the name as typed (`kept`).

  let tipEl = null;
  let tipHit = null; // { real, fake, matched, at } while showing
  let tipDismissed = null; // "at|real" the user Escaped, until the text moves
  let tipTimer = null;

  function editorEl() {
    const C = window.CUMComposer;
    return (
      (C && C.findEditor && C.findEditor()) ||
      document.querySelector('div[contenteditable="true"]')
    );
  }

  // The caret's position as an offset into the editor's own text, plus that
  // text up to the caret — null when the selection isn't a caret in the
  // editor.
  function caretContext(ed) {
    const sel = window.getSelection();
    if (!ed || !sel || !sel.rangeCount || !sel.isCollapsed) return null;
    const r = sel.getRangeAt(0);
    if (!ed.contains(r.startContainer)) return null;
    const pre = document.createRange();
    pre.selectNodeContents(ed);
    pre.setEnd(r.startContainer, r.startOffset);
    return { textBefore: pre.toString(), range: r };
  }

  function hideTip() {
    tipHit = null;
    if (tipEl) tipEl.hidden = true;
  }

  function updateTip() {
    tipTimer = null;
    if (!active || !active.ahead || !active.ahead.length) return hideTip();
    const ed = editorEl();
    const ctx = ed && caretContext(ed);
    const hit = ctx && P.endingReal(active.ahead, ctx.textBefore);
    if (!hit) return hideTip();
    const sig = ctx.textBefore.length + "|" + P.fold(hit.real);
    if (tipDismissed === sig) return hideTip();
    if (caretOnKept(ed)) return hideTip();
    if (autoSwap) {
      // Only a name the send will fake: a kept one, or a party inside a
      // citation, is the banner's.
      const read = draftReals();
      if (!read || !read.swaps.some((sp) => P.fold(sp.real) === P.fold(hit.real))) return hideTip();
    }
    tipHit = { real: hit.real, fake: hit.fake, matched: hit.matched, sig: sig };
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.className = "cum-pseudo-tip";
      document.documentElement.appendChild(tipEl);
    }
    tipEl.textContent = "";
    const swap = document.createElement("b");
    swap.textContent = hit.matched + " → " + P.mirrorCase(hit.matched, hit.fake);
    const how = document.createElement("span");
    how.className = "cum-pseudo-tip-how";
    if (autoSwap) swap.textContent = hit.matched + " — sent as " + P.mirrorCase(hit.matched, hit.fake);
    how.textContent = autoSwap
      ? "  · Esc to keep it as typed"
      : P.swapsOnSpace(hit)
      ? "  space or → swaps · Esc to keep"
      : "  press → to swap · space types on · Esc to keep";
    tipEl.append(swap, how);
    tipEl.hidden = false;
    // At the caret, just above the line; a collapsed caret still has a rect.
    let rect = ctx.range.getBoundingClientRect();
    if (!rect || (!rect.top && !rect.left)) rect = ed.getBoundingClientRect();
    tipEl.style.left = Math.min(rect.left, window.innerWidth - 340) + "px";
    tipEl.style.top = Math.max(6, rect.top - 34) + "px";
  }

  function tipSoon() {
    if (tipTimer) return;
    tipTimer = setTimeout(updateTip, 80);
  }

  // The real name under the caret right now, fresh from the editor — or
  // null. Not the tip's memory of it: the caret may have moved since.
  function hitAtCaret() {
    if (!active || !active.ahead || !active.ahead.length) return null;
    const ed = editorEl();
    const ctx = ed && caretContext(ed);
    const hit = ctx && P.endingReal(active.ahead, ctx.textBefore);
    if (!hit) return null;
    return { ed: ed, hit: hit, sig: ctx.textBefore.length + "|" + P.fold(hit.real) };
  }

  // Replace the just-typed real (and whatever `tail` should follow it — the
  // space, on the autocorrect path) with the fake, in place.
  // NOT the display sweep's swapIn above. This one drives the EDITOR: it types
  // the fake over the real name the caret just finished. The two were both
  // called swapIn, at the top level of one IIFE, and a function declaration
  // does not scope — the later one simply replaced the earlier for every call
  // site in the file. So every sweep called this with (element, compiled),
  // read hit.matched.length off a compiled matcher, threw, and the whole
  // display translation stopped: no messages, no titles, no tab title, on
  // every page, while the key button went on lighting for the attachment and
  // saying nothing was matched. Names inside one scope are one namespace;
  // test/load.test.js now fails on a repeat rather than leaving it to be found
  // by a chat that would not read back.
  function typeOverCaret(ed, hit, tail) {
    const sel = window.getSelection();
    for (let i = 0; i < hit.matched.length; i++) sel.modify("extend", "backward", "character");
    ed.focus();
    // The same door composer.js types through — ProseMirror treats it as
    // ordinary input, so undo (Ctrl+Z) brings the real name back if wanted.
    document.execCommand("insertText", false, P.mirrorCase(hit.matched, hit.fake) + (tail || ""));
    hideTip();
    draftSoon();
  }

  // The arrow swaps only what the prompt is showing: hijacking a navigation
  // key with nothing on screen to say why would be a caret that jumps.
  function swapAtCaret() {
    if (autoSwap) return false; // the send fakes it
    const at = hitAtCaret();
    if (!at || !tipHit || P.fold(at.hit.real) !== P.fold(tipHit.real)) return false;
    if (caretOnKept(at.ed)) return false;
    typeOverCaret(at.ed, at.hit, "");
    return true;
  }

  // The space bar swaps a whole name whether or not its prompt has drawn
  // yet, and never one Escape dismissed at that spot, never a partial.
  function spaceAtCaret() {
    if (autoSwap) return false; // the send fakes it
    const at = hitAtCaret();
    if (!at || at.sig === tipDismissed || !P.swapsOnSpace(at.hit)) return false;
    if (caretOnKept(at.ed)) return false;
    typeOverCaret(at.ed, at.hit, " ");
    return true;
  }

  window.addEventListener(
    "keydown",
    (ev) => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
      if (ev.key === " " || ev.key === "Spacebar") {
        if (spaceAtCaret()) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
        }
        return;
      }
      if (!tipHit || !tipEl || tipEl.hidden) return;
      if (ev.key === "ArrowRight") {
        if (swapAtCaret()) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
        }
      } else if (ev.key === "Escape") {
        tipDismissed = tipHit.sig;
        // Kept as typed, at the user's word: with the draft showing real names,
        // every occurrence of it stays unmarked and the banner asks about it.
        if (autoSwap) {
          kept.add(P.fold(tipHit.real));
          draftSoon();
          setTimeout(checkComposer, 0);
        }
        hideTip();
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    },
    true
  );

  document.addEventListener("selectionchange", () => {
    if (active) tipSoon();
  });
  // Typing repaints the composer's marks; a selection change alone moves none.
  document.addEventListener(
    "input",
    (ev) => {
      if (!active || !inEditor(ev.target)) return;
      // Carried on EVERY edit, not on the repaint's timer: two edits read as
      // one would look like one edit spanning everything between them, and a
      // kept occurrence standing in that stretch would be dropped.
      if (spots.list.length) {
        const ed = editorEl();
        if (ed) liveSpots(editorText(ed).text);
      }
      draftSoon();
    },
    true
  );

  // ---- the composer's marks: the real names the send fakes ------------------
  //
  // The text reader's way, on claude.ai (the owner's request, October 2026).
  // The reader shows a real name you type as itself, marked, with the fake
  // underneath. The composer does the same: the real names you type stay as
  // typed and wear the messages' mark, in their colour, and hovering one says
  // the pseudonym it goes as. The fakes go in only at the send (fakeAtSend,
  // above). A name kept with Esc, one inside a citation and a Lexis or Westlaw
  // report are not marked (P.sendSwaps), and the banner and the gate are the
  // net for them. Its own switch in the key panel (PM.AUTOSWAP_KEY), on by the
  // owner's request; off, nothing is marked and the names wait for space, →
  // or Accept, as before.

  function draftSoon() {
    if (draftTimer) return;
    draftTimer = setTimeout(paintDraft, 120);
  }

  function paintDraft() {
    draftTimer = null;
    if (!canMark) return;
    try {
      const ed = active && mark && mark.on ? editorEl() : null;
      if (!ed) {
        draftMarks = [];
        CSS.highlights.delete("cum-pseudo-draft");
        CSS.highlights.delete("cum-pseudo-draft-kept");
        return;
      }
      if (!markStyle || !markStyle.isConnected) paintMarks();
      const read = editorText(ed);
      const hl = new Highlight();
      const keptHl = new Highlight();
      const marks = [];
      const report = P.isLawReport(ed.innerText || read.text);
      const swaps = autoSwap && !report ? P.sendSwaps(active.compiledReals, keptText(read.text), kept) : [];
      const place = (span, into, keptHere) => {
        const from = pointAt(read.nodes, span.start);
        const to = pointAt(read.nodes, span.end);
        if (!from || !to) return;
        const range = document.createRange();
        range.setStart(from.node, from.offset);
        range.setEnd(to.node, to.offset);
        into.add(range);
        marks.push({ range: range, span: span, kept: keptHere });
      };
      for (const span of swaps) place(span, hl, false);
      // A kept occurrence stays visible: underlined, not filled.
      if (!report) for (const sp of liveSpots(read.text)) place(sp, keptHl, true);
      draftMarks = marks;
      CSS.highlights.set("cum-pseudo-draft", hl);
      CSS.highlights.set("cum-pseudo-draft-kept", keptHl);
    } catch (e) {
      /* a composer that cannot take a highlight shows its names unmarked */
    }
  }

  // The composer mark under the pointer, shaped for showHover, or null.
  function draftUnder(x, y) {
    for (const m of draftMarks) {
      if (!m.range.startContainer.isConnected) continue;
      for (const b of m.range.getClientRects()) {
        if (x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1)
          return { node: m.range.startContainer, span: m.span, range: m.range, box: b, draft: true, kept: m.kept };
      }
    }
    return null;
  }

  // ---- right-click on a real name in the draft: unfake it --------------------
  //
  // The text reader's keep, in the composer (the owner's request, November
  // 2026). PDF-Linker sometimes fakes a phrase that is nobody's name — "Case
  // Management Conference" bound to a pseudonym — and from then on every draft
  // that says it is faked at the send. A right-click on any real name the key
  // knows, in the composer, opens a small menu of the extension's own:
  //
  //   Send this one as typed   that occurrence only goes as written: not faked
  //                            at the send, not warned about, not held (spots,
  //                            above). The others are treated as before.
  //   Remove from the key      every row binding that real value comes out of
  //                            the attached key in the library (P.unfakeKey):
  //                            no fake at the send, no warning, no typeahead,
  //                            no reversal of its fake in the messages, in
  //                            every tab. Undone from the Key panel, or from
  //                            the notice it raises. The spreadsheet itself is
  //                            not touched, and a re-load of it keeps the
  //                            removal (P.keepKeyFacts).
  //
  // The same right-click on a translated name in the MESSAGES (owner, November
  // 2026) offers the removal alone — there is no send to keep one occurrence
  // out of. Once it is out of the key, the messages show what Claude wrote
  // (the fake) again, and the real value can be typed and sent as itself.
  //
  // Shift+right-click is the browser's own menu, and a right-click anywhere
  // that is not on a real name never sees this one.

  let menuEl = null;
  let unfakeNote = null;
  let unfakeNoteTimer = null;

  function closeMenu() {
    if (menuEl) menuEl.remove();
    menuEl = null;
  }

  // The library entry a name can be removed from: the attached key, never the
  // master key, which is distilled from many cases.
  function removableKeyId() {
    return active && active.key && !active.key.master && keys[active.id] ? active.id : null;
  }

  // The case's name, without the row count the pickers add.
  function keyName(key) {
    return P.keyTitle ? P.keyTitle(key) : (key && key.name) || "this key";
  }

  // The real name under the pointer in the composer — { span, kept, text } —
  // or null. Checked against the name's own boxes, since caretRangeFromPoint
  // snaps to the nearest character wherever the pointer is.
  function draftNameUnder(ed, x, y) {
    if (!active || !active.compiledReals.rx || !document.caretRangeFromPoint) return null;
    const cr = document.caretRangeFromPoint(x, y);
    if (!cr || cr.startContainer.nodeType !== 3 || !ed.contains(cr.startContainer)) return null;
    const read = editorText(ed);
    if (P.isLawReport(ed.innerText || read.text)) return null;
    const at = offsetOf(read.nodes, cr.startContainer, cr.startOffset);
    if (at === -1) return null;
    const span = P.spanAtOffset(P.draftSpans(active.compiledReals, read.text), at);
    if (!span) return null;
    const from = pointAt(read.nodes, span.start);
    const to = pointAt(read.nodes, span.end);
    if (!from || !to) return null;
    const r = document.createRange();
    r.setStart(from.node, from.offset);
    r.setEnd(to.node, to.offset);
    const inside = Array.from(r.getClientRects()).some(
      (b) => x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1
    );
    if (!inside) return null;
    return { span: span, kept: P.isSpotKept(liveSpots(read.text), span), text: read.text };
  }

  // The translated name under the pointer in a message — { real, shown, fake }
  // — or null. Only a message body's swaps count: those are the attached key's
  // work, where a title may have been translated by another chat's key.
  function messageNameUnder(x, y) {
    if (!active || !PM || translationOff() || !markNodes.size) return null;
    const hit = swapUnder(x, y);
    if (!hit) return null;
    const host = hit.node.parentElement;
    if (!host || !host.closest(MSG_SEL)) return null;
    const shown = hit.node.nodeValue.slice(hit.span[0], hit.span[1]);
    const fake = hit.span[2];
    const real = P.realForFake ? P.realForFake(active.compiled, fake) : "";
    return { real: real || shown, shown: shown, fake: fake };
  }

  // The occurrence is still where the menu found it — the draft may have
  // moved under an open menu.
  function stillThere(ed, hit) {
    const t = editorText(ed).text;
    return t.slice(hit.span.start, hit.span.end) === hit.span.matched ? t : null;
  }

  function keepSpot(hit) {
    const ed = editorEl();
    const t = ed && stillThere(ed, hit);
    if (!t) return;
    const list = liveSpots(t).filter((sp) => !(sp.start === hit.span.start && sp.end === hit.span.end));
    list.push({ start: hit.span.start, end: hit.span.end, matched: hit.span.matched });
    spots = { text: t, list: list };
    afterDraftChange();
  }

  function unkeepSpot(hit) {
    const ed = editorEl();
    const t = ed && editorText(ed).text;
    if (t == null) return;
    spots = {
      text: t,
      list: liveSpots(t).filter((sp) => !(sp.start === hit.span.start && sp.end === hit.span.end)),
    };
    // A name kept with Esc is let go too: "fake this one" means faked.
    kept.delete(P.fold(hit.span.real));
    afterDraftChange();
  }

  function afterDraftChange() {
    hideTip();
    clearHover();
    draftSoon();
    setTimeout(checkComposer, 0);
  }

  function writeKeys(lib) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set({ [KEYS_KEY]: lib }, () => {
          resolve(!chrome.runtime.lastError);
        });
      } catch (e) {
        resolve(false);
      }
    });
  }

  // Read the library fresh, change one entry, write it back: another tab or
  // the panel may have written since this tab last read it.
  async function changeKey(id, how) {
    const res = await storageGet([KEYS_KEY]);
    const lib = res[KEYS_KEY] || {};
    if (!lib[id]) return false;
    const next = how(lib[id]);
    if (!next || next === lib[id]) return false;
    lib[id] = next;
    return writeKeys(lib);
  }

  async function removeFromKey(real) {
    const id = removableKeyId();
    if (!id) return;
    const label = keyName(keys[id]);
    const ok = await changeKey(id, (k) => P.unfakeKey(k, real));
    kept.delete(P.fold(real));
    showUnfakeNote(
      ok
        ? "“" + real + "” is out of " + label + ": it is no longer faked, warned about or translated in this case. The spreadsheet still has the row; the Key panel can put it back."
        : "“" + real + "” could not be removed from " + label + " — nothing was changed.",
      ok ? { id: id, real: real } : null
    );
  }

  function showUnfakeNote(text, undo) {
    if (unfakeNote) unfakeNote.remove();
    clearTimeout(unfakeNoteTimer);
    const box = document.createElement("div");
    box.className = "cum-pseudo-unfake-note";
    box.setAttribute("role", "status");
    const p = document.createElement("span");
    p.textContent = text;
    box.appendChild(p);
    if (undo) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cum-pseudo-unfake-undo";
      b.textContent = "Undo";
      b.addEventListener("click", async () => {
        if (undo.run) return showUnfakeNote(await undo.run(), null);
        const ok = await changeKey(undo.id, (k) => P.refakeKey(k, undo.real));
        showUnfakeNote(
          ok ? "“" + undo.real + "” is back in the key, and faked again." : "Could not put “" + undo.real + "” back — open the Key panel.",
          null
        );
      });
      box.appendChild(b);
    }
    const x = document.createElement("button");
    x.type = "button";
    x.className = "cum-pseudo-unfake-x";
    x.textContent = "✕";
    x.title = "Close";
    x.addEventListener("click", () => box.remove());
    box.appendChild(x);
    document.documentElement.appendChild(box);
    unfakeNote = box;
    unfakeNoteTimer = setTimeout(() => box.remove(), 12000);
  }

  function menuItem(label, sub, onClick, disabled) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cum-pseudo-menu-item";
    b.setAttribute("role", "menuitem");
    const l = document.createElement("span");
    l.className = "cum-pseudo-menu-label";
    l.textContent = label;
    b.appendChild(l);
    if (sub) {
      const d = document.createElement("span");
      d.className = "cum-pseudo-menu-sub";
      d.textContent = sub;
      b.appendChild(d);
    }
    b.disabled = !!disabled;
    // The click must not take the caret out of the composer first.
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const back = document.activeElement === b;
      closeMenu();
      if (back) {
        const ed = editorEl();
        if (ed) ed.focus({ preventScroll: true });
      }
      onClick();
    });
    return b;
  }

  // The menu on screen at the pointer, kept inside the window.
  function placeMenu(m, x, y) {
    const foot = document.createElement("div");
    foot.className = "cum-pseudo-menu-foot";
    foot.textContent = "Shift + right-click for the browser's menu";
    m.appendChild(foot);
    document.documentElement.appendChild(m);
    menuEl = m;
    const w = m.offsetWidth || 300;
    const h = m.offsetHeight || 140;
    m.style.left = Math.max(4, Math.min(window.innerWidth - w - 4, x)) + "px";
    m.style.top = Math.max(4, Math.min(window.innerHeight - h - 4, y)) + "px";
    hideTip();
    clearHover();
  }

  function showMessageMenu(hit, x, y) {
    closeMenu();
    const m = document.createElement("div");
    m.className = "cum-pseudo-menu";
    m.setAttribute("role", "menu");
    const head = document.createElement("div");
    head.className = "cum-pseudo-menu-head";
    head.textContent = "“" + hit.shown + "” — Claude wrote “" + hit.fake + "”";
    m.appendChild(head);
    const id = removableKeyId();
    m.appendChild(
      menuItem(
        "Remove “" + hit.real + "” from the key",
        id
          ? "The chat shows “" + hit.fake + "” here again, and “" + hit.real + "” is no longer faked anywhere in " +
              keyName(keys[id]) + ". Undo from the Key panel."
          : "Only an attached case key can lose a name; the master key cannot.",
        () => removeFromKey(hit.real),
        !id
      )
    );
    placeMenu(m, x, y);
  }

  // ---- a word in a message marked as a pseudonym ----------------------------
  //
  // Claude writes a party by a piece of its fake the key has no row for
  // ("Whopper", of "Whopper Corp", Burger King's fake), and the chat shows the
  // fake. Select it in the message and right-click (the owner, December 2026:
  // "I should be able to highlight a word and indicate that it is a
  // pseudonym. ... If it is part of an existing psuedonym, it should fill in
  // automatically"). The menu offers the real name read off the fake it is a
  // piece of (P.fakePartGuess: "Burger") in one click, any other real name
  // typed in, and Copy, since the right-click on a selection is taken over.
  // Added with P.addPseudonym to the attached case key; Undo on the notice,
  // or the Key panel's list. Only a short selection on one line, inside a
  // message, with a case key attached; Shift+right-click is the browser's.

  const MARK_MAX_WORDS = 6;

  function selectionToMark(x, y) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const text = String(sel.toString() || "").trim();
    if (!text || /[\r\n]/.test(text) || text.split(/\s+/).length > MARK_MAX_WORDS) return null;
    const range = sel.getRangeAt(0);
    const c = range.commonAncestorContainer;
    const host = c && (c.nodeType === 1 ? c : c.parentElement);
    if (!host || !host.closest(MSG_SEL)) return null;
    const on = Array.from(range.getClientRects()).some(
      (b) => x >= b.left - 2 && x <= b.right + 2 && y >= b.top - 2 && y <= b.bottom + 2
    );
    return on ? { text: text } : null;
  }

  function copySelection(text) {
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {
      ok = false;
    }
    if (!ok && navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
  }

  async function markPseudonym(fake, real) {
    const id = removableKeyId();
    if (!id) return;
    const label = keyName(keys[id]);
    const ok = await changeKey(id, (k) => P.addPseudonym(k, real, fake));
    try {
      window.getSelection().removeAllRanges();
    } catch (e) {
      /* nothing selected */
    }
    showUnfakeNote(
      ok
        ? "“" + fake + "” is now the pseudonym of “" + real + "” in " + label + ": the chat shows “" + real +
            "”, and “" + real + "” is faked as “" + fake + "” when you send it."
        : "“" + fake + "” could not be added to " + label + " — nothing was changed.",
      ok
        ? {
            run: async () =>
              (await changeKey(id, (k) => P.unaddPseudonym(k, fake)))
                ? "“" + fake + "” is out of the key again."
                : "Could not take “" + fake + "” out — open the Key panel.",
          }
        : null
    );
  }

  function showMarkMenu(marked, x, y) {
    closeMenu();
    const m = document.createElement("div");
    m.className = "cum-pseudo-menu";
    m.setAttribute("role", "menu");
    const head = document.createElement("div");
    head.className = "cum-pseudo-menu-head";
    head.textContent = "“" + marked.text + "” — selected";
    m.appendChild(head);
    const id = removableKeyId();
    const key = id ? keys[id] : null;
    const can = P.markablePseudonym ? P.markablePseudonym(key, marked.text) : { ok: false, why: "master" };
    if (!id || !can.ok) {
      const why =
        !id || can.why === "master"
          ? "Only an attached case key can take a pseudonym; the master key cannot."
          : can.why === "known"
          ? "The key already has “" + can.fake + "”."
          : can.why === "real"
          ? "“" + can.fake + "” is one of the key's real names."
          : "Select the name alone.";
      m.appendChild(menuItem("Mark as a pseudonym", why, () => {}, true));
    } else {
      const fake = can.fake;
      const guesses = (P.fakePartGuess ? P.fakePartGuess(key, fake) : []).slice(0, 3);
      for (const g of guesses)
        m.appendChild(
          menuItem(
            "Mark “" + fake + "” as the pseudonym of “" + g.real + "”",
            "Part of “" + g.from.fake + "”, the pseudonym of “" + g.from.real + "”.",
            () => markPseudonym(fake, g.real)
          )
        );
      m.appendChild(
        menuItem(
          guesses.length ? "…of another name" : "Mark “" + fake + "” as a pseudonym…",
          guesses.length ? "Type the real name it stands for." : "No pseudonym in the key contains it: type the real name it stands for.",
          () => showMarkInput(fake, "", x, y)
        )
      );
    }
    m.appendChild(menuItem("Copy", "", () => copySelection(marked.text)));
    placeMenu(m, x, y);
  }

  function showMarkInput(fake, prefill, x, y) {
    closeMenu();
    const m = document.createElement("div");
    m.className = "cum-pseudo-menu cum-pseudo-mark";
    m.setAttribute("role", "dialog");
    const head = document.createElement("div");
    head.className = "cum-pseudo-menu-head";
    head.textContent = "“" + fake + "” is the pseudonym of:";
    m.appendChild(head);
    const input = document.createElement("input");
    input.type = "text";
    input.className = "cum-pseudo-mark-input";
    input.placeholder = "The real name";
    input.value = prefill || "";
    m.appendChild(input);
    const row = document.createElement("div");
    row.className = "cum-pseudo-mark-row";
    const add = document.createElement("button");
    add.type = "button";
    add.className = "cum-pseudo-mark-add";
    add.textContent = "Add to the key";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "cum-pseudo-mark-cancel";
    cancel.textContent = "Cancel";
    row.appendChild(add);
    row.appendChild(cancel);
    m.appendChild(row);
    const go = () => {
      const real = input.value.trim();
      if (!real) return input.focus();
      closeMenu();
      markPseudonym(fake, real);
    };
    add.addEventListener("click", go);
    cancel.addEventListener("click", closeMenu);
    // The page's own shortcuts are not to see what is typed here.
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        go();
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeMenu();
      }
    });
    for (const t of ["keypress", "keyup", "input", "paste"]) input.addEventListener(t, (e) => e.stopPropagation());
    placeMenu(m, x, y);
    input.focus({ preventScroll: true });
    input.select();
  }

  function showMenu(hit, x, y) {
    closeMenu();
    const real = hit.span.real;
    const typed = hit.span.matched;
    const fake = hit.span.replacement;
    const m = document.createElement("div");
    m.className = "cum-pseudo-menu";
    m.setAttribute("role", "menu");
    const head = document.createElement("div");
    head.className = "cum-pseudo-menu-head";
    head.textContent =
      "“" + typed + "” — " + (hit.kept ? "kept as typed here" : (autoSwap ? "sent as " : "pseudonym: ") + fake);
    m.appendChild(head);
    if (hit.kept) {
      m.appendChild(
        menuItem(
          autoSwap ? "Fake this one again" : "Ask about this one again",
          autoSwap ? "It goes to Claude as " + fake + "." : "The banner and the send gate ask about it again.",
          () => unkeepSpot(hit)
        )
      );
    } else {
      m.appendChild(
        menuItem(
          "Send this one as typed",
          "Only here: this “" + typed + "” goes as written. " +
            (autoSwap ? "The others still go as " + fake + "." : "The others are still asked about."),
          () => keepSpot(hit)
        )
      );
    }
    const id = removableKeyId();
    m.appendChild(
      menuItem(
        "Remove “" + real + "” from the key",
        id
          ? "Stops faking it anywhere in " + keyName(keys[id]) + ". Undo from the Key panel."
          : "Only an attached case key can lose a name; the master key cannot.",
        () => removeFromKey(real),
        !id
      )
    );
    // Focus stays in the composer, where the caret is; ↓ and ↑ reach the items.
    placeMenu(m, x, y);
  }

  window.addEventListener(
    "contextmenu",
    (ev) => {
      closeMenu();
      if (ev.shiftKey || !active) return;
      const ed = editorEl();
      if (!ed || !inEditor(ev.target)) {
        let said = null;
        try {
          said = messageNameUnder(ev.clientX, ev.clientY);
        } catch (e) {
          said = null;
        }
        if (!said) {
          let marked = null;
          try {
            marked = selectionToMark(ev.clientX, ev.clientY);
          } catch (e) {
            marked = null;
          }
          if (!marked) return;
          ev.preventDefault();
          ev.stopImmediatePropagation();
          showMarkMenu(marked, ev.clientX, ev.clientY);
          return;
        }
        ev.preventDefault();
        ev.stopImmediatePropagation();
        showMessageMenu(said, ev.clientX, ev.clientY);
        return;
      }
      let hit = null;
      try {
        hit = draftNameUnder(ed, ev.clientX, ev.clientY);
      } catch (e) {
        hit = null; // the browser's menu, as if nothing were here
      }
      if (!hit) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      showMenu(hit, ev.clientX, ev.clientY);
    },
    true
  );
  window.addEventListener(
    "mousedown",
    (ev) => {
      if (menuEl && !menuEl.contains(ev.target)) closeMenu();
    },
    true
  );
  window.addEventListener(
    "keydown",
    (ev) => {
      if (!menuEl) return;
      if (ev.key === "Escape") {
        const back = menuEl.contains(document.activeElement);
        closeMenu();
        if (back) {
          const ed = editorEl();
          if (ed) ed.focus({ preventScroll: true });
        }
        ev.preventDefault();
        ev.stopImmediatePropagation();
      } else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        const items = Array.from(menuEl.querySelectorAll(".cum-pseudo-menu-item:not([disabled])"));
        if (!items.length) return;
        const i = items.indexOf(document.activeElement);
        const n = ev.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
        items[n].focus({ preventScroll: true });
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    },
    true
  );
  window.addEventListener("scroll", closeMenu, { passive: true, capture: true });
  window.addEventListener("blur", closeMenu);

  // ---- the key-upload guard ---------------------------------------------------
  //
  // Always on. Interception is capture-phase on window, so it runs before any
  // page handler; a batch with a suspect file is swallowed whole, vetted
  // asynchronously (name first, then the sheet fingerprint for any .xlsx), and
  // everything the user let through is handed BACK to claude.ai — through the
  // composer's own attach ladder (the file input, then a drop, each confirmed),
  // never through one bare re-dispatched event. That is the lesson of the
  // override that did nothing: claude.ai has been seen ignoring a programmatic
  // pick on its input, and a release that went in that door alone, unconfirmed,
  // was an "Upload anyway" the operator pressed and a file that never went up,
  // with nothing on screen to say so. Now a release that cannot be confirmed
  // says so loudly (P.releaseNote), and a release that is confirmed says
  // nothing — the chips are the word. A batch with a PDF in it says nothing
  // either way (P.releaseNoticeShown): the confirmation missed PDFs that did
  // land, and one that did not shows by its missing chip.
  //
  // `inFlight` holds the files being handed over, by fingerprint rather than by
  // object identity (a File that has been through a DataTransfer may not be
  // the same wrapper), so the events the ladder dispatches sail past these
  // same listeners while a genuinely new pick during that window is still
  // vetted. A boolean could not do that: the ladder is asynchronous, and a
  // flag left up across it would have waved a second pick through.
  //
  // PDFs ride the same machinery with a narrower trigger (CUMPdfFlag.asksAtPage):
  // a TRUSTED event only, and never one landing on the extension's own drop
  // zone, which asks for itself. Every hand-off the extension makes — a
  // scheduled send, a workflow step, the Folder button, this guard's own
  // release — is a synthetic event whose files were asked about at the door
  // they came in by; asking again would wedge a send nobody is watching.

  const inFlight = new Map();

  function fingerprint(f) {
    return [f && f.name, f && f.size, f && f.lastModified].join("\u0000");
  }

  // Only ever a SYNTHETIC event: the ladder dispatches its own, and a person's
  // pick is trusted. Without that, re-picking a file whose earlier release
  // was still being watched — up to the release deadline, minutes — matched
  // its fingerprint and went straight through unasked.
  function passing(files, ev) {
    if (ev && ev.isTrusted) return false;
    if (!files.length || !inFlight.size) return false;
    for (const f of files) if (!inFlight.has(fingerprint(f))) return false;
    return true;
  }

  function holdInFlight(files) {
    for (const f of files) {
      const k = fingerprint(f);
      inFlight.set(k, (inFlight.get(k) || 0) + 1);
    }
    return () => {
      for (const f of files) {
        const k = fingerprint(f);
        const n = (inFlight.get(k) || 0) - 1;
        if (n > 0) inFlight.set(k, n);
        else inFlight.delete(k);
      }
    };
  }

  function suspectName(name) {
    return P.isKeyFileName(name) || /\.xlsx$/i.test(String(name || ""));
  }

  async function isKeyFile(file) {
    if (P.isKeyFileName(file.name)) return true;
    if (!/\.xlsx$/i.test(file.name || "")) return false;
    try {
      const wb = await X.parseXlsx(await file.arrayBuffer());
      return P.sheetsLookLikeKey(wb.sheets);
    } catch (e) {
      return false; // unreadable spreadsheets are not silently blocked
    }
  }

  function guardDialog(keyNames, otherCount) {
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "cum-pseudo-guard";
      const box = document.createElement("div");
      box.className = "cum-pseudo-guard-box";
      const h = document.createElement("div");
      h.className = "cum-pseudo-guard-head";
      h.textContent = "That looks like your pseudonym key";
      const p = document.createElement("p");
      p.textContent =
        keyNames.join(", ") +
        " is the real↔fake map. Uploading it into a chat hands Claude every real " +
        "name the pseudonymization exists to withhold." +
        (otherCount ? " The other " + otherCount + " file(s) will still go through." : "");
      const row = document.createElement("div");
      row.className = "cum-pseudo-guard-row";
      const keep = document.createElement("button");
      keep.className = "cum-pseudo-guard-keep";
      keep.textContent = "Keep it out";
      const send = document.createElement("button");
      send.className = "cum-pseudo-guard-send";
      send.textContent = "Upload anyway";
      row.append(keep, send);
      box.append(h, p, row);
      overlay.appendChild(box);
      const done = (ok) => {
        overlay.remove();
        resolve(ok);
      };
      keep.addEventListener("click", () => done(false));
      send.addEventListener("click", () => done(true));
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) done(false);
      });
      document.documentElement.appendChild(overlay);
      keep.focus();
    });
  }

  /** One-button notice in the guard's own dress, for a release that did not land. */
  function guardNotice(text, head) {
    const overlay = document.createElement("div");
    overlay.className = "cum-pseudo-guard";
    const box = document.createElement("div");
    box.className = "cum-pseudo-guard-box";
    const h = document.createElement("div");
    h.className = "cum-pseudo-guard-head";
    h.textContent = head || "That upload did not go through";
    const p = document.createElement("p");
    p.textContent = text;
    const row = document.createElement("div");
    row.className = "cum-pseudo-guard-row";
    const ok = document.createElement("button");
    ok.className = "cum-pseudo-guard-keep";
    ok.textContent = "OK";
    row.appendChild(ok);
    box.append(h, p, row);
    overlay.appendChild(box);
    const done = () => overlay.remove();
    ok.addEventListener("click", done);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) done();
    });
    document.documentElement.appendChild(overlay);
    ok.focus();
  }

  /**
   * Vet a batch: the key first, since it is the whole map, then — when this
   * event is one that asks (askPdf) — the PDFs among whatever is still going.
   * Each question holds back only its own files.
   */
  async function vet(files, askPdf) {
    const keyFiles = [];
    const clean = [];
    for (const f of files) {
      if (await isKeyFile(f)) keyFiles.push(f);
      else clean.push(f);
    }
    let out = files;
    let released = [];
    if (keyFiles.length) {
      const ok = await guardDialog(keyFiles.map((f) => f.name), clean.length);
      if (ok) released = keyFiles.map((f) => f.name);
      else out = clean;
    }
    if (askPdf && out.length) {
      const r = await vetPdfs(out);
      out = r.files;
      released = released.concat(r.released);
    }
    return { files: out, released: released };
  }

  /**
   * Ask about the PDFs in a batch. With the question itself not loaded the
   * PDFs are held and that is said: a PDF is never let through because the
   * thing that asks about it is missing.
   */
  async function vetPdfs(files) {
    const PF = window.CUMPdfFlag;
    const PC = window.CUMPdfConfirm;
    const s = PF.split(files);
    if (!s.pdfs.length) return { files: files, released: [] };
    const names = s.pdfs.map((f) => f.name);
    if (!PC || !PC.ask) {
      guardNotice(
        PF.heldNote(names) +
          " The upload question isn't loaded on this page, so it could not be asked. Reload the page " +
          "and pick it again."
      );
      return { files: s.rest, released: [] };
    }
    const ok = await PC.ask(document, PF.prompt(names, s.rest.length));
    // Said yes to here, so the send doesn't ask about the same PDF again.
    if (ok && PC.remember) PC.remember(names);
    return ok ? { files: files, released: names } : { files: s.rest, released: [] };
  }

  /**
   * Does this event have to ask about its PDFs? A person's own pick, drop or
   * paste, off the extension's own furniture (CUMPdfFlag.asksAtPage).
   */
  function pdfAsks(ev, files, ours) {
    const PF = window.CUMPdfFlag;
    return !!(PF && PF.asksAtPage && PF.asksAtPage({ trusted: !!(ev && ev.isTrusted), ours: ours, files: files }));
  }

  /**
   * The extension's own drop zones — the scheduled-send form's, the run
   * editor's — take a drop for themselves and ask about a PDF when it is
   * added. Only the zones: a PDF dropped on the pill or a tray button is still
   * a PDF reaching claude.ai's own drop handling, and is asked about here.
   */
  function onOurDropZone(el) {
    try {
      return !!(el && el.closest && el.closest(".cumjf-drop, .cumwf-drop"));
    } catch (e) {
      return false;
    }
  }

  function fileList(files) {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    return dt;
  }

  /**
   * Which surface a release goes out on, the way the Folder button decides it:
   * the address where it is a Cowork one, the page's own toggle otherwise, and
   * Cowork where neither says — its confirmation covers both.
   */
  function surfaceHere() {
    const C = window.CUMComposer;
    const F = window.CUMFolderUp;
    let toggle = "";
    try {
      toggle = C && C.currentSurface ? C.currentSurface() : "";
    } catch (e) {
      toggle = "";
    }
    if (F && F.pickSurface) return F.pickSurface(location.href, toggle);
    return /^\/cowork(\/|$)/.test(location.pathname) ? "cowork" : "chat";
  }

  /**
   * Is this file input the composer's? The one the composer module would pick,
   * or any input inside the composer's own form. Where that cannot be worked
   * out the answer is yes — the composer's ladder, which is what every release
   * went through before an input of a project's own was told apart from it.
   */
  function composersInput(input) {
    const C = window.CUMComposer;
    try {
      if (input === C.findFileInput()) return true;
      const ed = C.findEditor && C.findEditor();
      const scope = ed && (ed.closest("form") || ed.closest('[class*="composer" i]'));
      if (!scope) return true;
      return scope.contains(input);
    } catch (e) {
      return true;
    }
  }

  /**
   * Hand a vetted release back to claude.ai and confirm it landed.
   *
   * Cowork goes through its own driver (CUMCoworkSend.attachFiles): its
   * uploads run in a worker no hook sees, and the driver knows the evidence
   * that exists there. Chat goes through the composer's file input with a
   * SHORT watch, then — only if nothing at all took — a drop on `target` (the
   * element the files were dropped on, else the composer), each measured by
   * the composer's own waitUploads. A landing that was partial stops rather
   * than drops (P.releaseNext): a second door on top of a half-taken first
   * would attach the taken files twice.
   *
   * A pick made on a file input that is NOT the composer's — a project's own
   * "upload from device", say — goes back to that same input and nowhere
   * else: the composer's ladder would attach a project's file to a chat, and
   * a drop on the composer as the fallback would do the same.
   *
   * Returns the note to show, "" for a confirmed landing.
   */
  async function handOff(files, target, origin) {
    const C = window.CUMComposer;
    const CW = window.CUMCoworkSend;
    const n = files.length;
    const surface = surfaceHere();
    if (origin && origin.isConnected && !composersInput(origin)) {
      const there = "the file input it was picked on";
      let how = ""; // the note already says where — it IS the one door tried
      let res = { ok: false, uploads: 0, chips: 0 };
      try {
        const baseChips = C.countChips();
        C.setFiles(origin, files);
        res = await C.waitUploads(n, P.releaseDeadline(n), { baseChips: baseChips, idleMs: P.RELEASE_INPUT_WATCH_MS });
      } catch (e) {
        how = "handing it back, which threw";
      }
      const caveat =
        surface === "cowork"
          ? "This is a Cowork page, whose uploads run where the extension can't see them, so not seeing it land proves nothing either way."
          : "";
      return { ok: !!res.ok, how: how, res: res, caveat: caveat, where: there };
    }
    if (surface === "cowork" && CW && CW.attachFiles) {
      const r = await CW.attachFiles(files, P.releaseDeadline(n));
      return { ok: !!r.ok, how: r.how || "", res: { ok: !!r.ok, why: r.why || "" }, caveat: "" };
    }
    const caveat =
      surface === "cowork"
        ? "This is a Cowork page and its own upload driver isn't loaded, so this is Chat's evidence — the files may be attached all the same; look at the composer."
        : "";
    const deadline = P.releaseDeadline(n);
    const input = C.findFileInput();
    let how = "";
    let res = { ok: false, uploads: 0, chips: 0 };
    if (input) {
      const baseChips = C.countChips();
      try {
        C.setFiles(input, files);
        how = "the file input";
        res = await C.waitUploads(n, deadline, { baseChips: baseChips, idleMs: P.RELEASE_INPUT_WATCH_MS });
      } catch (e) {
        how = "the file input (threw)";
      }
    }
    const next = input ? P.releaseNext(res) : "drop";
    if (next === "drop") {
      const el =
        (target && target.isConnected && target) ||
        (C.findEditor && C.findEditor()) ||
        document.body;
      const baseChips = C.countChips();
      C.dropFiles(el, files);
      how = how ? how + ", then a drop" : "a drop";
      res = await C.waitUploads(n, deadline, { baseChips: baseChips });
    }
    return { ok: !!res.ok, how: how, res: res, caveat: caveat };
  }

  /**
   * The old way in, kept for a page where the composer module is not loaded:
   * one re-dispatched event, unconfirmed. `fire` does the dispatch.
   */
  function bareRelease(files, fire) {
    const free = holdInFlight(files);
    try {
      fire();
    } finally {
      free();
    }
  }

  /**
   * Vet a batch and let through what the operator allows. `fire` is the bare
   * re-dispatch for a page without the composer; `target` is where a drop
   * landed, if it was a drop; `opts.origin` is the file input a pick was made
   * on, and `opts.askPdf` says this event asks about its PDFs.
   */
  function guard(files, target, fire, opts) {
    const o = opts || {};
    vet(files, !!o.askPdf).then(async (v) => {
      const release = v.files;
      if (!release.length) return;
      const C = window.CUMComposer;
      if (!C || !C.setFiles || !C.waitUploads || !C.dropFiles || !C.findFileInput) {
        bareRelease(release, () => fire(release));
        return;
      }
      const free = holdInFlight(release);
      let out;
      try {
        out = await handOff(release, target, o.origin);
      } catch (e) {
        out = { ok: false, how: "", res: { ok: false, why: "threw: " + String((e && e.message) || e) }, caveat: "" };
      } finally {
        free();
      }
      if (out.ok) return;
      const names = v.released.length ? v.released : release.map((f) => f.name);
      const text = P.releaseNote(names, out.how, out.res, release.length, out.caveat, out.where);
      try {
        console.warn("[claude-usage-meter] upload guard: " + text);
      } catch (e) {
        /* ignore */
      }
      if (P.releaseNoticeShown(release.map((f) => f.name))) guardNotice(text);
    });
  }

  window.addEventListener(
    "change",
    (ev) => {
      const input = ev.target;
      if (!input || input.type !== "file" || !input.files || !input.files.length) return;
      // Our OWN pickers are not uploads. The folder button's picker reads a case
      // folder locally — the key it finds there is parsed into the library and
      // never handed to claude.ai — and a dialog asking whether to upload it
      // would be asking about something that isn't happening. The guard still
      // covers what that button then attaches: those files go through
      // claude.ai's own input, which is not ours.
      const C = window.CUMComposer;
      if (C && C.isOurs && C.isOurs(input)) return;
      const files = Array.from(input.files);
      if (passing(files, ev)) return; // the ladder's own hand-off, already vetted
      // claude.ai's own upload button opens this input, so a PDF picked through
      // it is asked about here — before claude.ai's handlers ever see the pick.
      const askPdf = pdfAsks(ev, files, false);
      if (!askPdf && !files.some((f) => suspectName(f.name))) return;
      ev.stopImmediatePropagation();
      ev.preventDefault();
      input.value = "";
      guard(
        files,
        null,
        (release) => {
          input.files = fileList(release).files;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        },
        { askPdf: askPdf, origin: input }
      );
    },
    true
  );

  window.addEventListener(
    "drop",
    (ev) => {
      const dt = ev.dataTransfer;
      const files = dt && dt.files ? Array.from(dt.files) : [];
      if (!files.length || passing(files, ev)) return;
      const askPdf = pdfAsks(ev, files, onOurDropZone(ev.target));
      if (!askPdf && !files.some((f) => suspectName(f.name))) return;
      ev.stopImmediatePropagation();
      ev.preventDefault();
      const target = ev.target;
      guard(
        files,
        target,
        (release) => {
          const el = (target && target.isConnected && target) || document.body;
          el.dispatchEvent(
            new DragEvent("drop", {
              bubbles: true,
              cancelable: true,
              composed: true,
              dataTransfer: fileList(release),
            })
          );
        },
        { askPdf: askPdf }
      );
    },
    true
  );

  window.addEventListener(
    "paste",
    (ev) => {
      const dt = ev.clipboardData;
      const files = dt && dt.files ? Array.from(dt.files) : [];
      if (!files.length || passing(files, ev)) return;
      const askPdf = pdfAsks(ev, files, false);
      if (!askPdf && !files.some((f) => suspectName(f.name))) return;
      ev.stopImmediatePropagation();
      ev.preventDefault();
      const target = ev.target;
      guard(
        files,
        target,
        (release) => {
          const el = (target && target.isConnected && target) || document.body;
          el.dispatchEvent(
            new ClipboardEvent("paste", {
              bubbles: true,
              cancelable: true,
              clipboardData: fileList(release),
            })
          );
        },
        { askPdf: askPdf }
      );
    },
    true
  );

  // ---- start ------------------------------------------------------------------

  loadState().then(() => {
    mo.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    setInterval(() => {
      resolveActive(false); // SPA navigation
      checkComposer();
      if (active) draftSoon();
      // Only while held, and rate-limited inside refreshRuns: a run write of
      // any kind wakes the listener above, so the one thing left to poll for is
      // a hold whose run stopped saying anything at all.
      if (hold) refreshHold(false);
    }, 900);
  });
})();
