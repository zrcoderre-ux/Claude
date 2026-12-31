/**
 * Cowork — the decisions behind driving claude.ai's Cowork surface.
 *
 * Cowork is not a page. Toggling into it leaves /new as /new, and a sent
 * message lands on /cowork/cse_<id>, where the id is not a uuid. So there is
 * nothing in an address to tell a scheduled send which mode it woke up in.
 *
 * That makes reading the mode off the page the only honest answer, and the page
 * happens to say it plainly — the approval control's own aria-label IS the mode
 * in force ("Manually approve" / "Automatically approve" / "Skip all
 * approvals"). This module holds the mapping between that label, the storage
 * key a job carries, and the menu row that changes it, so a change to any of
 * claude.ai's wording is one edit here rather than an investigation.
 *
 * The mode is NOT kept between sessions (the owner's finding, September 2026 —
 * a new session comes up on whatever claude.ai chooses, not on what was last
 * set), which is why a send sets it: from the job's own field, else from the
 * popup's default. The setting was removed once on the belief that it was
 * sticky, and came back when that turned out to be wrong.
 *
 * Pure: no DOM, no chrome. The finding and clicking live in composer.js.
 */
(function (root) {
  "use strict";

  // The permission modes, in the order the menu lists them. claude.ai's menu
  // is headed "Permission mode" and has two rows (owner's report, October
  // 2026), each name running straight into its description in the row's text:
  //
  //   Manual  "Claude asks before using new tools or opening new sites"
  //   Auto    "Claude runs on its own and pauses to ask if anything looks unsafe"
  //
  // `key` is what a job stores; `label` is the mode's name as the menu and the
  // trigger show it now; `was` is the name it wore before ("Manually approve"),
  // still read, so a page or a stored label in the old words means the same
  // mode rather than nothing.
  const MODES = [
    { key: "manual", label: "Manual", was: "Manually approve" },
    { key: "auto", label: "Auto", was: "Automatically approve" },
  ];

  // Skip all approvals is gone from the menu. A job, chat, step or popup default
  // that stored it asked for Claude to work unattended, and Auto is the nearest
  // mode left — so a STORED Skip reads as Auto (modeFromStored). Never as "leave
  // it": that would drop the send back onto whatever claude.ai chose, which is
  // the Manual the setting was there to get away from. The page is never read
  // this way: a control still saying Skip is a control this module no longer
  // recognises, and says so.
  const RETIRED = { skip: "auto", "skip all approvals": "auto" };

  // Cowork's own default, and the one the extension leaves alone. A job that
  // stores "" means "whatever the page is already on" — the same contract
  // job.model has, and for the same reason: acting on the user's behalf is
  // opt-in, so an unset field must never move a control.
  const INHERIT = "";

  // The two halves of the Chat/Cowork control, which claude.ai calls "Surface"
  // — a [role="radiogroup"][aria-label="Surface"] of two [role="radio"] spans.
  // The name is worth keeping: it is the one word in the markup that isn't
  // either of the choices, so it survives a rename of either.
  const SURFACES = [
    { key: "chat", label: "Chat" },
    { key: "cowork", label: "Cowork" },
  ];

  const str = (v) => (v == null ? "" : String(v));
  const norm = (v) => str(v).replace(/\s+/g, " ").trim();
  const lower = (v) => norm(v).toLowerCase();

  function modeByKey(key) {
    const k = lower(key);
    for (const m of MODES) if (m.key === k) return m;
    return null;
  }

  /**
   * The mode a label names. Accepts the trigger's aria-label or words, a stored
   * key, the mode's name ("Auto"), or its old name — which, being long and
   * specific, is read by prefix, the way a row ran it into its description
   * ("Manually approveClaude pauses…"). Returns a mode key, or "" for anything
   * it doesn't recognise.
   *
   * The CURRENT names are short words and are matched whole: this reads every
   * visible control's label while hunting for the trigger, and a prefix "auto"
   * would make an "Autosave" button the permission control. Menu rows, which
   * do run "AutoClaude runs on its own…" together, are rowIsMode's to read.
   */
  function modeFromLabel(label) {
    const t = lower(label);
    if (!t) return INHERIT;
    const byKey = modeByKey(t);
    if (byKey) return byKey.key;
    for (const m of MODES) if (t === m.label.toLowerCase()) return m.key;
    for (const m of MODES) if (t.indexOf(m.was.toLowerCase()) === 0) return m.key;
    return INHERIT;
  }

  /**
   * The mode a SETTING names — a job's, a chat's, a step's, the popup's
   * default. modeFromLabel, plus the retired Skip read as Auto (see RETIRED).
   */
  function modeFromStored(value) {
    const t = lower(value);
    if (Object.prototype.hasOwnProperty.call(RETIRED, t)) return RETIRED[t];
    return modeFromLabel(value);
  }

  /** Whether a stored value is the retired Skip, read as Auto (see RETIRED). */
  function modeRetired(value) {
    return Object.prototype.hasOwnProperty.call(RETIRED, lower(value));
  }

  /** Every name a mode has worn, current first — for finding its trigger by label. */
  function modeNames(key) {
    const m = modeByKey(key);
    return m ? [m.label, m.was] : [];
  }

  /**
   * The mode a control NAMES, read off everything a control can say about
   * itself — its aria-label, its title, its visible words.
   *
   * `modeFromLabel` is strict on purpose: a prefix match over one string, so a
   * menu row's description can't outvote its name. That strictness is what
   * lost a live send. The page carried a "Skip all approvals" control the
   * operator could see, the finder looked only for an exact aria-label on a
   * <button>, found nothing, and the run stood down saying there was no
   * approval control on the page. The folder-upload anchor had already learned
   * the same lesson from the same control (see modeControl there).
   *
   * So: the strict reading of each string first, and only then the tolerant
   * one — the mode's full name sitting ANYWHERE in a short label, which is
   * what "Approval mode: Skip all approvals" or "Skip all approvals, change"
   * amounts to. A string naming two modes names neither: it is a description,
   * not a control, and guessing between them is exactly the guess the send is
   * forbidden to make.
   *
   * Takes { ariaLabel, title, text } (or a bare string, read as the label).
   */
  function modeFromCaption(ev) {
    const e = ev && typeof ev === "object" ? ev : { ariaLabel: ev };
    const said = [e.ariaLabel, e.title, e.text];
    for (const v of said) {
      const k = modeFromLabel(v);
      if (k) return k;
    }
    for (const v of said) {
      const k = modeNamedWithin(v);
      if (k) return k;
    }
    return INHERIT;
  }

  /**
   * The one mode named inside `text`, or "" for none — and "" for more than
   * one, which is a sentence about permissions rather than a control set to
   * one. Length-capped: a whole rendered turn mentioning a mode is not a
   * control.
   *
   * The old long names count anywhere in it. The current short words only
   * count where the text says what it is about — "Permission mode: Auto",
   * "Approval: Manual" — and then only as whole words: "auto" alone turns up
   * in too many labels to be read as this control's mode.
   */
  function modeNamedWithin(text) {
    const t = lower(text);
    if (!t || t.length > 120) return INHERIT;
    let found = INHERIT;
    for (const m of MODES) {
      if (t.indexOf(m.was.toLowerCase()) === -1) continue;
      if (found && found !== m.key) return INHERIT;
      found = m.key;
    }
    if (found || !SAYS_PERMISSION_RE.test(t)) return found;
    for (const m of MODES) {
      if (!new RegExp("(^|[^a-z])" + m.label.toLowerCase() + "([^a-z]|$)").test(t)) continue;
      if (found && found !== m.key) return INHERIT;
      found = m.key;
    }
    return found;
  }

  // What the control calls itself: "Permission mode" now, "approval" before.
  const SAYS_PERMISSION_RE = /(^|[^a-z])(permission mode|permissions?|approvals?)([^a-z]|$)/;

  /**
   * Whether a control is the approval control at all — either because it names
   * a mode, or because it says "approval" in a label short enough to be a
   * control's own name rather than a sentence about one ("Change approval
   * mode" is twenty characters; a sentence offering to explain approvals is
   * not a button).
   *
   * The second half is the case where the mode can't be read but the menu can
   * still be opened and the right row pressed: a relabelled trigger is a
   * reason to click carefully, not a reason to conclude the page has no
   * approval control. Only the label and title count, never the visible text —
   * claude.ai's own prose says "approvals" often, and a paragraph is not a
   * button.
   */
  function isApprovalControl(ev) {
    const e = ev && typeof ev === "object" ? ev : { ariaLabel: ev };
    if (modeFromCaption(e)) return true;
    for (const v of [e.ariaLabel, e.title]) {
      const t = lower(v);
      if (t && t.length <= 40 && SAYS_PERMISSION_RE.test(t)) return true;
    }
    return false;
  }

  /** The mode's name as claude.ai shows it, for finding its trigger or row. */
  function labelForMode(key) {
    const m = modeByKey(modeFromStored(key));
    return m ? m.label : "";
  }

  /** What to show a person: the mode's name, or a word saying we won't touch it. */
  function describeMode(key) {
    const m = modeByKey(modeFromStored(key));
    return m ? m.label : "Leave as-is";
  }

  /** Every label, for building a picker. Unset first, matching the model select. */
  function modeOptions() {
    return [{ value: INHERIT, label: "Leave as-is" }].concat(
      MODES.map((m) => ({ value: m.key, label: m.label }))
    );
  }

  /**
   * Whether a menu row is the one for `key`. The row's text opens with the
   * mode's name and runs straight on into its description — "ManualClaude asks
   * before using new tools…", "AutoClaude runs on its own…" — so this is a
   * prefix test, on the current name or the old one. Safe as a prefix here and
   * nowhere else: it is only ever asked of the rows of the menu the permission
   * control opened, where "auto" cannot be anything but Auto.
   */
  function rowIsMode(rowText, key) {
    const m = modeByKey(modeFromStored(key));
    if (!m) return false;
    const t = lower(rowText);
    return t.indexOf(m.label.toLowerCase()) === 0 || t.indexOf(m.was.toLowerCase()) === 0;
  }

  /**
   * What to do about the mode, given what the job asked for and what the page
   * is on. Returns one of:
   *
   *   "inherit"  — the job didn't ask, so nothing is touched
   *   "ok"       — the page is already on it
   *   "set"      — click through to `wanted`
   *   "unknown"  — the job asked, but this page has no approval control at all,
   *                which means it isn't in Cowork
   *
   * The last one is the one that matters. The mode is sticky and invisible in
   * the URL, so a job that asked for an approval mode and landed somewhere
   * without the control has NOT quietly got its way — it has been ignored, and
   * the caller is expected to say so rather than send anyway.
   */
  function reconcile(wanted, current) {
    const want = modeFromStored(wanted);
    if (!want) return "inherit";
    const have = modeFromLabel(current);
    if (!have) return "unknown";
    return want === have ? "ok" : "set";
  }

  /** A note worth carrying back on the send, or "" when there's nothing to say. */
  function reconcileNote(wanted, current) {
    switch (reconcile(wanted, current)) {
      case "set":
        return "permission mode set to " + describeMode(wanted);
      case "unknown":
        return "asked for " + describeMode(wanted) + " but this page shows no permission-mode control — sent as-is";
      default:
        return "";
    }
  }

  // ---- the surface itself ------------------------------------------------

  function surfaceByKey(key) {
    const k = lower(key);
    for (const s of SURFACES) if (s.key === k) return s;
    return null;
  }

  /**
   * Which half of the toggle a piece of text names. The radio's label is its
   * whole text ("Chat", "Cowork"), so this one is an equality test — unlike the
   * approval rows, nothing is appended.
   */
  /**
   * A surface name reduced to its letters. `\s` does not match a zero-width
   * space, so one sitting in a label survives every normalisation above and
   * makes "cowork" fail to equal "cowork" — invisibly, since JSON.stringify
   * prints it as nothing at all. That cost several rounds of reading code that
   * was, on its own terms, correct.
   *
   * Letters and digits only, which also folds in the hyphen and the space:
   * "Co-work", "Co Work" and "cowork" have never been different answers.
   */
  const squash = (v) => lower(v).replace(/[^a-z0-9]+/g, "");

  function surfaceFromLabel(label) {
    const t = squash(label);
    if (!t) return INHERIT;
    for (const s of SURFACES) if (t === squash(s.label)) return s.key;
    return INHERIT;
  }

  function labelForSurface(key) {
    const s = surfaceByKey(key);
    return s ? s.label : "";
  }

  /**
   * The surface in force, from whatever the page is willing to say.
   *
   * `radios` is [{ label, checked }] in document order, where `checked` is null
   * when the markup didn't say either way. That case is the normal one rather
   * than the exception: the live toggle was seen rendering BOTH of its halves
   * as aria-checked="false", with the real state on a hidden input beside them.
   * A reader that trusted aria-checked alone concluded "no toggle here" and
   * refused to click a control sitting in plain sight.
   *
   * So the last resort is the thing that was actually proved: an approval
   * control exists in Cowork and nowhere else. If the toggle is present and
   * there is no approval control, this is Chat.
   */
  function surfaceFromEvidence(radios, hasApproval, hasGroup) {
    for (const r of radios || []) {
      if (r && r.checked === true) {
        const s = surfaceFromLabel(r.label);
        if (s) return s;
      }
    }
    if (hasApproval) return "cowork";
    if (hasGroup) return "chat";
    return INHERIT;
  }

  /**
   * The same four answers as `reconcile`, about the Chat/Cowork toggle.
   *
   * "unknown" means the toggle isn't on this page at all, which is the ordinary
   * case rather than a failure: the control only exists on the composer home,
   * so a job resuming an existing conversation has no surface to choose and
   * never had one.
   */
  function reconcileSurface(wanted, current) {
    const want = surfaceFromLabel(wanted);
    if (!want) return "inherit";
    const have = surfaceFromLabel(current);
    if (!have) return "unknown";
    return want === have ? "ok" : "set";
  }

  /**
   * Whether a job asking for `wanted` should be touching the approval control
   * at all. Approval modes belong to Cowork; in Chat there is no such control,
   * and a job that carries one from an earlier edit shouldn't go hunting for it.
   */
  function approvalApplies(surfaceWanted, surfaceCurrent) {
    const want = surfaceFromLabel(surfaceWanted);
    if (want) return want === "cowork";
    return surfaceFromLabel(surfaceCurrent) === "cowork";
  }

  /**
   * What to say about a surface we changed and could not change back.
   *
   * The toggle is a single last-used preference for the whole account, not a
   * property of the tab: switch it in a background tab at 3am and the next tab
   * opened by hand comes up that way. So a job that moves it owes the user
   * either a restoration or a sentence, and the restoration is only possible
   * while the control is still on screen — which, after a send, it is not.
   */
  function surfaceLeftNote(changedFrom, restored) {
    const from = surfaceFromLabel(changedFrom);
    if (!from || restored) return "";
    return (
      "claude.ai was on " + labelForSurface(from) + " and this left it on the other one — " +
      "the Chat/Cowork choice is remembered for the whole account, so your next new tab will open there"
    );
  }

  // ---- addresses ---------------------------------------------------------

  // A Cowork session: /cowork/cse_<id>, where the id is emphatically not a uuid
  // (cse_011f5HCzaWWJ2hm19v6NuQmN). Everything in here that reaches for a
  // conversation id expects 36 hex-and-dashes, so this has to be its own arm.
  const SESSION_RE = /\/cowork\/(cse_[A-Za-z0-9_-]+)/;

  /** The session id in a Cowork address, or null. */
  function sessionId(href) {
    let path = str(href);
    try {
      path = new URL(path).pathname;
    } catch (e) {
      /* not absolute — treat what we were given as the path */
    }
    const m = path.match(SESSION_RE);
    return m ? m[1] : null;
  }

  /**
   * Where claude.ai's API keeps a conversation, given its id.
   *
   * The two shapes live in different places, which is not something the id
   * itself announces: an ordinary conversation is under `chat_conversations`,
   * while a Cowork session is under plain `conversations` — visible on the
   * `wiggle/list-files` call a session makes as it opens:
   *
   *   /api/organizations/<org>/conversations/cse_<id>/wiggle/list-files
   *
   * Returns null for an id of neither shape, so a caller can say "unavailable"
   * rather than send a request built around a guess.
   *
   * src/inject.js carries its own copy of this — it runs in the MAIN world and
   * can't see this module — and the two have to agree exactly.
   */
  function conversationApiPath(orgId, id) {
    const org = str(orgId);
    const conv = str(id);
    if (!org || !conv) return null;
    if (/^cse_[A-Za-z0-9_-]+$/.test(conv)) return "/api/organizations/" + org + "/conversations/" + conv;
    if (/^[0-9a-f-]{36}$/i.test(conv))
      return "/api/organizations/" + org + "/chat_conversations/" + conv;
    return null;
  }

  /** Whether an address is a Cowork one at all — session or project. */
  function isCoworkUrl(href) {
    let path = str(href);
    try {
      path = new URL(path).pathname;
    } catch (e) {
      /* not absolute */
    }
    return /^\/cowork(\/|$)/.test(path);
  }

  /**
   * The project id in a project's own page, or "". Both addresses count:
   * /cowork/project/<uuid>, which a run opens, and /project/<uuid>, where the
   * merged claude.ai shows the same project (owner's page snapshot,
   * 2026-12-04) — so a redirect from one to the other is not taken for a
   * send that landed outside its project. Only the page itself: never the
   * projects list, and never anything living under a project's address.
   */
  function projectIdFromUrl(href) {
    let path = str(href);
    try {
      path = new URL(path).pathname;
    } catch (e) {
      /* not absolute */
    }
    const m = /^\/(?:cowork\/)?project\/([0-9a-f-]{36})\/?$/i.exec(path);
    return m ? m[1].toLowerCase() : "";
  }

  /**
   * Is this tab on the page of the project the send was opened at? A send
   * with a project opens straight into it, so its address is the proof —
   * stronger than a menu row matched by name, which is all the composer home
   * ever offered. A project that is gone, or one this account can't open,
   * sends the tab somewhere else, and a message that lands outside its
   * project is worse than one that waits.
   */
  function projectPageOutcome(href, wantId) {
    const want = str(wantId).toLowerCase();
    if (!want) return { ok: false, why: "no project id to check the address against" };
    const at = projectIdFromUrl(href);
    if (at === want) return { ok: true, why: "opened at its own address" };
    if (at) return { ok: false, why: "the tab is on another project's page (" + at + ")" };
    let path = str(href);
    try {
      path = new URL(path).pathname;
    } catch (e) {
      /* not absolute */
    }
    return {
      ok: false,
      why: "the tab is not on the project's page — it is on " + (path || "an address it could not read"),
    };
  }

  // ---- projects ----------------------------------------------------------

  // Characters a scraped project name carries that are not text. claude.ai
  // draws the projects list's accordion — the folder control that expands a
  // project's chats — with an ICON FONT, so the row's textContent leads with a
  // private-use codepoint: a character with no glyph anywhere, which showed as
  // an empty rectangle in front of every project name. Typed into the project
  // menu's FILTER, as this name is, it matches nothing and the first attempt
  // to select the project comes back empty-handed. Also dropped: control
  // codes, the invisible formatting marks a rich row sprinkles through its
  // text, the private-use planes (as surrogate pairs), and the placeholders a
  // font shows for what it could not render. (Kept in step with
  // CUMJobs.stripNonText, which cleans the same names on the way IN; this
  // module stays dependency-free on purpose, so the rule lives in both.)
  //
  // Two classes, because they leave different holes. A character that occupies
  // no width JOINS what sits either side of it ("Cut\u200Blist" is "Cutlist"),
  // so it is removed outright; one that occupies a glyph slot — the icon, or a
  // font's placeholder — SEPARATES, so it becomes a space that the collapse
  // below then absorbs.
  const INVISIBLE_RE =
    /[\u0000-\u0008\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF]/g;
  const GLYPH_RE = /[\uE000-\uF8FF\uFFF9-\uFFFD]|[\uDB80-\uDBFF][\uDC00-\uDFFF]/g;

  /** Drop those, then collapse the whitespace they leave behind. */
  function stripNonText(name) {
    return str(name)
      .replace(INVISIBLE_RE, "")
      .replace(GLYPH_RE, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /**
   * What a stored project name MEANT. Project names reach the extension by
   * scraping claude.ai's sidebar links, whose textContent concatenates the
   * visible title with whatever control labels the row carries — today a chat
   * expander reading "Toggle chats for <name>" — so a name stored before the
   * scrape learned a new label arrives here corrupted:
   * "Draft Tentative RulingsToggle chats for Draft Tentative Rulings". Typed
   * into the picker's filter, that string filters the list down to nothing and
   * the send fails on a project that is right there. Refusing to send for a
   * job whose stored name carries an old scrape's debris would hold it hostage
   * to history, so the label is stripped again at matching time. (No word
   * boundary before "Toggle": the concatenation is seamless. The visible title
   * always comes first, so cutting there loses nothing.)
   */
  function wantedProjectName(name) {
    return stripNonText(name)
      .replace(/\s*Toggle chats for\s[\s\S]*$/i, "")
      .trim();
  }

  /**
   * Whether a project row is the one named. Cowork's picker lists projects by
   * name only — there is no uuid on the row — so the name is all we have to go
   * on. Exact first, then a prefix, because a row can carry a badge or a
   * pinned marker after the name but never before it.
   */
  function projectRowMatches(rowText, name) {
    // Letters and digits, on both sides, for the reason the surface toggle
    // taught: this markup carries characters that no whitespace rule removes
    // and no report shows. A project's own punctuation is not the question —
    // the row and the stored name come from the same place and differ only in
    // what claude.ai has sprinkled through them.
    const want = squash(wantedProjectName(name));
    if (!want) return false;
    const t = squash(rowText);
    if (!t) return false;
    if (t === want) return true;
    return t.indexOf(want) === 0 && t.length - want.length < 25;
  }

  /** The name a project menu's trigger shows, or "" for the unset caption. */
  function projectTriggerName(text) {
    const t = squash(text);
    if (!t || t === "project" || t === "noproject" || t === "selectaproject") return "";
    return norm(text);
  }

  /** Whether a trigger's caption already names this project. */
  function projectTriggerIs(text, name) {
    const want = squash(wantedProjectName(name));
    return !!want && squash(text) === want;
  }

  // ---- a session's own menu ----------------------------------------------
  //
  // The control that opens it is labelled "More options for <the session's
  // current name>", which makes it two useful things at once: the door to the
  // Rename item, and a live reading of what the session is currently called.
  // The second is what lets a rename be CONFIRMED — the label changes — rather
  // than merely assumed because a dialog closed, which is as true of Cancel.
  const MORE_OPTIONS_RE = /^more\s+options\s+for\s+(.+)$/i;

  /** The session name inside "More options for X", or "" if that isn't one. */
  function nameFromMoreOptions(label) {
    const m = MORE_OPTIONS_RE.exec(norm(label));
    return m ? norm(m[1]) : "";
  }

  /** Whether a label is that control at all, whatever it currently names. */
  function isMoreOptionsLabel(label) {
    return MORE_OPTIONS_RE.test(norm(label));
  }

  /** Whether that control is now naming `name` — the proof a rename took. */
  function moreOptionsNames(label, name) {
    const want = squash(name);
    return !!want && squash(nameFromMoreOptions(label)) === want;
  }

  // The title itself is a rename control, and says so:
  //   aria-label="Riddle puzzle, rename session"
  // which is a door that needs no menu opened and no item matched — the two
  // steps that had been failing. The name is in there too, so this reads the
  // current title as well as offering to change it.
  const RENAME_SESSION_RE = /^(.*),\s*rename\s+session\s*$/i;

  /** Whether a label is the title's own rename control. */
  function isRenameSessionLabel(label) {
    return RENAME_SESSION_RE.test(norm(label));
  }

  /** The session name inside "<name>, rename session", or "". */
  function nameFromRenameSession(label) {
    const m = RENAME_SESSION_RE.exec(norm(label));
    return m ? norm(m[1]) : "";
  }

  /**
   * Whether either control now names `name` — the proof a rename took.
   * Both labels carry the title, so either one answering is enough.
   */
  function titleNames(label, name) {
    const want = squash(name);
    if (!want) return false;
    const from = nameFromMoreOptions(label) || nameFromRenameSession(label);
    return !!from && squash(from) === want;
  }

  /** Whether a menu row is the Rename one. Leading word only, as ever. */
  function isRenameRow(text) {
    return /^rename\b/.test(lower(text));
  }

  /**
   * Whether a caption is the menu's unset one — "Project" and its variants.
   *
   * SINGULAR only. "Projects" is the navigation entry in claude.ai's own left
   * sidebar, and accepting it sent a run to the projects page instead of into
   * its chat — a click that navigates is not a near miss of choosing a project,
   * it is the end of the run.
   */
  function isProjectTriggerCaption(text) {
    const t = squash(text);
    return (
      t === "project" ||
      t === "noproject" ||
      t === "selectaproject" ||
      t === "selectproject" ||
      t === "chooseproject" ||
      t === "chooseaproject" ||
      t === "addtoproject" ||
      t === "addtoaproject"
    );
  }

  // Rows that look like projects but aren't. Clicking either of these navigates
  // away, which for an unattended send is worse than not finding the project.
  const NOT_PROJECTS = ["create new project", "view all projects"];

  function isProjectRow(rowText) {
    const t = lower(rowText);
    if (!t) return false;
    return NOT_PROJECTS.indexOf(t) === -1;
  }

  // The placeholder captions Cowork mounts while it fetches the project list,
  // plus the furniture that sits around them (a heading, the search box's own
  // label). Longest first: the strip below takes the first that fits, and
  // "project" eaten out of "projects" would leave an "s" behind and turn a
  // still-loading menu into a menu that answered.
  const LOADING_WORDS = [
    "searchprojects",
    "loadingprojects",
    "yourprojects",
    "projects",
    "loading",
    "project",
    "search",
  ];

  /**
   * A menu still showing placeholders in a tab that is not the visible one.
   *
   * Confirmed live, twice: the project list loads when the tab is in front and
   * NEVER while it is behind. The second run stood down after thirty-three
   * seconds of "Loading" twelve rows deep — the honest report the first fix
   * bought, and the answer it gave was that patience is not the remedy. This
   * state is not "wait longer", it is "this tab has to be looked at", and every
   * second spent waiting it out is a second the send is not going to survive.
   */
  function menuNeedsTheTab(visibility, menuText) {
    return String(visibility || "") !== "visible" && menuStillLoading(menuText);
  }

  /**
   * A menu still showing placeholders in a tab that IS visible. Being seen was
   * the first fix's whole answer, and it is not always enough: the owner's
   * report after it was that the list comes when the tab has FOCUS. So this is
   * the rung after menuNeedsTheTab — the tab is in front of its window and the
   * list still never came — and the remedy it names is borrowing focus, which
   * takes the screen and so is the driver's to ask for only when the popup's
   * switch allows it.
   */
  function menuNeedsFocus(visibility, menuText) {
    return String(visibility || "") === "visible" && menuStillLoading(menuText);
  }

  // One focus loan at a time, and a second page waits its turn rather than
  // taking it. Two runs loading project lists at once used to trade the screen
  // back and forth — the second loan handed the first one's back, which took
  // focus from the page whose list was halfway in. Answers "grant" (nobody has
  // it, or the holder's time is up), "renew" (the holder asking again: its
  // time restarts, and where the screen came from is kept, since "from" is now
  // the borrowed window) or "wait".
  const LOAN_WAIT_MS = 35000; // past the longest loan (30s), so a turn always comes
  function loanTurn(loan, tabId, now) {
    if (!loan) return "grant";
    if (typeof loan.until === "number" && loan.until <= now) return "grant";
    if (loan.tabId != null && loan.tabId === tabId) return "renew";
    return "wait";
  }
  // A page saying it is done gives back only its OWN loan. Its message can
  // arrive after its ceiling passed and another page's turn began, and giving
  // that one back would take the screen from a list still loading.
  function loanReturnFits(loan, tabId) {
    if (!loan) return true; // nothing held here — the page's echo is all there is
    return loan.tabId == null || loan.tabId === tabId;
  }

  /**
   * How the worker gets a page's tab looked at, given the tab and the window
   * last focused (chrome.windows.getLastFocused, which also says whether Chrome
   * has the screen at all). One of:
   *
   *   "none"       — already the visible tab of its window; nothing to do
   *   "activate"   — its window is not the one being worked in (or Chrome is
   *                  not in front at all), so making it that window's visible
   *                  tab moves nothing the user is looking at
   *   "own-window" — it sits BEHIND the tab being worked in. Switching that
   *                  tab is not ours to do; moving this one out into a window
   *                  of its own, unfocused, is — it becomes visible there and
   *                  the user's window keeps its tab.
   */
  function tabRemedy(tab, focused) {
    const t = tab || {};
    if (t.active) return "none";
    const f = focused || {};
    if (f.focused && f.id != null && f.id === t.windowId) return "own-window";
    return "activate";
  }

  /**
   * Waiting for the message box of a page nobody is looking at. A new chat's
   * tab is opened behind your work, and claude.ai draws a hidden page late:
   * the owner's Dec 31 export has 38 new chats opened hidden, their message
   * box there after 7 s in the middle case, 32 s at worst, 6 of them with none
   * at 20 s, and one run stopped for want of it; 11 opened in view all had it
   * within a second. (The owner: "the page is usually all white for a second".)
   * So a page still without one is shown in its own window (SHOW_MS), and is
   * given up on only after both the time and the LOOKS: when Chrome or the
   * computer stalls, the clock runs out on a page that was asked once or
   * twice. GIVE_UP_MS ends it whatever the count.
   *
   * Being its window's visible tab is not enough where another window covers
   * that window whole: Chrome calls the page hidden still. The one thing left
   * is the screen itself, asked for at FOCUS_MS, which the worker lends only
   * where the popup's "Borrow focus" switch is on.
   *
   * w: { ms, looks, visible, asked, focusAsked }.
   * Answers "wait" | "show" | "focus" | "give-up".
   */
  const EDITOR_SHOW_MS = 10 * 1000;
  const EDITOR_FOCUS_MS = 25 * 1000;
  const EDITOR_WAIT_MS = 90 * 1000;
  const EDITOR_LOOKS = 100;
  const EDITOR_GIVE_UP_MS = 3 * 60 * 1000;
  function editorWait(w) {
    const s = w || {};
    const ms = Number(s.ms) || 0;
    if (ms >= EDITOR_GIVE_UP_MS) return "give-up";
    if (ms >= EDITOR_WAIT_MS && (Number(s.looks) || 0) >= EDITOR_LOOKS) return "give-up";
    if (!s.visible && !s.asked && ms >= EDITOR_SHOW_MS) return "show";
    if (!s.visible && !s.focusAsked && ms >= EDITOR_FOCUS_MS) return "focus";
    return "wait";
  }

  // A send that stopped because the page had no message box: nothing was typed
  // or attached, so it can be tried again in the page reloaded.
  const NO_EDITOR = "no prompt editor on this page";
  function noEditor(res) {
    return !!res && !res.ok && String(res.error || "").indexOf(NO_EDITOR) !== -1;
  }

  // The popup's Cowork settings. `approval` is the mode a send applies when
  // the job names none; `borrowFocus` allows the project-list ladder's last
  // rung, which takes the screen for a few seconds and so is opt-in; `runAuto`
  // is the run rule below (runApproval), and is ON unless switched off — the
  // owner asked for runs to start on Auto (October 2026), so it ships doing
  // that, with its own switch to stop it.
  const COWORK_KEY = "cum_cowork";

  /** The popup's Cowork settings, normalised from whatever storage holds. */
  function coworkSettings(stored) {
    const s = stored && typeof stored === "object" ? stored : {};
    return {
      approval: modeFromStored(s.approval) || INHERIT,
      borrowFocus: s.borrowFocus === true,
      runAuto: s.runAuto !== false,
    };
  }

  // ---- a run starts on Auto ------------------------------------------------
  //
  // A new session comes up on whatever permission mode claude.ai chooses, and
  // when that is Manual — "Claude asks before using new tools or opening new
  // sites" — a workflow run stalls on its first tool call, waiting for a click
  // nobody is there to make. So a run's FIRST message into a conversation —
  // the moment that conversation's mode is decided for the run — moves Manual
  // to Auto.
  //
  // Only where nothing asked: a step's or chat's own mode, or the popup's
  // default, is a choice someone made, and it is applied as made
  // (effectiveApproval) — this rule is what replaces "leave it as it is", not
  // what overrides a setting. Later steps in the same conversation are left
  // alone, so a mode switched by hand mid-run stays switched.

  /**
   * Whether the run rule applies to this send at all.
   *
   *   asked     the mode the send already applies (effectiveApproval); any
   *             mode at all means someone chose, and the rule stands aside
   *   runStart  this is a run's first message into this conversation
   *   runAuto   the popup's switch
   */
  function runRuleApplies(asked, runStart, runAuto) {
    return !modeFromStored(asked) && !!runStart && runAuto !== false;
  }

  /**
   * What the run rule does on a page showing `current`. Returns { mode, why }:
   * `mode` is "auto" when the page is on Manual and "" otherwise,
   * and `why` is the sentence the run's notes carry either way.
   */
  function runApproval(current) {
    const have = modeFromLabel(current);
    if (!have)
      return {
        mode: INHERIT,
        why: "the permission mode couldn't be read, so it was left as it is",
      };
    if (have === "manual")
      return {
        mode: "auto",
        why: "permission mode switched from Manual to Auto — a run starts on Auto",
      };
    return { mode: INHERIT, why: "already on " + describeMode(have) };
  }

  /**
   * The approval mode a send applies: the job's own, else the popup's default,
   * else nothing. Returns a mode key or "" — the same contract the job field
   * has, so an unset default moves nothing.
   */
  function effectiveApproval(jobApproval, defaultApproval) {
    return modeFromStored(jobApproval) || modeFromStored(defaultApproval) || INHERIT;
  }

  /**
   * Whether a project menu is still fetching rather than showing what it has.
   * Cowork's picker renders skeleton rows captioned "Loading" while the list
   * comes off the server, and in that moment the menu has no rows to match, no
   * filter box to type into, and nothing to say for itself. A live run read it
   * exactly there and stood down with 'no row named "Draft Tentative Rulings"
   * among ""' while the menu's own text was "Loading" twelve times over — the
   * list wasn't missing, it was late. Text that is empty counts as loading too:
   * a menu that has rendered nothing is not a menu that has answered.
   *
   * Only ever consulted when no row matched, so a project genuinely named
   * "Loading" is found before this is asked.
   */
  function menuStillLoading(menuText) {
    let t = squash(menuText);
    if (!t) return true;
    if (t.indexOf("loading") === -1) return false; // it says something else
    for (let cut = true; cut && t; ) {
      cut = false;
      for (const w of LOADING_WORDS) {
        if (t.indexOf(w) === 0) {
          t = t.slice(w.length);
          cut = true;
          break;
        }
      }
    }
    return t === "";
  }

  // ---- the parallel send path --------------------------------------------
  //
  // Cowork is not Chat with a different address, and nothing built for Chat is
  // assumed to work here until it has been seen working here. The run that
  // taught this switched its model and then silently did nothing else — no
  // project chosen, no message sent — because the pieces after the model menu
  // were Chat plumbing being trusted on a surface that never confirmed them.
  // These are the decisions the Cowork send driver (src/cowork-composer.js)
  // runs on; the driver holds only the DOM wiring.

  /**
   * Which phases a send performs, in order. The composer home has the project
   * menu; a page already inside a conversation has none, and asking for them there would be hunting for controls that
   * are not on the page.
   *
   * A send that knows its project's id was opened at that project's own page,
   * which is a Cowork address already and is already the project — so neither
   * the toggle nor the menu, just a check of the address ("projectPage"),
   * first, before anything is touched.
   */
  function coworkPhases(job) {
    const j = job || {};
    const out = [];
    // No "surface" phase: claude.ai merged Chat and Cowork, so there is no
    // toggle to put anywhere, and a page that still mounts an empty "Surface"
    // group stood a send down trying (owner, 2026-12-04: "could not put the
    // composer on Cowork (no half named "cowork" among "" (0 halves))").
    if (j.projectId) out.push("projectPage");
    if (j.approval) out.push("approval");
    // The menu, only for a project known by name alone, on the composer home.
    if (j.project && !j.projectId && !j.onSession && !j.onProjectPage) out.push("project");
    if (j.model) out.push("model");
    if (j.files) out.push("attach");
    if (j.text) out.push("prompt");
    out.push("send");
    return out;
  }

  /**
   * Did the attachments actually land? Cowork's upload traffic runs inside a
   * worker the page hooks cannot see (the same blindness that makes its turn
   * end unknowable from the network), so upload confirmations MAY never arrive
   * and their absence proves nothing. The composer showing the files is the
   * evidence that exists: a chip per file, or the filenames themselves. Any
   * one source reaching the expected count is enough; none reaching it is a
   * send that must not go out — a prompt that says "the attached papers"
   * arriving bare sends anyway, and Claude answers plausibly from nothing.
   */
  function attachOutcome(ev) {
    const e = ev || {};
    const want = Math.max(0, Number(e.expected) || 0);
    if (!want) return { ok: true, why: "nothing to attach" };
    const uploads = Math.max(0, Number(e.uploads) || 0);
    const chips = Math.max(0, Number(e.chips) || 0);
    const named = Math.max(0, Number(e.named) || 0);
    if (uploads >= want) return { ok: true, why: uploads + " upload(s) confirmed" };
    if (chips >= want) return { ok: true, why: chips + " attachment chip(s) visible" };
    if (named >= want) return { ok: true, why: named + " filename(s) visible in the composer" };
    return {
      ok: false,
      why:
        "expected " + want + " attachment(s); saw " + uploads + " upload confirmation(s), " +
        chips + " chip(s), " + named + " filename(s)",
    };
  }

  /**
   * Whether a composer's visible text is carrying this filename. The failing
   * run put this beyond doubt: the files visibly attach on Cowork ("It adds
   * the files and then stops") while the upload confirmations and Chat's chip
   * markup both show nothing — so the name on screen is the evidence. Chips
   * truncate long names, so the stem or a leading slice is enough, but only at
   * eight characters or more: "a.txt" must appear whole, or an unrelated "a"
   * anywhere in the composer would vouch for it.
   */
  function nameSeen(text, name) {
    // Letters and digits only, on both sides — the surface toggle's lesson.
    // A live page held a chip whose name matched no raw substring test at
    // all: the characters claude.ai renders between the words are not the
    // characters the file was named with, and no report shows the difference.
    const t = squash(text);
    const n = squash(name);
    if (!t || !n) return false;
    if (t.indexOf(n) !== -1) return true;
    const stem = squash(str(name).replace(/\.[A-Za-z0-9]{1,8}$/, ""));
    if (stem.length >= 8 && t.indexOf(stem) !== -1) return true;
    // A truncated chip keeps the name's BEGINNING, so leading slices match in
    // either direction: the text carrying the name's first letters, or the
    // text itself being a first-slice of the name (an ellipsized caption
    // squashes to exactly that). Eight characters at least, and at least one
    // letter — a bare date or number is never distinctive enough to vouch for
    // a file, however long it is.
    const distinctive = (m) => m.length >= 8 && /[a-z]/.test(m);
    const prefix = n.slice(0, 12);
    if (distinctive(prefix) && t.indexOf(prefix) !== -1) return true;
    return distinctive(t) && t.length < n.length && n.indexOf(t) === 0;
  }

  /**
   * The send control's own words. Cowork's composer starts a TASK — its
   * button reads "Start Task" where Chat's reads "Send message" (from the
   * operator, off the live page) — and both shapes are matched on their
   * letters alone so the markup's invisible characters can't hide them.
   * Prefix, not substring: "Restart task" must never press as sending.
   */
  function isSendCaption(text) {
    const t = squash(text);
    if (!t) return false;
    return (
      t.indexOf("starttask") === 0 ||
      t.indexOf("sendmessage") === 0 ||
      t === "send"
    );
  }

  /**
   * What the send step does next, once the prompt is in the editor:
   *   "press" — a send control is showing and enabled: click it;
   *   "wait"  — keep looking;
   *   "enter" — press Enter in the editor, which claude.ai also sends on.
   * A control that is showing but DISABLED is claude.ai finishing an upload,
   * worth waiting on up to the ceiling. A control that isn't found at all is
   * a shape the finders don't know, and waiting the ceiling out on it only
   * delays the Enter that sends the message anyway (the owner: a run "takes a
   * while after both the combined text and prompt have been put in the
   * editor to start the chat") — so that gets NO_SEND_CONTROL_MS, no more.
   */
  const NO_SEND_CONTROL_MS = 1500;
  function sendWait(ev) {
    const e = ev || {};
    const waited = Math.max(0, Number(e.waitedMs) || 0);
    const ceiling = Math.max(0, Number(e.ceilingMs) || 30000);
    if (e.found && !e.disabled) return "press";
    if (waited >= ceiling) return "enter";
    if (!e.found && waited >= NO_SEND_CONTROL_MS) return "enter";
    return "wait";
  }

  // Does the editor hold this step's prompt, and nothing else? claude.ai keeps
  // an unsent composer's text as a draft for the page, and every chat about to
  // start in a project is typed on the same page: two runs starting there at
  // once (the owner's Dec 15 export: two cases' sends from one project page a
  // second apart, both hidden tabs) can find the other's prompt in the editor.
  // The driver only inserted at the caret and checked that the prompt's first
  // characters were somewhere in the editor, so the other case's text went
  // out with this one's. Whitespace is not compared (the editor keeps
  // paragraphs, not line breaks), and the editor may hold a little LESS than
  // the prompt (it can take Markdown marks as formatting), never more.
  function promptHeld(editorText, promptText) {
    const strip = (t) => String(t == null ? "" : t).replace(/\s+/g, "");
    const want = strip(promptText);
    const has = strip(editorText);
    if (!want) return { ok: true, why: "", extra: 0 };
    const head = String(promptText).trim().slice(0, 8);
    if (String(editorText == null ? "" : editorText).indexOf(head) === -1)
      return { ok: false, why: "missing", extra: 0 };
    const extra = has.length - want.length;
    if (extra > Math.max(16, Math.round(want.length * 0.02)))
      return { ok: false, why: "extra", extra: extra };
    return { ok: true, why: "", extra: 0 };
  }

  /**
   * The proof a Cowork message actually left. /chat/ never appears in a Cowork
   * address, so the Chat driver's confirmation could never fire here; the
   * evidence that exists is the address becoming a session, a new human turn
   * mounting, the editor emptying, or the send control standing down — in that
   * order of strength. Returns the sentence naming the strongest evidence
   * seen, or "" for none.
   */
  function sentEvidence(ev) {
    const e = ev || {};
    if (e.becameSession) return "the address became a session";
    if (e.humanGrew) return "a new human turn appeared";
    if (e.cleared) return "the editor emptied";
    if (e.sendStoodDown) return "the send control stood down";
    return "";
  }

  /**
   * Whether the approval switch demonstrably took. The trigger's own
   * aria-label IS the mode in force, so it coming round to the wanted mode is
   * the page's word; the menu row marking itself checked is the same word said
   * earlier. A menu merely closing is neither — that is as true of Escape.
   */
  function approvalTook(ev, wanted) {
    const want = modeByKey(modeFromStored(wanted));
    if (!want) return false;
    const e = ev || {};
    const says = modeFromCaption({
      ariaLabel: e.triggerLabel,
      title: e.triggerTitle,
      text: e.triggerText,
    });
    if (says === want.key) return true;
    // The row's tick still counts even against a trigger reading the old mode:
    // a hidden Cowork tab renders the trigger LATE, so the tick is routinely
    // the same word said earlier rather than a contradiction of it.
    return !!e.rowChecked;
  }

  /**
   * What a send says when the approval mode could NOT be set and it went
   * anyway (the owner's instruction, September 2026 — see the send driver).
   * The wanted mode, why it failed, and what the message actually runs under,
   * so the note is a bug report rather than a shrug.
   */
  function approvalMissedNote(wanted, why, current) {
    const on = modeFromLabel(current);
    return (
      "permission mode NOT set to " + describeMode(wanted) +
      (why ? " (" + norm(why) + ")" : "") +
      " — sent under " +
      (on ? describeMode(on) : "whatever mode the page was already in")
    );
  }

  /** Whether two titles are the same name, letters and digits only — the
   * comparison that survives the invisible characters this markup carries. */
  function sameTitle(a, b) {
    const x = squash(a);
    return !!x && x === squash(b);
  }

  /** The name a conversation payload carries, or "". What a resumed step
   * checks before renaming: a title already the run's needs no second stamp. */
  function conversationName(conv) {
    return conv && typeof conv === "object" ? norm(conv.name) : "";
  }

  const api = {
    MODES,
    SURFACES,
    INHERIT,
    surfaceFromLabel,
    labelForSurface,
    reconcileSurface,
    surfaceFromEvidence,
    approvalApplies,
    surfaceLeftNote,
    modeFromLabel,
    modeFromStored,
    modeRetired,
    modeNames,
    modeFromCaption,
    modeNamedWithin,
    isApprovalControl,
    labelForMode,
    describeMode,
    modeOptions,
    rowIsMode,
    reconcile,
    reconcileNote,
    sessionId,
    conversationApiPath,
    isCoworkUrl,
    projectIdFromUrl,
    projectPageOutcome,
    LOAN_WAIT_MS,
    loanTurn,
    loanReturnFits,
    wantedProjectName,
    projectRowMatches,
    projectTriggerName,
    projectTriggerIs,
    isProjectTriggerCaption,
    nameFromMoreOptions,
    isMoreOptionsLabel,
    moreOptionsNames,
    isRenameRow,
    isRenameSessionLabel,
    nameFromRenameSession,
    titleNames,
    isProjectRow,
    menuStillLoading,
    menuNeedsTheTab,
    menuNeedsFocus,
    tabRemedy,
    editorWait,
    EDITOR_SHOW_MS,
    EDITOR_FOCUS_MS,
    EDITOR_WAIT_MS,
    EDITOR_LOOKS,
    EDITOR_GIVE_UP_MS,
    NO_EDITOR,
    noEditor,
    COWORK_KEY,
    coworkSettings,
    effectiveApproval,
    runRuleApplies,
    runApproval,
    coworkPhases,
    attachOutcome,
    nameSeen,
    approvalTook,
    approvalMissedNote,
    isSendCaption,
    sendWait,
    NO_SEND_CONTROL_MS,
    sentEvidence,
    promptHeld,
    sameTitle,
    conversationName,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CUMCowork = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
