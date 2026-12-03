/**
 * Claude Usage Meter — pseudonym key logic (pure module).
 *
 * PDF-Linker scrubs a case's filings and writes pseudonym_key.xlsx, the
 * real↔fake map. Claude only ever sees the fakes; the person reading the chat
 * knows the case by its real names. This module holds every decision the
 * translation feature makes, so the wiring (pseudo-view.js, popup.js) stays a
 * thin layer over a tested core:
 *
 *   - parseKey:   key workbook rows → the usable map. Mirrors what
 *                 DeAnonymize.bas does with the same file: columns located by
 *                 HEADER NAME (never position), operator keep-decisions in the
 *                 Replacement column ("no", "never", "[...]", "{...}") are
 *                 instructions rather than pseudonyms and are dropped, an
 *                 "alt spelling" row is forward-only (its fake belongs to the
 *                 canonical row), a fake claimed by two canonical reals is
 *                 ambiguous — retired from reversal rather than guessed at —
 *                 and the bindings come off the APPLIED sheet, never the
 *                 "Pinned (never in text)" tab, which the macro refuses to read
 *                 for a reason that bit here too (see appliedSheet).
 *   - compile / translate:  fake → real for DISPLAY. Longest fake first so a
 *                 bare surname token never rewrites part of a longer full
 *                 name; whole words only; case-insensitive, with the real
 *                 value written in the case the fake was (see mirrorCase).
 *   - citationSpans:  the case names in a draft's citations, which the SEND
 *                 leaves as typed — a published party is never faked. The
 *                 display holds nothing: every fake reads back as its real
 *                 value, a case name included.
 *   - compileReals / findReals:  which REAL values stand in a draft message —
 *                 the "you're about to type a real name" warning.
 *   - isKeyFileName / sheetsLookLikeKey:  is this file the key itself — the
 *                 one file that must never ride an upload into a chat.
 *   - runTranslationHold:  whether a workflow run is MOVING through this chat
 *                 (or this chat's matter), in which case the MESSAGES stand
 *                 down and show the fakes — a run's hand-off can fall back to
 *                 the rendered message, and the rendered message is what the
 *                 display rewrites. The chat TITLES are not held: nothing a
 *                 run does reads one off the screen. Derived from the run's
 *                 own status, so a pause, a hold, a failure or a dead driver
 *                 puts the real names straight back.
 */
(function (root) {
  "use strict";

  // The macro's own pattern ("pseudonym_key*.xlsx"), plus the de-duplicated
  // copies Windows creates ("pseudonym_key (1).xlsx"). Matched on the base
  // name so a picked path and a dropped File agree.
  const KEY_FILE_RE = /^pseudonym[ _-]?key.*\.xlsx$/i;

  function isKeyFileName(name) {
    if (!name) return false;
    const base = String(name).split(/[\\/]/).pop();
    return KEY_FILE_RE.test(base.trim());
  }

  // ---- quote marks ----------------------------------------------------------
  //
  // A straight apostrophe and either curly single quote are ONE character here,
  // and a straight double quote and either curly double quote are another. The
  // key holds what the PDF or the operator typed — usually straight — while
  // Word, and claude.ai's own rendering, curl them; compared literally, a name
  // like O'Brien matched nothing in either direction, so it was neither put
  // back on screen nor caught in a draft. The macro (DeAnonymize.bas) and
  // PDF-Linker's term patterns treat all three single marks and all three
  // double marks as interchangeable, and so does everything below.
  const APOS = "'\u2018\u2019";
  const DQUOTE = '"\u201C\u201D';
  const APOS_CLASS = "[" + APOS + "]";
  const DQUOTE_CLASS = "[" + DQUOTE + "]";

  /** `s` with every curly quote mark made straight. One character for one. */
  function foldQuotes(s) {
    return String(s == null ? "" : s)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"');
  }

  /**
   * `value` with its quote marks in the style of `sample`, the text it is
   * replacing — the quote-mark half of mirrorCase, and the macro's MatchQuotes.
   * The sample's first mark decides, straight or curly; a sample with no mark
   * leaves the value exactly as the key spells it. A straight mark being curled
   * takes the LEFT-hand one where it opens (at the start, or after a space or
   * an opening bracket) and the right-hand one everywhere else, which is where
   * an apostrophe stands.
   */
  function mirrorQuotes(sample, value) {
    const v = String(value == null ? "" : value);
    if (!/['"\u2018\u2019\u201C\u201D]/.test(v)) return v;
    const m = String(sample == null ? "" : sample).match(/['"\u2018\u2019\u201C\u201D]/);
    if (!m) return v;
    if (m[0] === "'" || m[0] === '"') return foldQuotes(v);
    let out = "";
    for (let i = 0; i < v.length; i++) {
      const c = v[i];
      const opens = i === 0 || /[\s(\[{\u2018\u201C]/.test(out[i - 1]);
      if (c === "'") out += opens ? "\u2018" : "\u2019";
      else if (c === '"') out += opens ? "\u201C" : "\u201D";
      else out += c;
    }
    return out;
  }

  // Quote-folded as well as case- and space-folded, so every map lookup and
  // every "same value?" test below agrees with the matchers about quote marks.
  function fold(s) {
    return foldQuotes(String(s == null ? "" : s).trim().replace(/\s+/g, " ").toLowerCase());
  }

  // Header row: the fingerprint is the headers every key layout shares —
  // DeAnonymize scans for "real value"/"replacement" by name, and so do we.
  function headerIndex(rows) {
    const lim = Math.min(rows ? rows.length : 0, 8);
    for (let i = 0; i < lim; i++) {
      const cells = (rows[i] || []).map(fold);
      if (cells.indexOf("real value") !== -1 && cells.indexOf("replacement") !== -1) return i;
    }
    return -1;
  }

  function sheetsLookLikeKey(sheets) {
    for (const s of sheets || []) if (headerIndex(s && s.rows) !== -1) return true;
    return false;
  }

  // ---- the key-upload guard's release -----------------------------------------
  //
  // "Upload anyway" pressed in the guard (src/pseudo-view.js) is a file the
  // operator has affirmatively let through, and letting it through used to be
  // one synthetic change event on claude.ai's file input, with nothing to say
  // whether the page took it. The composer already knows better — its own
  // attach ladder tries the input, then a drop, and confirms the landing —
  // because the page has been seen ignoring a programmatic pick. So the guard
  // hands a release to that same ladder, and the two decisions in it live here
  // where they can be tested: what to do after the input has been given its
  // short watch, and what to say when the release never landed. A guard that
  // refused an upload the operator overrode, silently, is the exact failure
  // this extension's own rules forbid (CLAUDE.md: fail loudly, never silently).

  // How long the file input is watched before a drop is tried instead. Short
  // on purpose: a present-but-dead input must not spend the whole deadline,
  // and an input that DID take the files says so — upload confirmations or
  // chips — well inside this.
  const RELEASE_INPUT_WATCH_MS = 15000;

  // The whole release's deadline, scaled the way the composer scales its own:
  // twenty papers need more than two minutes.
  function releaseDeadline(count) {
    return Math.max(120000, (Number(count) || 0) * 15000);
  }

  /**
   * After the input's short watch — `{ ok, uploads, chips }` as the composer's
   * waitUploads answers — what next:
   *
   *   "done"   every file confirmed; nothing more to do
   *   "drop"   NOTHING took: no confirmation, no chip. The input was dead, so
   *            the files go in the other door
   *   "stop"   SOMETHING took but not everything. A drop now would attach the
   *            taken files twice, so the ladder stops here and says so — a
   *            partial landing is reported, never doubled
   */
  function releaseNext(res) {
    const r = res || {};
    if (r.ok) return "done";
    const uploads = Math.max(0, Number(r.uploads) || 0);
    const chips = Math.max(0, Number(r.chips) || 0);
    return uploads > 0 || chips > 0 ? "stop" : "drop";
  }

  /**
   * The sentence the guard owes the operator once a release has been handed
   * over: "" when it landed (the chips say so), and otherwise a loud one that
   * names the files, what was tried, what was seen, and what to do — because a
   * release the composer never confirmed is a file that may not be on the
   * message about to be sent.
   *
   *   names     the files let through
   *   how       what was tried, in the composer's own words ("the file input, then a drop")
   *   res       the final { ok, uploads, chips } — or { ok, why } from a driver
   *             that words its own evidence (Cowork's), in which case `why` is
   *             what is said and the counts are not invented
   *   expected  how many were handed over
   *   caveat    a surface note ("Cowork's own upload driver isn't loaded…"), or ""
   *   where     "" for the composer. Otherwise the place the files went back to
   *             instead — the file input they were PICKED on, when that input
   *             is not the composer's (a project's own upload, say) — and the
   *             note speaks about that place: telling somebody to drag a
   *             project's file onto the chat composer would put it in the
   *             wrong place
   */
  /**
   * Whether an unconfirmed hand-back puts its notice on screen. Not for a
   * batch carrying a PDF (owner's instruction, October 2026): the
   * confirmation misses PDF uploads that did land, so the notice went off on
   * every one, and a PDF that really did not go up shows by its missing chip.
   * The console line still records it.
   */
  function releaseNoticeShown(names) {
    return !(names || []).some((n) => /\.pdf$/i.test(String(n || "").trim()));
  }

  function releaseNote(names, how, res, expected, caveat, where) {
    const r = res || {};
    if (r.ok) return "";
    const there = String(where || "").trim();
    const list = (names || []).filter(Boolean);
    const said = list.length ? list.join(", ") : "the file";
    const want = Math.max(0, Number(expected) || list.length || 1);
    const uploads = Math.max(0, Number(r.uploads) || 0);
    const chips = Math.max(0, Number(r.chips) || 0);
    const why = String(r.why || "").trim();
    const seen = why
      ? why
      : uploads + " upload confirmation" + (uploads === 1 ? "" : "s") + " and " +
        chips + " new attachment chip" + (chips === 1 ? "" : "s") + " seen";
    const partial = !why && (uploads > 0 || chips > 0);
    return (
      "Upload anyway was pressed for " + said + ", but claude.ai never confirmed " +
      want + (want === 1 ? " file" : " files") + (there ? " landing through " + there : " landing on the composer") +
      (how ? " (tried " + how + "; " : " (") + seen + ")." +
      (there
        ? " Look where you picked it from: what is not there did not go up. Pick it there again to retry; the same question will be asked."
        : partial
        ? " Some of it may be attached and the rest not — look at the composer before sending, and add what is missing by hand."
        : " Look at the composer: what is not on it did not go up. Drag the file onto the composer to try again; the same question will be asked.") +
      (caveat ? " " + caveat : "")
    );
  }

  // ---- which sheet the bindings live on -------------------------------------
  //
  // PDF-Linker writes TWO tabs, and only one of them is reversible:
  //
  //   "Pseudonym Key"           the bindings that were APPLIED to the exports.
  //                             These are the fakes a draft written from those
  //                             exports actually carries.
  //   "Pinned (never in text)"  bindings no export ever carried — a party
  //                             pinned so a later run reuses the same fake.
  //
  // DeAnonymize.bas reads the first by name and NEVER reads the second, and its
  // own comment says why in terms that apply here word for word: "a pinned row
  // can bind a real value the applied sheet also binds, under a different fake.
  // Loaded together, two rows then claim one pseudonym and the ambiguity guard
  // retires BOTH — so reading the pinned tab does not merely add dead rows, it
  // can retire live ones and leave a real name unrestored."
  //
  // This module read every header-bearing sheet, pinned tab included, and put
  // its rows in the reversal map beside the applied ones — the failure the
  // macro's comment describes. Two shapes, and they are worth telling apart:
  //
  //   A PINNED ROW ON AN APPLIED FAKE (different reals) retires both, exactly
  //   as the macro says, and the applied party then reverses NOWHERE: a chat
  //   title carrying it read back in the fake with nothing on the page able to
  //   say why. This is the break.
  //
  //   A PINNED ROW ON THE SAME REAL under its own fake retires nothing — the
  //   grouping is by fake, so the two sit in different groups and both used to
  //   survive into `pairs`. What it did instead was quieter: the forward map is
  //   first-seen per real, so with the pinned tab first in workbook order a
  //   chat title went out wearing a fake that appears in NO export. It read
  //   back, but it named the case by something Claude had never been shown, and
  //   it put a binding that was never applied into the master key.
  //
  // So the tabs are told apart here, the macro's way. Pinned rows still ride
  // along for the WARNING — a pinned party's real name typed into a chat is a
  // leak like any other — and they take no part in the reversal (`pairs`), in
  // the ambiguity grouping, or in naming the case (`hint`).
  const KEY_SHEET_NAME = "pseudonym key";
  const PINNED_SHEET_NAME = "pinned (never in text)";

  // Which READER made a stored key. A parsed key outlives the code that parsed
  // it — the library holds `pairs` and `warn`, not the workbook — so a fix to
  // the rules above heals nothing already loaded, and the operator's live cases
  // are exactly the ones that matter. The loaders keep each key's workbook
  // beside the library (src/keyfile.js), so the worker can re-read them; this
  // is what tells it which ones are behind. Bump it whenever a change here
  // would parse the same workbook differently.
  //
  //   2  the pinned tab is out of the reversal, and a fake claimed by one
  //      name's own casing pair is no longer retired as ambiguous.
  //   3  the applied rows come off ONE sheet, the macro's own FindKeySheet
  //      rule — not off every tab that isn't named exactly "Pinned (never in
  //      text)", which let a differently named second tab retire live rows.
  //   4  quote marks are interchangeable (foldQuotes): two rows whose reals
  //      differ only in a straight or curly apostrophe are one name, not an
  //      ambiguous fake to retire, and a possessive typed with a left-hand
  //      curly mark derives its bare name like any other.
  //   5  the case's OWN parties are marked (Source and Category, PDF-Linker's
  //      own test), so a citation that is this case's caption or prior appeal
  //      reverses rather than being held as a published case (ownFakes).
  //   6  every warning row carries its Category, so a bare token (PDF-Linker's
  //      person-token, entity-token or short-name) is matched only where it
  //      is capitalised, as PDF-Linker matches it (see isCapOnlyReal).
  //   7  a row PDF-Linker marks "full name only" reverses but is left out of
  //      the warning and every real -> fake swap (FULL_NAME_ONLY_STATUS).
  //   8  ...and is back in both, matched only where capitalised (the warn
  //      row carries `lone`; see isCapOnlyReal).
  const PARSE_VERSION = 8;

  /** Was this stored key built by an older reader than the one running now? */
  function keyNeedsReparse(key) {
    return !key || key.parsed !== PARSE_VERSION;
  }

  // ---- attached, and matching nothing ---------------------------------------
  //
  // The key button lights for an ATTACHMENT as well as for a swap, deliberately:
  // the key is a fact about the chat rather than about what happens to be
  // rendered in it. But that makes two very different pages look the same — a
  // chat where the key is working and a chat where the key is attached and
  // matches NOTHING — and the second one is a translation that silently is not
  // happening, which is the failure this whole feature exists to not have.
  //
  // It has a small number of causes, and they are worth saying rather than
  // leaving to be worked out:
  //
  //   NOTHING TO MATCH YET. A chat whose turns carry no party name and whose
  //   title claude.ai has not written yet. Ordinary, and not a fault.
  //   NO REVERSIBLE ROWS. The key parsed, its warning side works and its
  //   cleaner works, but every binding was dropped from the reversal. Then the
  //   forward direction mints a fake nothing can put back.
  //   THE WRONG KEY. It is attached, it compiled, and its pseudonyms belong to
  //   another matter. Nothing will ever match, and the sample below is what
  //   makes that visible in one glance — a fake is what claude.ai already
  //   holds, so showing a few of them reveals nothing a chat doesn't.
  //
  // `st`: { attached, names, titles, pairs, sample, master }.
  function matchNothingNote(st) {
    const s = st || {};
    if (!s.attached) return "";
    if ((s.names || 0) > 0 || (s.titles || 0) > 0) return "";
    const off = trim(s.sheet) ? ' (read off the "' + trim(s.sheet) + '" sheet)' : "";
    if (!s.pairs)
      return (
        "This key has no reversible rows at all" +
        off +
        " — its warning side and its cleaner still work, but nothing it minted can be put " +
        "back. If that is not the tab your key's bindings are on, that is the fault: the " +
        'reversible rows are taken off the tab named "Pseudonym Key", else the first tab ' +
        "that is not the pinned one, which is the macro's own rule."
      );
    const sample = (s.sample || []).filter(Boolean);
    return (
      "Attached" + off + ", and nothing on this page matched it yet. " +
      (sample.length
        ? "This key's pseudonyms are " +
          sample.join(", ") +
          " — if this case's papers don't use those, the wrong key is attached and the key " +
          "picker above switches it. "
        : "") +
      "Otherwise there is simply nothing here carrying a name yet."
    );
  }

  /**
   * A few of this key's FAKE values, longest first — the ones a caption would
   * carry. Safe to show: a fake is what claude.ai already holds.
   */
  function sampleFakes(key, max) {
    const n = typeof max === "number" && max > 0 ? max : 3;
    return ((key && key.pairs) || [])
      .map((p) => trim(p && p.fake))
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .slice(0, n);
  }

  function isPinnedSheet(sheet) {
    return fold(sheet && sheet.name) === PINNED_SHEET_NAME;
  }

  /**
   * The ONE sheet whose rows were APPLIED to the exports — the only sheet a
   * draft's fakes can have come from — or null.
   *
   * FindKeySheet's rule exactly, and "exactly" is the point: the tab titled
   * "Pseudonym Key" wherever it sits, else the FIRST header-bearing tab that is
   * not the pinned one, else nothing. Never the pinned tab, not even as the
   * last fallback.
   *
   * One sheet, not "every sheet that isn't the pinned one", which is where this
   * first landed. The difference only shows on a key whose applied tab is not
   * titled — an older PDF-Linker — and there it is the whole ballgame: taking
   * every non-pinned tab means a second tab whose name is not the exact string
   * below is read as applied, its rows collide with the real ones, and the
   * ambiguity guard retires both. The macro cannot have that bug, because it
   * stops at the first sheet it accepts. Neither can this now.
   */
  function appliedSheet(sheets) {
    const withHeader = (sheets || []).filter((s) => headerIndex((s && s.rows) || []) !== -1);
    for (const s of withHeader) if (fold(s && s.name) === KEY_SHEET_NAME) return s;
    for (const s of withHeader) if (!isPinnedSheet(s)) return s;
    return null;
  }

  // An operator KEEP typed into the Replacement cell — "no"/"never" (leave the
  // Real Value verbatim), "[bracketed]"/"{braced}" keep-specs. Not a pseudonym:
  // it never appeared in any export, so it reverses nothing — and the value it
  // keeps is MEANT to appear verbatim, so it must not trip the warning either.
  function isKeepCell(v) {
    const f = fold(v);
    if (f === "no" || f === "never") return true;
    const t = String(v == null ? "" : v).trim();
    return (
      (t.length > 1 && t[0] === "[" && t[t.length - 1] === "]") ||
      (t.length > 1 && t[0] === "{" && t[t.length - 1] === "}")
    );
  }

  const ALT_STATUS = "alt spelling"; // forward-only: fake belongs to the canonical row
  // Reverse-only: a one-word row PDF-Linker never fakes standing alone — a
  // word of a party's name it pruned as the papers' own prose ("Provision" of
  // "Provision Holdings, LLC"), refused as a bare name, a judge's bare surname.
  // The row is there so a composed fake reverses word by word, so it stays in
  // `pairs`. It is in the warning and every real -> fake swap too, matched
  // only where capitalised (isCapOnlyReal): "Green" yes, "green" no. It was
  // once left out of both, since PDF-Linker never faked the word alone — but
  // Claude writes a party by the bare fake surname whatever the exports did,
  // the reversal shows that as the real surname, and a real surname typed or
  // pasted back then went out unfaked and unwarned (owner, November 2026).
  const FULL_NAME_ONLY_STATUS = "full name only";
  // The case's OWN parties — the rows the key was built from, out of the
  // E-Court template ("spreadsheet") or typed in as a term — rather than a
  // name harvested from the papers. PDF-Linker's own test (pseudo-key's
  // OWN_SOURCES / OWN_CATEGORIES), which decides when a cited "X v. Y" is this
  // case's caption and is scrubbed with the rest.
  const OWN_SOURCES = new Set(["spreadsheet", "--term"]);
  const OWN_CATEGORIES = new Set(["person", "entity", "person-token", "entity-token"]);

  // A POSSESSIVE is the party's own name, not a second party — PDF-Linker's
  // own rule (its registry draws on the affix-stripped core). Every apostrophe
  // mark (APOS), because the spreadsheet exports the straight one and Word
  // writes a typographic one.
  const POSS_TAIL_RE = /['\u2018\u2019]s$/i;
  const POSS_MATCH_RE = /['\u2018\u2019][sS]$/;
  const POSS_OPT = "(?:" + APOS_CLASS + "[sS])?";

  /**
   * Key workbook → the map. `sheets` is what CUMXlsx.parseXlsx returns. Every
   * sheet carrying the header fingerprint is read, and the APPLIED ones are
   * told from the pinned tab (appliedSheet, above): a pinned party's fake
   * can't appear in text written from these exports — so it is never reversed
   * and never collides with an applied row — but its REAL name is exactly what
   * the warning exists to catch, so the row still rides along for that.
   *
   * Returns { name, rows, pairs, warn, dropped }:
   *   pairs — [{fake, real}] for display reversal, unambiguous APPLIED owners
   *   warn  — [{real, fake, pinned}] real values that must not be typed, with
   *           the stand-in to suggest instead. A real bound on BOTH tabs keeps
   *           the APPLIED fake, whatever order the sheets came in: that is the
   *           one a reader can reverse.
   */
  function parseKey(sheets, name) {
    const entries = [];
    let keeps = 0;
    const applied = appliedSheet(sheets);
    for (const sheet of sheets || []) {
      const rows = (sheet && sheet.rows) || [];
      const hi = headerIndex(rows);
      if (hi === -1) continue;
      const pinned = sheet !== applied;
      const heads = (rows[hi] || []).map(fold);
      const realCol = heads.indexOf("real value");
      const fakeCol = heads.indexOf("replacement");
      const statusCol = heads.indexOf("status");
      const occCol = heads.indexOf("occurrences");
      const srcCol = heads.indexOf("source");
      const catCol = heads.indexOf("category");
      for (let i = hi + 1; i < rows.length; i++) {
        const row = rows[i] || [];
        const real = String(row[realCol] == null ? "" : row[realCol]).trim();
        const fake = String(row[fakeCol] == null ? "" : row[fakeCol]).trim();
        if (!real || !fake) continue;
        if (isKeepCell(fake)) {
          keeps++;
          continue;
        }
        const occ = occCol !== -1 ? parseInt(row[occCol], 10) : 0;
        entries.push({
          real: real,
          fake: fake,
          alt: statusCol !== -1 && fold(row[statusCol]) === ALT_STATUS,
          lone: statusCol !== -1 && fold(row[statusCol]) === FULL_NAME_ONLY_STATUS,
          occ: isFinite(occ) && occ > 0 ? occ : 0,
          pinned: pinned,
          own: srcCol !== -1 && catCol !== -1 && OWN_SOURCES.has(fold(row[srcCol])) && OWN_CATEGORIES.has(fold(row[catCol])),
          cat: catCol !== -1 ? fold(row[catCol]) : "",
        });
      }
    }

    // A row bound in the POSSESSIVE binds the bare name too: "Zachary's ->
    // John's" means Zachary IS John, so a derived base row is added unless
    // the key already carries one. (The other direction — a bare row meeting
    // a possessive in text — needs no extra row: the matchers accept an
    // optional trailing 's and carry it across, so "Zachary -> John" already
    // turns "Zachary's" into "John's".)
    const haveReal = new Set(entries.map((e) => fold(e.real)));
    const derived = [];
    for (const e of entries) {
      if (!POSS_TAIL_RE.test(e.real)) continue;
      const baseReal = e.real.replace(POSS_TAIL_RE, "");
      const baseFake = e.fake.replace(POSS_TAIL_RE, "");
      if (!baseReal || !baseFake || haveReal.has(fold(baseReal))) continue;
      haveReal.add(fold(baseReal));
      derived.push({ real: baseReal, fake: baseFake, alt: e.alt, lone: e.lone, occ: 0, pinned: e.pinned, own: e.own, cat: e.cat });
    }
    for (const d of derived) entries.push(d);

    // Reversal: exactly one row may own each fake. Pinned rows are out of this
    // direction entirely (see appliedSheet) — their fakes are in no export, so
    // searching for one is at best wasted work and at worst retires the applied
    // row it collides with. Alt-spelling rows never own either. What is left is
    // the macro's own guard: two CANONICAL rows claiming one fake, and the
    // mapping is retired rather than restored to a coin flip.
    const byFake = new Map();
    for (const e of entries) {
      if (e.pinned) continue;
      const k = fold(e.fake);
      if (!byFake.has(k)) byFake.set(k, []);
      byFake.get(k).push(e);
    }
    const pairs = [];
    let ambiguous = 0;
    for (const group of byFake.values()) {
      const owners = group.filter((e) => !e.alt);
      // A group that is ALL synthetic promotes one row, exactly as write_key
      // does — a fake with no owner at all would reverse to nothing.
      const own = owners.length ? owners : [group[0]];
      // Ambiguous only when the REALS actually differ, which is the macro's
      // test (vbTextCompare) rather than a row count. Two rows on one fake are
      // usually the casing pair of a single name — "GARDELLA" from the caption
      // and "Gardella" from the body — and they restore identically, since the
      // swap recases from the matched text. Retiring those took the caption's
      // own parties out of the reversal, which is where a case folder's name
      // comes from and why a chat title kept its fakes.
      if (new Set(own.map((e) => fold(e.real))).size > 1) {
        ambiguous++;
        continue;
      }
      const e = own[0];
      if (fold(e.fake) === fold(e.real)) continue; // never map a value onto itself
      const pair = { fake: e.fake, real: e.real };
      // Carried so the master key's warning can leave it out too.
      if (e.lone) pair.lone = true;
      pairs.push(pair);
    }

    // The warning list: every real value the key binds, alt spellings and
    // pinned rows included — an OCR near-miss of a party's name is still that
    // party, and a party this batch never mentioned is still a name that must
    // not be typed into a chat.
    //
    // The FAKE beside it is the stand-in the cleaner offers and the chat title
    // is minted from, so a real bound on both tabs takes the APPLIED row's:
    // first-seen let workbook order decide, and where it landed on the pinned
    // tab the extension minted a title out of a fake nothing could reverse.
    const warn = [];
    const seenReal = new Map();
    for (const e of entries) {
      const k = fold(e.real);
      const at = seenReal.get(k);
      if (at === undefined) {
        seenReal.set(k, warn.length);
        const w = { real: e.real, fake: e.fake, pinned: !!e.pinned, cat: e.cat || "" };
        // Faked alone only where capitalised (FULL_NAME_ONLY_STATUS).
        if (e.lone) w.lone = true;
        warn.push(w);
        continue;
      }
      // A real some row binds without the mark is not full-name-only.
      if (warn[at].lone && !e.lone) delete warn[at].lone;
      if (warn[at].pinned && !e.pinned) {
        warn[at].fake = e.fake;
        warn[at].pinned = false;
        warn[at].cat = e.cat || "";
      }
    }

    // Which CASE this key belongs to, said in one value: the real name the
    // exports used most. Every key is named pseudonym_key.xlsx, so the
    // filename can't tell two cases apart in a list — the lead party can.
    // Off the APPLIED rows only: a pinned party is one these filings never
    // mentioned, so naming the case after it would name it after the party it
    // is least about.
    let hint = "";
    let hintOcc = -1;
    for (const e of entries) {
      if (!e.pinned && !e.alt && !isCommonReal(e.real) && e.occ > hintOcc) {
        hint = e.real;
        hintOcc = e.occ;
      }
    }

    return {
      name: name || "",
      parsed: PARSE_VERSION,
      // WHICH TAB the reversible rows came off, so the panel can say it. Every
      // case's key file is called pseudonym_key.xlsx and every one of them has
      // more than one tab in it; "which sheet did you read" was the question
      // this feature could not answer about itself for three rounds of hunting.
      sheet: (applied && trim(applied.name)) || "",
      rows: entries.length,
      pairs: pairs,
      warn: warn,
      hint: hint,
      // The fakes this case's own parties went out under — what a cited
      // caption of THIS case reads in (see ownCaption). Applied rows only:
      // a pinned fake is in no export.
      ownFakes: entries.filter((e) => e.own && !e.alt && !e.pinned).map((e) => e.fake),
      dropped: {
        keeps: keeps,
        ambiguous: ambiguous,
        pinned: entries.filter((e) => e.pinned).length,
      },
    };
  }

  // ---- what a key is CALLED -------------------------------------------------
  //
  // Every case's key file is named pseudonym_key.xlsx, so the filename can
  // never be the label: a picker listing it three times says nothing. Two
  // better answers, in order.
  //
  //   folder  the CASE FOLDER it was picked from — "23STCV12345 Smith v.
  //           Jones". This is the matter's own name, in the operator's own
  //           filing, and it is what the run is named after too (the case
  //           folder split sets both), so the key in the picker reads as the
  //           same thing as the run in the list. Set only where it is known.
  //   hint    the real value the case's exports used most, which is what tells
  //           two keys apart when nothing named the folder.
  //
  // All of it is local UI — a picker, a badge, a tab group — and none of it is
  // ever sent. The badge already shows the real names on the page it labels.
  function trim(s) {
    return String(s == null ? "" : s).trim();
  }

  function keyTitle(key) {
    const k = key || {};
    const folder = trim(k.folder);
    if (folder) return folder;
    const hint = trim(k.hint);
    const name = trim(k.name);
    if (hint && name) return hint + " — " + name;
    return hint || name || "pseudonym key";
  }

  /**
   * Whether the key button and the fakes toggle have anything to be about on
   * this page — the rule both of them are lit by, in one place because they
   * are one claim: THIS PAGE IS NOT SAYING WHAT CLAUDE.AI SAYS.
   *
   * Two things can make that true, and nothing else may:
   *
   *   AN ATTACHMENT. This conversation has a key. It is lit even with nothing
   *   matched yet, because the key is a fact about the chat rather than about
   *   what happens to be rendered in it.
   *
   *   REAL NAMES ON SCREEN. A name, a title, anything actually swapped.
   *
   * What may NOT light it is a key merely being AVAILABLE. The master key
   * stands by on every page in the browser; a blank composer that has no
   * conversation to attach a key to was lighting both buttons and naming a
   * case, while the panel one click away said "this page is not a
   * conversation". Both were true and together they were a contradiction, and
   * the button is the half people read.
   *
   * A peek or a run's hold keeps it in play with nothing on screen: both are
   * states you get OUT of with that button, and a switch that vanishes while
   * the thing it switches is still on is worse than one that stays.
   */
  function keyInPlay(st) {
    const s = st || {};
    if (s.attached) return true;
    if ((s.names || 0) > 0 || (s.titles || 0) > 0) return true;
    return !!s.paused || !!s.held;
  }

  // The same, with the size that tells a full key from a half-loaded one.
  function keyLabel(key) {
    const k = key || {};
    const rows = typeof k.rows === "number" ? k.rows : 0;
    return keyTitle(k) + " · " + rows + " row" + (rows === 1 ? "" : "s");
  }

  // Storing a key over the entry it refreshes. The ROWS are the new file's —
  // a key only ever grows — but what the FILE cannot know stays with the
  // entry: a key re-loaded from the popup a week later must not lose the case
  // folder that named it, and the same key picked from a different folder
  // takes the new one.
  //
  // The names taken out of the key by hand (unfakeKey, below) are the other
  // thing the file cannot know. pseudonym_key.xlsx still carries the row, so a
  // refresh, a re-read under a newer reader and a re-load from the case folder
  // would each bring a name the operator removed straight back — and it would
  // be faked again with nothing on screen to say why. Every loader comes
  // through here, so the removals are taken out of the fresh rows here too.
  function keepKeyFacts(prev, next) {
    if (!next) return next;
    let out = next;
    const folder = trim(next.folder) || (prev && trim(prev.folder)) || "";
    if (folder && folder !== next.folder) out = Object.assign({}, out, { folder: folder });
    // Pseudonyms marked by hand first (addPseudonym), so a name both added and
    // then removed by hand stays removed.
    for (const a of addedOf(prev)) out = addPseudonym(out, a.real, a.fake);
    for (const u of unfakedOf(prev)) out = unfakeKey(out, u.real);
    return out;
  }

  // ---- a pseudonym marked by hand -------------------------------------------
  //
  // Claude writes a party by a piece of its fake that the key has no row for:
  // "Whopper" for "Whopper Corp", the fake of Burger King. The reversal finds
  // nothing to swap, so the chat shows the fake. The owner (December 2026): "I
  // should be able to highlight a word and indicate that it is a pseudonym.
  // ... If it is part of an existing psuedonym, it should fill in
  // automatically." So a word selected in a message can be marked as a
  // pseudonym (src/pseudo-view.js), and the real name it stands for is read
  // off the fake it is a piece of (fakePartGuess): "Whopper" -> "Burger".
  //
  // The pair goes into this library entry's rows — reversed in the messages,
  // warned about and faked at the send like any other — and is kept under
  // `added`, so a re-load of the spreadsheet puts it back (keepKeyFacts) and
  // the key panel can take it out again (unaddPseudonym). A ONE-word real is
  // cap-only (`lone`), as PDF-Linker treats a word of a name: "Burger" is
  // faked, "burger" is left alone. The workbook itself is not touched.

  function addedOf(key) {
    const list = key && Array.isArray(key.added) ? key.added : [];
    return list.filter((a) => a && trim(a.real) && trim(a.fake));
  }

  // A word as the comparison reads it: folded, with the punctuation round it
  // (a comma after "Corp,", quotes, brackets) left off.
  function bareWord(w) {
    return fold(String(w == null ? "" : w).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, ""));
  }
  // A selection as a value: trimmed, the possessive off, surrounding
  // punctuation off.
  function cleanMarked(text) {
    return trim(String(text == null ? "" : text).replace(/\s+/g, " "))
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, "")
      .replace(POSS_TAIL_RE, "");
  }

  /**
   * The real names a piece of a fake stands for, best first:
   * [{ real, from: { fake, real } }]. Each fake in the key holding the
   * selected words, whole, in order, gives the real's words at the same
   * place: where the two have as many words, the same positions; otherwise
   * the leading words for a piece at the start of the fake and the trailing
   * words for one at its end ("Whopper" of "Whopper Corp" -> "Burger" of
   * "Burger King, Inc."). A piece from the middle of a fake whose real has a
   * different count of words gives nothing. Two fakes giving one real are one
   * answer.
   */
  function fakePartGuess(key, text) {
    const sel = cleanMarked(text);
    const sw = sel.split(" ").map(bareWord).filter(Boolean);
    if (!sw.length) return [];
    const out = [];
    const seen = new Map();
    for (const p of (key && key.pairs) || []) {
      if (!p || !p.fake || !p.real) continue;
      const fwRaw = trim(p.fake).split(/\s+/);
      const fw = fwRaw.map(bareWord);
      const rw = trim(p.real).split(/\s+/);
      if (fw.length <= sw.length) continue; // the whole fake is a row already
      for (let i = 0; i + sw.length <= fw.length; i++) {
        let same = true;
        for (let j = 0; j < sw.length && same; j++) same = fw[i + j] === sw[j];
        if (!same) continue;
        let words = null;
        if (fw.length === rw.length) words = rw.slice(i, i + sw.length);
        else if (i === 0) words = rw.slice(0, sw.length);
        else if (i + sw.length === fw.length) words = rw.slice(Math.max(0, rw.length - sw.length));
        if (!words || !words.length) continue;
        const real = trim(words.join(" ").replace(/[,;:]+$/, "")).replace(POSS_TAIL_RE, "");
        if (!real || fold(real) === fold(sel)) continue;
        const k = fold(real);
        if (seen.has(k)) seen.get(k).n++;
        else {
          const c = { real: real, from: { fake: p.fake, real: p.real }, n: 1 };
          seen.set(k, c);
          out.push(c);
        }
        break;
      }
    }
    out.sort((a, b) => b.n - a.n);
    return out.map((c) => ({ real: c.real, from: c.from }));
  }

  /**
   * Whether `text` can be marked as a pseudonym in `key`, and why not:
   *   { ok: true, fake }  |  { ok: false, why: "empty" | "known" | "real" | "master" }
   * "known": the key already reverses it; "real": it is one of the key's real
   * names, which would be faked onto itself.
   */
  function markablePseudonym(key, text) {
    if (!key || key.master) return { ok: false, why: "master" };
    const fake = cleanMarked(text);
    if (!fake || fake.length > 120) return { ok: false, why: "empty" };
    const f = fold(fake);
    if (((key.pairs || []).some((p) => p && fold(p.fake) === f))) return { ok: false, why: "known", fake: fake };
    if (warnRowsOf(key).some((w) => w && fold(w.real) === f)) return { ok: false, why: "real", fake: fake };
    return { ok: true, fake: fake };
  }

  /**
   * `key` with `fake` -> `real` added by hand: a reversal row, a warning row
   * for the real (unless the key warns about it already), and the pair kept
   * under `added`. The same key back where it cannot be added (see
   * markablePseudonym), or where `real` and `fake` are one value.
   */
  function addPseudonym(key, real, fake) {
    const r = cleanMarked(real);
    const f = cleanMarked(fake);
    if (!r || !f || fold(r) === fold(f)) return key;
    const list = addedOf(key);
    const recorded = list.some((a) => fold(a.fake) === fold(f));
    const can = markablePseudonym(key, f);
    if (!can.ok) {
      // Already in the rows (a re-application): only the record to keep.
      if (can.why === "known" && !recorded && (key.pairs || []).some((p) => p && fold(p.fake) === fold(f) && fold(p.real) === fold(r)))
        return Object.assign({}, key, { added: list.concat([{ real: r, fake: f }]) });
      return key;
    }
    const lone = !/\s/.test(r);
    const pair = { fake: f, real: r, byHand: true };
    if (lone) pair.lone = true;
    const out = Object.assign({}, key, {
      pairs: (key.pairs || []).concat([pair]),
      added: recorded ? list : list.concat([{ real: r, fake: f }]),
    });
    if (!(key.warn || []).some((w) => w && fold(w.real) === fold(r))) {
      const w = { real: r, fake: f, pinned: false, cat: "", byHand: true };
      if (lone) w.lone = true;
      out.warn = (key.warn || []).concat([w]);
    }
    return out;
  }

  /** `key` with the pseudonym `fake` marked by hand taken out again. */
  function unaddPseudonym(key, fake) {
    const list = addedOf(key);
    const f = fold(fake);
    const at = list.findIndex((a) => fold(a.fake) === f);
    if (!key || at === -1) return key;
    const a = list[at];
    const out = Object.assign({}, key, {
      pairs: (key.pairs || []).filter((p) => !(p && p.byHand && fold(p.fake) === f)),
      warn: (key.warn || []).filter((w) => !(w && w.byHand && fold(w.real) === fold(a.real) && fold(w.fake) === f)),
    });
    const rest = list.filter((x, i) => i !== at);
    if (rest.length) out.added = rest;
    else delete out.added;
    return out;
  }

  /** The pseudonyms marked by hand in `key`: [{ real, fake }]. */
  function addedPseudonyms(key) {
    return addedOf(key).map((a) => ({ real: trim(a.real), fake: trim(a.fake) }));
  }

  // ---- a name taken out of the key by hand ----------------------------------
  //
  // PDF-Linker sometimes fakes a phrase that is nobody's name — "Case
  // Management Conference" bound to a pseudonym — and from then on every
  // draft that says it is faked at the send. The text reader answers that with
  // a keep; here it is the composer's right-click, "Remove from the key". The
  // rows binding that real value come out of this library entry: no warning,
  // no typeahead, no fake at the send, no cleaner swap and no reversal of its
  // fake in the messages. They are kept on the entry under `unfaked`, so the
  // key panel can put them back (refakeKey) and so a re-load of the same
  // spreadsheet takes them out again (keepKeyFacts). The workbook itself is
  // not touched: the download hands back the file that was loaded.
  //
  // A row matches when its real value IS the one removed, folded (case,
  // spacing, quote marks), or is its possessive — "Case Management
  // Conference's" goes with it, the way a possessive is the same party
  // everywhere else in this module. Nothing longer that merely contains it.

  function unfakedOf(key) {
    const list = key && Array.isArray(key.unfaked) ? key.unfaked : [];
    return list.filter((u) => u && trim(u.real));
  }

  function sameRealOrPossessive(removed, value) {
    const f = fold(removed);
    const v = String(value == null ? "" : value);
    return !!f && (fold(v) === f || fold(v.replace(POSS_TAIL_RE, "")) === f);
  }

  /**
   * `key` with every row binding `real` taken out and recorded under
   * `unfaked`. The same key back where there is nothing to take out and
   * nothing to record — and for the master key, which is distilled from many
   * cases and is not a thing a name can be removed from.
   */
  function unfakeKey(key, real) {
    const r = trim(real);
    if (!key || key.master || !r) return key;
    const hit = (v) => sameRealOrPossessive(r, v);
    const warn = key.warn || [];
    const pairs = key.pairs || [];
    const own = key.ownFakes || [];
    const gone = {
      warn: warn.filter((w) => w && hit(w.real)),
      pairs: pairs.filter((p) => p && hit(p.real)),
    };
    const goneFakes = new Set(gone.pairs.map((p) => fold(p.fake)));
    gone.ownFakes = own.filter((f) => goneFakes.has(fold(f)));
    const list = unfakedOf(key);
    const at = list.findIndex((u) => fold(u.real) === fold(r));
    // Nothing left to take out: the same key, already recorded or never bound.
    if (!gone.warn.length && !gone.pairs.length) return key;
    const prev = at !== -1 ? list[at] : null;
    // What a re-application finds is added to what the first one took, so a
    // refresh that re-read the same rows does not lose the ones to restore.
    const merge = (a, b, k) => {
      const out = (a || []).slice();
      const seen = new Set(out.map(k));
      for (const x of b) if (!seen.has(k(x))) out.push(x);
      return out;
    };
    const rowK = (x) => fold(x.real) + ">" + fold(x.fake);
    const entry = {
      real: (prev && prev.real) || r,
      warn: merge(prev && prev.warn, gone.warn, rowK),
      pairs: merge(prev && prev.pairs, gone.pairs, rowK),
      ownFakes: merge(prev && prev.ownFakes, gone.ownFakes, fold),
    };
    const out = Object.assign({}, key, {
      warn: warn.filter((w) => !(w && hit(w.real))),
      pairs: pairs.filter((p) => !(p && hit(p.real))),
      unfaked: list.filter((u, i) => i !== at).concat([entry]),
    });
    if (key.ownFakes) out.ownFakes = own.filter((f) => !goneFakes.has(fold(f)));
    // The case named after a phrase that is not a party would be a picker
    // naming the case by its boilerplate.
    if (key.hint && hit(key.hint)) {
      entry.hint = key.hint;
      out.hint = "";
    } else if (prev && prev.hint) entry.hint = prev.hint;
    return out;
  }

  /** `key` with `real` put back: the rows unfakeKey took, restored. */
  function refakeKey(key, real) {
    if (!key) return key;
    const list = unfakedOf(key);
    const at = list.findIndex((u) => fold(u.real) === fold(real));
    if (at === -1) return key;
    const u = list[at];
    const rowK = (x) => fold(x && x.real) + ">" + fold(x && x.fake);
    const add = (have, back, k) => {
      const out = (have || []).slice();
      const seen = new Set(out.map(k));
      for (const x of back || []) if (x && !seen.has(k(x))) out.push(x);
      return out;
    };
    const out = Object.assign({}, key, {
      warn: add(key.warn, u.warn, rowK),
      pairs: add(key.pairs, u.pairs, rowK),
    });
    if (key.ownFakes || (u.ownFakes && u.ownFakes.length)) out.ownFakes = add(key.ownFakes, u.ownFakes, fold);
    if (u.hint && !trim(key.hint)) out.hint = u.hint;
    const rest = list.filter((x, i) => i !== at);
    if (rest.length) out.unfaked = rest;
    else delete out.unfaked;
    return out;
  }

  /** The real values removed from `key` by hand, as they were removed. */
  function unfakedNames(key) {
    return unfakedOf(key).map((u) => trim(u.real));
  }

  /**
   * Whether any library entry's removals differ between two copies of the
   * library — the worker's cue to re-distil the master key, whose cases are
   * otherwise refreshed only when a key is LOADED (savedAt), which removing a
   * name is not.
   */
  function unfakedChanged(before, after) {
    const sig = (k) =>
      unfakedOf(k).map((u) => fold(u.real)).sort().join("\u0000") + "\u0001" +
      addedOf(k).map((a) => fold(a.fake) + ">" + fold(a.real)).sort().join("\u0000");
    const a = before || {};
    const b = after || {};
    for (const id of Object.keys(b)) if (a[id] && sig(a[id]) !== sig(b[id])) return true;
    return false;
  }

  /**
   * The key's real value behind a fake as Claude wrote it in a message — what
   * a right-click on a translated name in the chat removes from the key. The
   * displayed text is cased and quoted from the message, so the key's own
   * spelling is answered instead, with any possessive left off ("Quillfeather
   * Assembly's" answers "Case Management Conference", which takes the
   * possessive row with it). "" where the key does not bind that fake.
   */
  function realForFake(compiled, fake) {
    if (!compiled || !compiled.map) return "";
    const m = String(fake == null ? "" : fake);
    let mapped = compiled.map.get(fold(m));
    if (mapped == null && POSS_MATCH_RE.test(m)) mapped = compiled.map.get(fold(m.replace(POSS_MATCH_RE, "")));
    return mapped == null ? "" : trim(String(mapped).replace(POSS_TAIL_RE, ""));
  }

  // ---- one occurrence in the draft, sent as typed ---------------------------
  //
  // The composer's right-click "Send this one as typed": that occurrence of a
  // real name goes to Claude as written — not faked at the send, not marked,
  // not warned about and not held — and every other occurrence of the same
  // name is treated as before. An occurrence is a span of the draft's text;
  // the draft moves under it as you type, so each spot is carried across
  // every edit (shiftSpots) and dropped the moment the edit touches it, or
  // the text standing there is no longer the name that was kept.

  /**
   * `spots` ({ start, end, matched }) carried from `prev` to `next`: the one
   * edit between them is found as the common head and tail, a spot wholly
   * before it stays, one wholly after it moves by the edit's length, and one
   * the edit overlaps is dropped. A spot whose text no longer reads as what
   * was kept is dropped too.
   */
  function shiftSpots(prev, next, spots) {
    const a0 = String(prev == null ? "" : prev);
    const b0 = String(next == null ? "" : next);
    const list = spots || [];
    if (!list.length) return [];
    let out = list;
    if (a0 !== b0) {
      const max = Math.min(a0.length, b0.length);
      let head = 0;
      while (head < max && a0.charCodeAt(head) === b0.charCodeAt(head)) head++;
      let tail = 0;
      while (tail < max - head && a0.charCodeAt(a0.length - 1 - tail) === b0.charCodeAt(b0.length - 1 - tail)) tail++;
      const oldEnd = a0.length - tail;
      const delta = b0.length - a0.length;
      out = [];
      for (const s of list) {
        if (s.end <= head) out.push(s);
        else if (s.start >= oldEnd) out.push(Object.assign({}, s, { start: s.start + delta, end: s.end + delta }));
      }
    }
    return out.filter((s) => s.start >= 0 && s.end <= b0.length && fold(b0.slice(s.start, s.end)) === fold(s.matched));
  }

  /**
   * `text` with every spot blanked to spaces (line breaks kept), the same
   * length, so a matcher run over it finds every real name except the kept
   * occurrences and its offsets still point into `text`.
   */
  function maskSpots(text, spots) {
    const t = String(text == null ? "" : text);
    if (!spots || !spots.length) return t;
    const chars = t.split("");
    for (const s of spots) {
      for (let i = Math.max(0, s.start); i < Math.min(chars.length, s.end); i++) {
        if (chars[i] !== "\n") chars[i] = " ";
      }
    }
    return chars.join("");
  }

  /** The span (draftSpans) the offset `at` falls in, or null. */
  function spanAtOffset(spans, at) {
    for (const sp of spans || []) if (sp && at >= sp.start && at <= sp.end) return sp;
    return null;
  }

  /** Whether `spots` holds the occurrence `span` — the same start and end. */
  function isSpotKept(spots, span) {
    return !!span && (spots || []).some((s) => s.start === span.start && s.end === span.end);
  }

  // ---- which keys a picker offers ------------------------------------------
  //
  // The library never evicts: every case's key you have ever loaded is still in
  // it, and after a year of matters a dropdown of them is a list you scroll
  // rather than a list you choose from. A picker offers the last few, and the
  // rest are one file-pick away from being the last few again.
  //
  // Reading an old case back does not need this at all — that is what the
  // master key is for (src/masterkey.js keeps every case in title form).
  // This is only about ATTACHING, which is a thing you do to the matter
  // in front of you.
  const RECENT_KEYS = 3;

  function savedAtOf(key) {
    const t = key && key.savedAt;
    return typeof t === "number" && isFinite(t) ? t : 0;
  }

  /**
   * The ids a picker should offer, newest first.
   *
   * `opts.keep` is the id already chosen — the key attached to this chat, or
   * the one on this run. It is ALWAYS offered, whatever its age: a select that
   * cannot represent its own current value does not merely look wrong, it
   * silently resets to something else the moment anything reads it back (the
   * run editor already had to guard against exactly that: "the stored key is
   * gone; don't pretend"). Where it is not among the recent ones it takes the
   * place of the oldest that is, so the list stays the length it promises.
   *
   * `opts.max` overrides RECENT_KEYS. Keys with no savedAt — stored before the
   * loaders wrote one — sort last, and are ordered by name among themselves so
   * the list does not shuffle between renders.
   */
  function recentKeys(keys, opts) {
    const lib = keys || {};
    const o = opts || {};
    const max = typeof o.max === "number" && o.max > 0 ? Math.floor(o.max) : RECENT_KEYS;
    const ids = Object.keys(lib).filter((id) => lib[id]);
    ids.sort(
      (a, b) =>
        savedAtOf(lib[b]) - savedAtOf(lib[a]) ||
        fold(keyTitle(lib[a])).localeCompare(fold(keyTitle(lib[b])))
    );
    const out = ids.slice(0, max);
    const keep = trim(o.keep);
    if (keep && lib[keep] && out.indexOf(keep) === -1) {
      if (out.length >= max) out[out.length - 1] = keep;
      else out.push(keep);
    }
    return out;
  }

  /** How many the picker is not showing — said out loud, never just dropped. */
  function hiddenKeyCount(keys, shown) {
    const all = Object.keys(keys || {}).length;
    const n = (shown || []).length;
    return Math.max(0, all - n);
  }

  // ---- the key library's identity ------------------------------------------
  //
  // Keys are CASE-specific, and every case's key file is named
  // pseudonym_key.xlsx — so a filename can never be the library id, or
  // loading the second case's key would silently replace the first and every
  // chat attached to it would translate with the wrong case. Identity comes
  // from CONTENT instead.

  // The pairs a name removed by hand took out count too (unfakeKey): the
  // spreadsheet still binds them, and a re-load of it has to find its entry.
  function pairSet(key) {
    const pairs = ((key && key.pairs) || []).slice();
    for (const u of unfakedOf(key)) for (const p of u.pairs || []) if (p) pairs.push(p);
    return pairs.map((p) => fold(p.real) + ">" + fold(p.fake));
  }

  /** A short content signature over the reversal pairs (FNV-1a, order-free). */
  function keySignature(key) {
    const pairs = pairSet(key).sort();
    let h = 2166136261;
    for (const s of pairs) {
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      h ^= 10;
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  /**
   * Are these the SAME CASE's key — one perhaps refreshed by a re-run that
   * added rows? A re-run only ever grows a key and never moves a binding, so
   * the older key's pairs survive into the newer one nearly whole; two
   * different cases share at most incidental bindings (a common attorney).
   * Same case = most of the smaller key's bindings appear in the other, with
   * a floor so two tiny keys can't coincide their way in.
   */
  function sameCaseKey(a, b) {
    const A = new Set(pairSet(a));
    const B = pairSet(b);
    if (!A.size || !B.length) return false;
    let shared = 0;
    for (const s of B) if (A.has(s)) shared++;
    return shared >= Math.max(3, Math.ceil(Math.min(A.size, B.length) * 0.6));
  }

  /**
   * Where a freshly parsed key goes in the stored library: onto the entry
   * that is the same case's key (a refresh — the id survives, so every chat
   * and run attached to it follows onto the new rows), else under a new id
   * of its own, filename + content signature, so two cases' identically
   * named files never collide.
   */
  function libraryIdFor(keys, key) {
    for (const id of Object.keys(keys || {})) {
      if (sameCaseKey(keys[id], key)) return { id: id, refreshed: true };
    }
    return { id: fold(key && key.name) + "#" + keySignature(key), refreshed: false };
  }

  // ---- matching -------------------------------------------------------------

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // One value as a pattern: escaped, a space matching any whitespace run, and
  // each quote mark matching any mark of its kind (see foldQuotes).
  function valuePattern(v) {
    return escapeRe(v)
      .replace(/ /g, "\\s+")
      .replace(/['\u2018\u2019"\u201C\u201D]/g, (c) => (APOS.indexOf(c) !== -1 ? APOS_CLASS : DQUOTE_CLASS));
  }

  // One alternation, longest value first (the regex engine tries alternatives
  // in order, so the full name beats its own surname token). Values match
  // across a line wrap: a literal space in the value matches any whitespace
  // run. Boundaries are alphanumeric lookarounds rather than \b, because a
  // fake can end in a digit ("Deverell5") or hold an @ ("quenby3@postbox9.org")
  // and \b would misplace the edge.
  function buildMatcher(values) {
    const sorted = values
      .filter((v) => v)
      .slice()
      .sort((a, b) => b.length - a.length);
    if (!sorted.length) return null;
    // A value not already possessive also matches its own possessive —
    // "John" matches "John's" — and the lookup carries the suffix across.
    const alts = sorted.map((v) => valuePattern(v) + (POSS_TAIL_RE.test(v) ? "" : POSS_OPT)).join("|");
    return new RegExp("(?<![A-Za-z0-9_])(?:" + alts + ")(?![A-Za-z0-9_])", "gi");
  }

  /**
   * The shape a name is written in, read off the text that stands there:
   *   upper  SHOUTED, the whole thing        (a caption, a heading)
   *   lower  quiet, the whole thing          (a slug, a lowercased list)
   *   title  ordinary text — anything else   (prose: "John Doe", but also
   *          "McDonald", "Zenith Holdings, LLC", "Bank of Zenith")
   * `none` is a value with no letters at all (a case number, a phone number).
   *
   * There is no shape that means "keep the replacement as the key stores it":
   * text with capitals of its own inside it is still ordinary text, and the
   * name that replaces it reads as ordinary text too. That was once a fourth
   * shape, and every fake with an internal capital, an "LLC" or an "of" in it
   * put the key's shouted caption spelling into the middle of a sentence.
   */
  function caseShape(s) {
    // A trailing 's is read past: "JOHN DOE's" is still a shout.
    const t = String(s == null ? "" : s).replace(POSS_TAIL_RE, "");
    if (!/\p{L}/u.test(t)) return "none";
    // A caption shouts "McALLISTER" with the c of its Mc/Mac still small; the
    // capitals after it are what say the name is shouted.
    if (t.replace(/\bMa?c(?=[A-Z]{2})/g, (p) => p.toUpperCase()) === t.toUpperCase()) return "upper";
    if (t === t.toLowerCase()) return "lower";
    return "title";
  }

  // Abbreviations a title pass must not take the capitals off — and ONLY these.
  // Every other word of a shouted name is titled, however short: a guess that
  // read any one- or two-letter word, or any short word with no vowel, as an
  // abbreviation kept PC and LLC but also left the NAMES Ed, Ly and Ng shouted
  // in the middle of a sentence ("ED Smith", "LY NG"). A single letter needs no
  // entry: titled, it is a capital anyway.
  //
  // The same list is kept in My-Macros (DeAnonymize.bas, IsKeptAbbrev) so Word
  // and the browser case a name the same way; change both together. It can
  // grow, and a miss costs one wrongly-titled abbreviation ("Abc"). A word that
  // is also a common name stays off it (Ada, Edd).
  const KEEP_UPPER = new Set(
    (
      // Entity forms and professional suffixes.
      "llc llp lp lllp pllc plc pc pa ltd inc na dba aka fka nka hoa esq cpa md dds dmd dvm rn jd usa us " +
      // Companies known by their letters.
      "ibm aol pnc bmw cvs ups hsbc " +
      // Agencies and the like, which do turn up as real values in a caption.
      "irs dmv fbi cia epa doj dhs faa atf dea sec fda fcc ftc osha ssa nlrb eeoc crd dfeh cdcr chp lapd lasd lausd dcfs ucla usc " +
      // Generational suffixes — "JOHN SMITH III" is John Smith III, not Iii.
      // VI and XI are left out: Vi and Xi are names.
      "ii iii iv vii viii ix"
    ).split(" ")
  );

  function looksAbbrev(word) {
    const letters = word.replace(/[^\p{L}]/gu, "");
    return !!letters && KEEP_UPPER.has(letters.toLowerCase());
  }

  // A word for casing purposes: letters, with an apostrophe INSIDE the word
  // rather than ending it — "O'Brien" and "Coderre's" are each one word, so
  // titling can't produce "O'BRien" or "Coderre'S". Letters are any script's:
  // an ASCII-only class split "JOSÉ" at the É and wrote "JosÉ".
  const WORD_RE = /\p{L}+(?:['\u2018\u2019]\p{L}+)*/gu;

  // A shouted word that keeps a small letter in its prefix, the way a caption
  // writes "McALLISTER", "MacDONALD" or "DeMARCO": the prefix as written, then
  // the shouted rest.
  const PREFIX_SHOUT_RE = /^(\p{Lu}\p{Ll}{1,2})(\p{Lu}{2,})$/u;

  // Shouted: all capitals ("SMITH"), or capitals after a cased prefix
  // ("McALLISTER"). "McDonald", "OneWest" and "Jr" are not.
  function isShoutedWord(w) {
    if (w === w.toUpperCase()) return w !== w.toLowerCase();
    return PREFIX_SHOUT_RE.test(w);
  }

  // The small words a title pass leaves small after the first word — "BANK OF
  // AMERICA" reads "Bank of America", not "Bank Of America".
  const SMALL_WORDS = new Set("of and the for in on at to by or".split(" "));

  // One word of a value that has a single case throughout (see applyCase).
  function titleWord(w, first) {
    if (!first && SMALL_WORDS.has(w.toLowerCase())) return w.toLowerCase();
    // In an all-caps value there is nothing to read, so the guess is made:
    // an abbreviation keeps its capitals and everything else is titled.
    if (w === w.toUpperCase() && looksAbbrev(w)) return w;
    // "MCDONALD" is McDonald: a Mc name capitalises after the prefix. (Not
    // Mac, which is as often Mack, Macy or Machado.)
    if (/^mc[a-z]{2}/i.test(w)) return "Mc" + w.charAt(2).toUpperCase() + w.slice(3).toLowerCase();
    const p = w.match(PREFIX_SHOUT_RE);
    if (p) return p[1] + p[2].charAt(0) + p[2].slice(1).toLowerCase();
    const out = w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    // "O'BRIEN" is O'Brien and "D'ANGELO" D'Angelo: one letter and an
    // apostrophe is a prefix, and the name after it is capitalised too. (A
    // possessive's 's is one letter AFTER the mark, so "SMITH'S" is untouched.)
    return out.replace(/^(\p{L}['‘’])(\p{L})(?=\p{L})/u, (m, a, b) => a + b.toUpperCase());
  }

  // A value in both cases that is nonetheless a caption's spelling: most of its
  // capitalised words are shouted. "JOHN SMITH, Jr.", "CHRISTOPHER McALLISTER",
  // "JOHN SMITH, an individual". An abbreviation is no evidence either way
  // (prose writes "IBM" too), and neither is a lowercase word.
  function mostlyShouted(core) {
    let shouted = 0;
    let prose = 0;
    for (const w of core.match(WORD_RE) || []) {
      if (w === w.toLowerCase()) continue;
      if (!isShoutedWord(w)) prose++;
      // An initial or an abbreviation is in capitals in prose too: no evidence.
      else if (!(w === w.toUpperCase() && (w.length <= 2 || looksAbbrev(w)))) shouted++;
    }
    return shouted > prose;
  }

  /**
   * Write `value` in `shape`. Shouting and quieting are the whole string;
   * titling puts a name into ordinary prose, and it genuinely re-cases — a
   * name the key stores as "ZACHARY CODERRE" reads "Zachary Coderre" where the
   * text is ordinary prose, which is the point of the whole exercise.
   *
   * A value with BOTH cases in it — "McDonald", "Cross River Bank, LLC",
   * "Bank of America" — is already written the way prose writes it, so titling
   * leaves it exactly as it is. Only a value in one case throughout (shouted or
   * quiet) is re-cased, word by word, with its small words kept small and —
   * where it was shouted — its abbreviations kept in capitals.
   *
   * The exception is a caption's spelling with a small letter or two in it —
   * "JOHN SMITH, Jr.", "CHRISTOPHER McALLISTER", "JOHN SMITH, an individual".
   * One small letter used to be enough to read the whole value as prose, and
   * the shouted name went into the sentence as the key stores it. Where most of
   * its capitalised words are shouted (mostlyShouted), the shouted words are
   * titled and the rest are left as written.
   */
  function applyCase(shape, value) {
    const v = String(value == null ? "" : value);
    if (shape === "upper") return v.toUpperCase();
    if (shape === "lower") return v.toLowerCase();
    if (shape === "title") {
      // A possessive row's "CODERRE's" is not a value in both cases.
      const core = v.replace(POSS_TAIL_RE, "");
      if (core !== core.toUpperCase() && core !== core.toLowerCase()) {
        if (!mostlyShouted(core)) return v;
        let first = true;
        return v.replace(WORD_RE, (w) => {
          const out = isShoutedWord(w) ? titleWord(w, first) : w;
          first = false;
          return out;
        });
      }
      let first = true;
      return v.replace(WORD_RE, (w) => {
        const out = titleWord(w, first);
        first = false;
        return out;
      });
    }
    return v;
  }

  /**
   * The replacement in the matched text's own voice.
   *
   * THE FAKE'S CASE WINS. The key's own spelling of the real value is how it
   * was typed into a spreadsheet, not how it should read here: a caption's
   * "ZACHARY CODERRE" belongs in a sentence as "Zachary Coderre", and the
   * fake standing in ordinary prose is what says so. So the shape is read off
   * the matched text and written onto the replacement, every time — including
   * when the fake has capitals of its own ("McAllister", "Zenith Holdings,
   * LLC"), which is still prose and never a reason to fall back on the key.
   *
   * And a word the replacement SHARES with the text is spelled exactly as the
   * text spells it, whatever the shape would have made of it: "SILVERGATE.,
   * Inc." for "U.S.A., INC." reads "U.S.A., Inc.", because the text has
   * already said how it writes "Inc".
   */
  function mirrorCase(sample, value) {
    return sharedWords(sample, applyCase(caseShape(sample), value));
  }

  // Every word of `out` that also stands in `sample` (case- and quote-blind)
  // takes the sample's spelling of it. A trailing 's on the sample is not part
  // of its last word.
  function sharedWords(sample, out) {
    const spelled = new Map();
    for (const w of String(sample == null ? "" : sample).replace(POSS_TAIL_RE, "").match(WORD_RE) || []) {
      const k = fold(w);
      if (!spelled.has(k)) spelled.set(k, w);
    }
    if (!spelled.size) return out;
    return out.replace(WORD_RE, (w) => (spelled.has(fold(w)) ? spelled.get(fold(w)) : w));
  }

  /**
   * The replacement with the KEY'S stray shouts taken out, before mirrorCase.
   *
   * PDF-Linker cases each word of a fake like the real word it stands for, so
   * an acronym's fake is in capitals too: "ABC Supply Company" goes out as
   * "TRUENORTH Hartland Company". A key pairing a word in prose case with a
   * SHOUTED one — "Meadowgate Cobalt Company" for "ACME Cobalt Company" — is
   * therefore a spreadsheet's typo, not a name's spelling, and applyCase,
   * which keeps a mixed value as written, put "ACME" into every sentence
   * "Meadowgate" stood in. So where the text is ordinary prose and the key's
   * own spelling (`keyText`, the side that was searched for), the value and
   * the matched text line up word for word, a value word in capitals whose
   * counterparts in the key and the text are not is titled (titleWord, which
   * keeps a listed abbreviation). Any other shape is returned untouched.
   */
  function keyCase(value, keyText, matched) {
    const v = String(value == null ? "" : value);
    if (!keyText || caseShape(matched) !== "title") return v;
    // A value in one case throughout, or a caption's spelling (mostlyShouted),
    // is applyCase's to title whole.
    const core = v.replace(POSS_TAIL_RE, "");
    if (core === core.toUpperCase() || core === core.toLowerCase() || mostlyShouted(core)) return v;
    const chunks = v.split(/(\s+)/);
    const ks = String(keyText).trim().split(/\s+/);
    const ms = String(matched).trim().split(/\s+/);
    const words = Math.ceil(chunks.length / 2);
    if (words < 2 || words !== ks.length || words !== ms.length) return v;
    return chunks
      .map((chunk, i) => {
        if (i % 2 || isShoutedChunk(ks[i / 2]) || isShoutedChunk(ms[i / 2])) return chunk;
        // Under four letters it is a label or a code ("DOB", "SSN"), whose fake
        // an older PDF-Linker drew from the pool in title case: kept.
        return chunk.replace(WORD_RE, (w) => (w.length >= 4 && isShoutedChunk(w) ? titleWord(w, true) : w));
      })
      .join("");
  }

  // Two or more letters, every one a capital.
  function isShoutedChunk(c) {
    const letters = String(c || "").replace(POSS_TAIL_RE, "").replace(/[^\p{L}]/gu, "");
    return letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
  }

  /** Reversal matcher: translate() swaps every fake for its real value. */
  function compile(key) {
    const pairs = (key && key.pairs) || [];
    const map = new Map(pairs.map((p) => [fold(p.fake), p.real]));
    // The fake as the key spells it, which keyCase reads.
    const spell = new Map(pairs.map((p) => [fold(p.fake), p.fake]));
    const rx = buildMatcher(pairs.map((p) => p.fake));
    return { rx: rx, map: map, spell: spell, own: ownWordsOf(key && key.ownFakes) };
  }

  /**
   * Display translation. Single pass — replaced text is never re-scanned, so
   * a real value that happens to contain another row's fake word stays what
   * the document says. Returns { text, count, kept, spans } — `spans` is
   * [start, end, fake] per swap, in the RETURNED text, which is where the
   * marks are painted (src/pseudomark.js).
   *
   * EVERY fake is swapped wherever it stands, a case name in a citation
   * included — messages, titles and the cleaner alike. Messages used to hold
   * a fake inside a citation's case name (`opts.citations`, `kept`); see
   * "case names in citations" below for why that went.
   */
  function translate(compiled, text) {
    if (!compiled || !compiled.rx || !text) return { text: text, count: 0, kept: 0, spans: [] };
    let count = 0;
    const kept = 0; // nothing is held any more; the field stays for its readers
    const marks = [];
    let shift = 0; // how far the output has run ahead of the input so far
    const out = text.replace(compiled.rx, (m, offset) => {
      let lookup = fold(m);
      let mapped = compiled.map.get(lookup);
      let suffix = "";
      const mp = m.match(POSS_MATCH_RE);
      if (mapped == null) {
        // A possessive of a bare value: swap the name, keep the 's as typed.
        if (mp) {
          lookup = fold(m.slice(0, -mp[0].length));
          mapped = compiled.map.get(lookup);
          if (mapped != null) suffix = mp[0];
        }
      } else if (mp && POSS_TAIL_RE.test(mapped)) {
        // A possessive ROW ("ZACHARY CODERRE's" -> "John Doe's") goes the same
        // way as a bare name with an 's: the name is cased from the text and
        // the 's is the text's own, not the key's.
        mapped = mapped.replace(POSS_TAIL_RE, "");
        suffix = mp[0];
      }
      if (mapped == null) return m;
      // A cap-only real (see isCapOnlyReal) leaves a lower-case word alone.
      if (compiled.cap && compiled.cap.has(lookup) && lowerLed(m)) return m;
      count++;
      const at = offset + shift;
      // The possessive is left off the shape reading — "QUENBY'S" is shouted,
      // "Quenby's" is ordinary prose — and it is cased separately from the
      // name, so a shouted caption gets "CODERRE'S" and a sentence
      // "Coderre's" rather than "Coderre'S".
      const shape = caseShape(suffix ? m.slice(0, -suffix.length) : m);
      // Quote marks follow the text the same way case does: the whole match,
      // possessive included, says which marks the text writes.
      const core = suffix ? m.slice(0, -suffix.length) : m;
      const keyText = compiled.spell ? compiled.spell.get(lookup) : "";
      const to = mirrorQuotes(m, mirrorCase(core, keyCase(mapped, keyText, core))) + casedSuffix(shape, suffix, keyText);
      marks.push([at, at + to.length, m]);
      shift += to.length - m.length;
      return to;
    });
    return { text: out, count: count, kept: kept, spans: marks };
  }

  // ---- case names in citations ----------------------------------------------
  //
  // THE WAY BACK holds nothing (the owner, November 2026: "Every real value
  // should be shown highlighted where the fake value actually is"). The
  // message display used to leave a fake standing inside a case name — an
  // italic run of case-name length, or a name before a citation's tail — on
  // the theory that a case Claude cites is a published case, whose party can
  // share a word with a fake. But PDF-Linker fakes inside case names: both
  // parties of a trial-court case, this case's own prior appeal and its short
  // cite, a party beside a docket, a writ's real party in interest. Claude
  // reads those in the fakes and writes them back in the fakes, italicised
  // like any case name, and each stood on the page as a stand-in with nothing
  // over it. A shape test here cannot tell the two apart; the key can only
  // say what was faked, and what was faked is shown. What is given up: a
  // published party that IS one of the key's fakes reads as the real party,
  // marked like every other swap. PDF-Linker keeps the authorities its folder
  // cites out of its fake pools, and Word's DeAnonymize has always reversed
  // the same word the same way.
  //
  // THE WAY OUT still reads citations (citationSpans, below): a real name
  // typed in the composer inside a case name of a citation is a published
  // party and is not faked at the send (sendSwaps).

  // "Cal.4th", "Cal.App.5th", "F.3d", "F. Supp. 2d", "U.S.", "S.Ct.", "WL".
  const REPORTER = "(?:[A-Z][A-Za-z]*\\.|[A-Z]{2,}\\b)(?:\\s?(?:[A-Z][A-Za-z]*\\.|\\d+(?:st|nd|rd|th|d)\\b))*";
  const YEAR_PAREN = "\\([^()\\n]{0,60}?\\b(?:1[6-9]|20)\\d\\d\\b[^()\\n]{0,60}\\)";
  const VOLUME = "(?:\\d+|_{2,})";
  // Each tail, and whether the name before it must show a case name's shape
  // ("v.", "In re", "Estate of"…) to count — a bare volume-and-reporter after
  // a comma is too loose to trust alone; the rest are not.
  const CITATION_TAILS = [
    // A writ's real party in interest, in its own parentheses before the
    // year — "Smith v. Superior Court (Doe) (2010)" — is part of the name.
    { re: new RegExp("\\s*(\\([^()\\d\\n]{1,80}\\))?\\s*" + YEAR_PAREN + "\\s*" + VOLUME + "\\s+" + REPORTER, "g"), shaped: false },
    { re: /,\s*supra\b/g, shaped: false },
    { re: new RegExp(",\\s*" + VOLUME + "\\s+" + REPORTER + "\\s+at\\s+pp?\\.", "g"), shaped: false },
    { re: new RegExp(",\\s*\\d+\\s+" + REPORTER + "\\s+\\d+", "g"), shaped: true },
  ];
  // A parenthetical straight after a citation's page — "(Smith)", the short
  // name it defines, or "(conc. opn. of Liu, J.)" — is the citation's too.
  const CITATION_PAREN_RE = new RegExp(
    YEAR_PAREN + "\\s*" + VOLUME + "\\s+" + REPORTER + "\\s+" + VOLUME +
      "(?:,\\s*\\d+(?:[-\u2013]\\d+)?)?\\s*\\(([^()\\n]{1,80})\\)",
    "g"
  );
  const CASE_SHAPE_RE =
    /\bvs?\.(?=\s)|\bIn re\b|\bEx parte\b|\b(?:Estate|Marriage|Conservatorship|Guardianship|Adoption)\s+of\b/;

  // Lowercase words a case name carries: "v.", "ex rel.", "In re", "Estate of".
  // Not "in", "on", "under": those are the sentence the name stands in.
  const NAME_CONNECTORS = new Set(
    "v. vs. v ex rel. re of the and & for et al. de del della di du da la le van von der den y".split(" ")
  );
  // A word ending in a period that is an abbreviation inside a name, not the
  // end of a sentence before one. Two letters (Co., Cf., Jr.) and dotted words
  // (U.S., L.A.) need no list; three need one, since "Doe." and "Lee." end
  // sentences.
  const NAME_ABBREVS = new Set(
    (
      "inc corp ltd assn dept dist ins mut natl bros mfg sav cty comm agcy med ctr hosp univ cal mrs ave " +
      "auth admin indus intl sys servs serv inv dev fin prods prof transp mgmt elec ry assoc"
    ).split(" ")
  );
  const NAME_SCAN_MAX = 16; // words — longer than any case name, shorter than a paragraph

  // One word of a case name, read backwards: "name", "stop" (the sentence the
  // name stands in), or "open" (a "(" or "[" opening the citation — the word
  // is in, and nothing before it is).
  function nameWord(w) {
    let core = w.replace(/,$/, "");
    if (/[;:]$|["“”)\]]$/.test(core)) return "stop";
    const opened = /^[(\["“]/.test(core);
    core = core.replace(/^[(\["“]+/, "");
    if (!core) return "stop";
    let kind;
    if (NAME_CONNECTORS.has(core)) kind = "name";
    else if (/^[A-Z0-9]/.test(core)) {
      if (/\.$/.test(core)) {
        const letters = core.replace(/\./g, "");
        const abbrev = letters.length <= 2 || /\.\S/.test(core) || NAME_ABBREVS.has(letters.toLowerCase());
        kind = abbrev ? "name" : "stop";
      } else kind = "name";
    } else kind = "stop";
    return kind === "name" && opened ? "open" : kind;
  }

  // Where the case name ending at `end` begins, or -1 when there is none.
  function nameStart(text, end) {
    const words = [];
    const rx = /\S+/g;
    let m;
    const head = text.slice(0, end);
    while ((m = rx.exec(head))) words.push({ at: m.index, w: m[0] });
    let start = -1;
    for (let i = words.length - 1, n = 0; i >= 0 && n < NAME_SCAN_MAX; i--, n++) {
      const kind = nameWord(words[i].w);
      if (kind === "stop") break;
      start = words[i].at + (kind === "open" ? words[i].w.search(/[^(\["“]/) : 0);
      if (kind === "open") break;
    }
    return start;
  }

  // THIS CASE'S OWN CAPTION, cited. PDF-Linker scrubs a cited "X v. Y" whose
  // two sides are both mostly this case's own parties — the caption recited,
  // or the case's own prior appeal — so Claude reads it in the fakes, and the
  // way back must restore it. The same test as the scrubber's (textdoc's
  // sideIsOwn), asked of the fakes: a word counts from three letters, and the
  // words that identify nobody (a firm's furniture, the small words, a role)
  // are not counted at all.
  const CAPTION_FILLER = new Set(
    (
      "inc llc llp lp corp corporation co company ltd na pc plc the and of for " +
      "plaintiff plaintiffs defendant defendants petitioner petitioners respondent respondents " +
      "appellant appellants appellee appellees cross-complainant cross-defendant real party interest"
    ).split(" ")
  );

  // A word's base: no edge punctuation, no possessive, lower case.
  function wordBase(w) {
    return foldQuotes(String(w == null ? "" : w))
      .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "")
      .replace(/'s$/i, "")
      .toLowerCase();
  }

  function ownWordsOf(values) {
    const out = new Set();
    for (const v of values || []) {
      for (const w of String(v).split(/\s+/)) {
        const b = wordBase(w);
        if (b.length >= 3 && !CAPTION_FILLER.has(b)) out.add(b);
      }
    }
    return out.size ? out : null;
  }

  function sideIsOwn(side, own) {
    const words = String(side)
      .split(/[\s,]+/)
      .map(wordBase)
      .filter((b) => b.length >= 3 && !CAPTION_FILLER.has(b) && !/^\d+$/.test(b));
    const hits = words.filter((b) => own.has(b)).length;
    return hits > 0 && hits * 2 >= words.length;
  }

  /** Whether a case name is this case's own caption: both sides of its "v." mostly `own`. */
  function ownCaption(name, own) {
    if (!own) return false;
    const v = /\s(vs?\.)\s/.exec(String(name == null ? "" : name));
    if (!v) return false;
    return sideIsOwn(name.slice(0, v.index), own) && sideIsOwn(name.slice(v.index + v[0].length), own);
  }

  /**
   * The [start, end) ranges of `text` that are case names in a citation,
   * found by the citation's tail. Each tail is a separate question; spans may
   * overlap and the caller only asks whether a match touches one. `opts.own`
   * (compile's) lets this case's own caption, cited, through.
   */
  function citationSpans(text, opts) {
    const src = String(text == null ? "" : text);
    const own = (opts && opts.own) || null;
    const spans = [];
    for (const tail of CITATION_TAILS) {
      tail.re.lastIndex = 0;
      let m;
      while ((m = tail.re.exec(src))) {
        const start = nameStart(src, m.index);
        if (start < 0) continue;
        const name = src.slice(start, m.index);
        if (tail.shaped && !CASE_SHAPE_RE.test(name)) continue;
        if (ownCaption(name, own)) continue;
        // The writ's real party rides with the name it belongs to.
        const end = m[1] ? m.index + m[0].indexOf(m[1]) + m[1].length : m.index;
        spans.push([start, end]);
      }
    }
    CITATION_PAREN_RE.lastIndex = 0;
    let p;
    while ((p = CITATION_PAREN_RE.exec(src))) {
      const end = p.index + p[0].length - 1;
      spans.push([end - p[1].length, end]);
    }
    return spans;
  }

  // The 's follows the sentence around it, not the name: shouted with a
  // shout, quiet with a quiet line, and otherwise exactly as it was typed.
  //
  // An acronym's capitals are its spelling, not a shout. Where the key itself
  // spells the matched word in capitals (`keyText`, the side that was searched
  // for: "TRUENORTH", "PNC"), "TRUENORTH's" in a sentence says nothing about
  // the sentence, and reading it as one put "ABC'S" into prose. The 's is then
  // kept as typed — a caption's "TRUENORTH'S" is still "ABC'S".
  function casedSuffix(shape, suffix, keyText) {
    if (!suffix) return "";
    if (shape === "upper") return isShoutedChunk(keyText) ? suffix : suffix.toUpperCase();
    if (shape === "lower") return suffix.toLowerCase();
    return suffix;
  }

  // Ordinary English that a key row can end up binding (a harvested token, a
  // one-word business short form) but that a person types in NORMAL USE —
  // "as", "and", "was", "is". Flagging those makes the warning cry wolf, and
  // rewriting them in the cleaner would wreck the sentence, so a real value
  // that IS one of these words, standing alone, is left out of both. The
  // multi-word forms stay: "Cross River Bank" is a party even though every
  // word in it is ordinary.
  const COMMON_WORDS = new Set(
    (
      "a an the and or but nor so if then than as at by for from in into of on onto to with " +
      "without under over is are was were be been being am do does did done has have had " +
      "having will would can could shall should may might must not no yes it its he she they " +
      "them his her their this that these those there here who whom whose which what when " +
      "where why how all any each every some most more less few both other another same such " +
      "only also very just about above below between during before after again further once " +
      "per via etc et al mr mrs ms dr jr sr no. vs v"
    ).split(/\s+/)
  );

  // A real value the warning and the cleaner both leave alone: a single
  // ordinary word (or a bare letter). Applied at COMPILE time, not parse
  // time, so a key already stored benefits without being reloaded.
  function isCommonReal(value) {
    const f = fold(value);
    return f.length < 2 || (COMMON_WORDS.has(f) && f.indexOf(" ") === -1);
  }

  // PDF-Linker's rule for a word it does not fake on its own, kept by every
  // program that fakes from its key (the owner's direction, October 2026). A
  // ONE-word real is matched only where it is CAPITALISED — "Provision" yes,
  // "provision" no — when it is a bare token (TOKEN_CATS, PDF-Linker's
  // _pn_term_is_cap_only) or a word on PDF-Linker's never-fake list
  // (src/neverfake.js: its dictionary, less surnames, and the hand lists its
  // bare-token screen reads). A party's name is capitalised wherever it stands
  // and the ordinary word is not, so the cost is a lower-cased name left
  // standing, never "the provision" rewritten into a surname. Asked at COMPILE
  // time, like isCommonReal, so a key stored before the list existed still
  // follows it; only the Category half waits for the re-read (PARSE_VERSION 6).
  // A row PDF-Linker marks "full name only" (the warn row's `lone`) is cap-only
  // too, whatever its Category: it is a word of a name, never faked as prose.
  const TOKEN_CATS = new Set(["person-token", "entity-token", "short-name"]);

  function neverFakeList() {
    if (root.CUMNeverFake) return root.CUMNeverFake;
    if (typeof require === "function") {
      try {
        return require("./neverfake.js");
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  function isCapOnlyReal(row) {
    const real = fold(row && row.real).replace(POSS_TAIL_RE, "");
    if (!real || /\s/.test(real)) return false;
    if (row && row.lone) return true;
    if (TOKEN_CATS.has(fold(row && row.cat))) return true;
    const list = neverFakeList();
    return !!list && list.has(real);
  }

  // A match a cap-only real does not take: one that opens in lower case.
  function lowerLed(m) {
    return /^\p{Ll}/u.test(String(m || ""));
  }

  // The folded reals of `rows` that are cap-only.
  function capOnlySet(rows) {
    const out = new Set();
    for (const w of rows) if (isCapOnlyReal(w)) out.add(fold(w.real));
    return out;
  }

  // The rows every real -> fake matcher reads: the key's `warn`, plus each
  // full-name-only `pairs` row a key stored before PARSE_VERSION 8 left out
  // of it, so that key fakes and warns about the word too (capitalised only)
  // without waiting for a re-read. A removed name is out of `pairs` as well
  // (unfakeKey), so nothing here brings one back.
  function warnRowsOf(key) {
    const warn = (key && key.warn) || [];
    const have = new Set(warn.map((w) => fold(w && w.real)));
    const out = warn.slice();
    for (const p of (key && key.pairs) || []) {
      if (!p || !p.lone || !p.real || !p.fake || have.has(fold(p.real))) continue;
      have.add(fold(p.real));
      out.push({ real: p.real, fake: p.fake, lone: true });
    }
    return out;
  }

  /** Warning matcher over the REAL values — common English left out. */
  function compileReals(key) {
    const warn = warnRowsOf(key).filter((w) => !isCommonReal(w.real));
    const map = new Map();
    for (const w of warn) if (!map.has(fold(w.real))) map.set(fold(w.real), w);
    const rx = buildMatcher(warn.map((w) => w.real));
    return { rx: rx, map: map, cap: capOnlySet(warn) };
  }

  // Whether the warning row `w`, met as `m`, is one a cap-only real refuses.
  function capRefuses(compiled, w, m) {
    return !!(compiled && compiled.cap && w && compiled.cap.has(fold(w.real)) && lowerLed(m));
  }

  /**
   * FORWARD matcher: real → fake, the ReAnonymize direction, for the badge's
   * cleaner box and for the chat titles a run and the Folder button mint
   * (nameCleaner). Built from the same rows the warning watches (alt spellings
   * included — real→fake is exactly what they are for; keeps and common
   * words excluded), longest real first so a full name wins over its own
   * tokens. translate() runs it — same engine, opposite direction.
   *
   * What it emits has to be something compile() can put back, or a title goes
   * out in a fake that reads back as a fake forever. parseKey holds that end
   * up: where the applied sheet and the pinned tab both bind a real, the warn
   * row carries the APPLIED fake — the one in `pairs`. A real the pinned tab
   * alone binds still swaps, because its reserved fake beats its real name in
   * a title even though nothing will reverse it.
   */
  function compileForward(key) {
    const warn = warnRowsOf(key).filter((w) => !isCommonReal(w.real));
    const map = new Map();
    const spell = new Map();
    for (const w of warn) {
      if (map.has(fold(w.real))) continue;
      map.set(fold(w.real), w.fake);
      spell.set(fold(w.real), w.real);
    }
    const rx = buildMatcher(warn.map((w) => w.real));
    return { rx: rx, map: map, spell: spell, cap: capOnlySet(warn) };
  }

  /**
   * Which real values stand in `text` — distinct, in first-seen order, each
   * with the fake to suggest instead. Longest-first matching means a full
   * name standing whole reports once, not once more per surname token.
   */
  function findReals(compiledReals, text) {
    if (!compiledReals || !compiledReals.rx || !text) return [];
    const seen = new Set();
    const out = [];
    compiledReals.rx.lastIndex = 0;
    let m;
    while ((m = compiledReals.rx.exec(text))) {
      let w = compiledReals.map.get(fold(m[0]));
      if (!w) {
        const mp = m[0].match(POSS_MATCH_RE);
        if (mp) w = compiledReals.map.get(fold(m[0].slice(0, -mp[0].length)));
      }
      if (capRefuses(compiledReals, w, m[0])) w = null;
      if (w && !seen.has(fold(w.real))) {
        seen.add(fold(w.real));
        out.push(w);
      }
      if (m.index === compiledReals.rx.lastIndex) compiledReals.rx.lastIndex++;
    }
    return out;
  }

  /**
   * The composer banner's ACCEPT: where in `text` a real value stands, and
   * what to type over each one. `real` narrows it to one value (the line's
   * own Accept); left out, every warned value is listed (Accept all).
   *
   * Spans are what the editor is driven with — [start, end) offsets into the
   * text the caller built from the editor, in order — and the replacement is
   * exactly what translate() would have written: the fake in the case shape
   * the real was typed in, a possessive kept as typed. Reported per
   * occurrence, unlike findReals, because each one has to be typed over.
   */
  function draftSpans(compiledReals, text, real) {
    if (!compiledReals || !compiledReals.rx || !text) return [];
    const want = real ? fold(real) : "";
    const out = [];
    compiledReals.rx.lastIndex = 0;
    let m;
    while ((m = compiledReals.rx.exec(text))) {
      let w = compiledReals.map.get(fold(m[0]));
      let suffix = "";
      let fake = w ? w.fake : "";
      const mp = m[0].match(POSS_MATCH_RE);
      if (!w) {
        if (mp) {
          w = compiledReals.map.get(fold(m[0].slice(0, -mp[0].length)));
          if (w) {
            suffix = mp[0];
            fake = w.fake;
          }
        }
      } else if (mp && POSS_TAIL_RE.test(fake)) {
        // A possessive row, split the way translate() splits it.
        fake = fake.replace(POSS_TAIL_RE, "");
        suffix = mp[0];
      }
      if (capRefuses(compiledReals, w, m[0])) w = null;
      if (w && (!want || fold(w.real) === want)) {
        const core = suffix ? m[0].slice(0, -suffix.length) : m[0];
        const shape = caseShape(core);
        out.push({
          start: m.index,
          end: m.index + m[0].length,
          matched: m[0],
          real: w.real,
          replacement: mirrorQuotes(m[0], mirrorCase(core, keyCase(fake, w.real, core))) + casedSuffix(shape, suffix, w.real),
        });
      }
      if (m.index === compiledReals.rx.lastIndex) compiledReals.rx.lastIndex++;
    }
    return out;
  }

  /**
   * What the banner is warning about, as one string — so a banner the
   * operator closed stays closed for exactly that set of values and comes
   * back the moment a different real name is in the draft. Order-blind and
   * case-blind: the same names in another order are the same warning.
   */
  function draftWarnSig(hits) {
    const reals = (hits || []).map((h) => fold(h && h.real)).filter(Boolean);
    reals.sort();
    return reals.join("|");
  }

  // ---- the send gate: a real name in the draft stops the send ----------------
  //
  // The banner has always been a WARNING: it named the real value, offered the
  // fake, and left the send alone, because the composer belongs to the user.
  // One keystroke was all that stood between a draft that carried a party's
  // real name and Claude having it — and Enter is the keystroke that is already
  // in your fingers. So the last inch is a gate rather than a sign: while a
  // real value stands in the draft, the send does not go.
  //
  // It holds a HUMAN send only, and it is opened two ways, both of them the
  // operator's own move and both already on the banner:
  //
  //   ACCEPT — the fake is typed over the real name (the banner's own button,
  //   or the caret prompt's space/→). The name is gone, so there is nothing
  //   left to hold.
  //
  //   ✕ — the banner is closed for exactly the names it was showing
  //   (draftWarnSig), and closing it releases the hold for those names: the
  //   next send goes as written. That is the manual override this repo's rules
  //   require of every gate, and it is one click away from the held send. The
  //   ✕ never sends by itself — releasing a hold and pressing send are two
  //   decisions, and the second one stays the operator's.
  //
  // What it deliberately does NOT do:
  //
  //   It never times out. Every other gate in here has a ceiling because the
  //   thing it holds is work that must eventually happen; the thing this holds
  //   is a real name reaching Claude, which must never happen by default. The
  //   ✕ is the ceiling.
  //
  //   It never rewrites the draft to let the send through. The composer is the
  //   user's, which is the rule the banner was built on and the reason Accept
  //   is a button rather than an autocorrect.
  //
  //   It never holds a send this extension made itself (`trusted: false`). A
  //   run's prompt is machine-composed and travels its own path, and a gate
  //   that silently wedged a scheduled send would be the failure CLAUDE.md
  //   forbids outright — an automation that does not act and does not say so.
  //
  //   It never holds a Lexis or Westlaw report (isLawReport), for the same
  //   reason the banner stands down for one: published law is declared safe.
  //
  // Fail-open by construction: every input comes from the key's own matcher,
  // so a page with no key attached, an unreadable key, or a module that never
  // loaded produces no hits and holds nothing. A composer wedged by the
  // extension's own failure would be worse than the warning it replaced.

  const SEND_HOLD_HEAD = "⚠ Not sent — a real name is still in your draft";

  /**
   * What the held send says. Names the value where there is one of it, counts
   * them where there are more, and says what each of the two ways out does —
   * an operator whose Enter did nothing must not have to guess which.
   */
  function sendHoldNote(hits) {
    const list = (hits || []).filter((h) => h && h.real);
    const n = list.length;
    const one = n === 1;
    const said = one ? "“" + list[0].real + "” is a real value" : n + " real values stand in it";
    const them = one ? "it" : "them";
    return (
      "Nothing was sent: " +
      said +
      ", and the draft would have carried " +
      them +
      " to Claude. Accept swaps " +
      them +
      " for the " +
      (one ? "fake" : "fakes") +
      "; ✕ keeps " +
      them +
      " and releases the hold, so the next send goes as written. The ✕ does not send."
    );
  }

  /**
   * Whether this send may go.
   *
   *   hits       the real values standing in the draft right now (findReals),
   *              the whole draft's worth — including the one the caret prompt
   *              is offering, which is in the draft like any other
   *   dismissed  the signature the operator closed the banner for
   *   report     the draft is a Lexis or Westlaw report (isLawReport)
   *   trusted    this is the user's own keystroke or click; false for a send
   *              the extension itself made
   *
   * Answers { hold, sig, why, head, note, names } — `sig` is what a ✕ has to
   * be remembered under for this hold to lift, and `why` says which rule
   * answered, for a log.
   */
  function sendHold(ev) {
    const e = ev || {};
    const hits = (e.hits || []).filter((h) => h && h.real);
    const sig = draftWarnSig(hits);
    const free = (why) => ({
      hold: false,
      sig: sig,
      why: why,
      head: "",
      note: "",
      names: [],
    });
    if (e.trusted === false) return free("not the user's own send");
    if (e.report) return free("a Lexis or Westlaw report");
    if (!hits.length) return free("no real values in the draft");
    if (sig && sig === e.dismissed) return free("the warning was closed for these values");
    return {
      hold: true,
      sig: sig,
      why: "real values in the draft",
      head: SEND_HOLD_HEAD,
      note: sendHoldNote(hits),
      names: hits.map((h) => h.real),
    };
  }

  // ---- a paste, read before claude.ai takes it -------------------------------
  //
  // The draft warning and the send gate both read the EDITOR. claude.ai turns a
  // long paste into an attachment instead of text in the draft, and from then
  // on there is no draft text for either of them to read and nothing to type a
  // fake over: the real names ride the message inside the attachment, unseen.
  //
  // Which pastes become attachments is claude.ai's call, made at the paste, and
  // its threshold is not published. So the paste is read at the one moment
  // that is the same for both shapes — the paste event, before claude.ai's own
  // handlers — and EVERY paste carrying a real value is asked about, not only
  // long ones. A guessed threshold that turned out lower than claude.ai's would
  // be a paste going into an attachment unread, which is the gap this closes.
  //
  // Same rules as the gate, for the same reasons: never a paste the extension
  // dispatched itself (its own hand-back included), never a Lexis or Westlaw
  // report, and fail-open by construction — no key attached, no hits, nothing
  // held.

  const PASTE_HEAD = "Real names in what you're pasting";

  /**
   * Whether a paste into the composer has to be asked about first.
   *
   *   hits     real values in the PASTED text (findReals on it)
   *   report   the pasted text, or the draft it lands in, is a Lexis or
   *            Westlaw report (isLawReport)
   *   trusted  a person's own paste; false for one the extension dispatched
   *   files    the paste carries files — the upload guard's business, not this
   *   allowed  a one-shot pass for exactly this text: the operator already
   *            chose Paste as is and claude.ai did not take it back
   *   autoSwap the draft shows real names and sends their fakes
   *            (PM.AUTOSWAP_KEY)
   *
   * Answers { hold, ask, why, hits }. `ask` says whether to put the question
   * (Paste with the fakes / Paste as is / Don't paste). With the draft
   * showing real names it is never put: both of its answers came to the same
   * message — the names marked in the draft and faked at the send, or the
   * fakes pasted in their place — and the second showed the fakes, which the
   * composer must never do for a name you typed or pasted. So the paste is
   * still HELD, because claude.ai can turn a long paste into an attachment
   * that nothing reads, and is put into the draft as typed text instead, where
   * the marks show its real names and the send fakes them like any others.
   */
  function pasteHold(ev) {
    const e = ev || {};
    const hits = (e.hits || []).filter((h) => h && h.real);
    const free = (why) => ({ hold: false, ask: false, why: why, hits: hits });
    if (e.trusted === false) return free("not the user's own paste");
    if (e.files) return free("a file paste");
    if (e.report) return free("a Lexis or Westlaw report");
    if (e.allowed) return free("already answered: paste as is");
    if (!hits.length) return free("no real values in the paste");
    if (e.autoSwap) return { hold: true, ask: false, why: "real values in the paste, typed into the draft", hits: hits };
    return { hold: true, ask: true, why: "real values in the paste", hits: hits };
  }

  /**
   * The cleaned version of a paste: the key run forward (real → fake), the
   * same translation the key panel's cleaner makes. `ok` only when something
   * was swapped and nothing real is left — a half-cleaned paste offered as
   * "with the fakes" would be the one thing worse than asking.
   */
  function cleanPaste(forward, compiledReals, text) {
    const src = String(text == null ? "" : text);
    if (!forward || !forward.rx) return { text: src, count: 0, left: findReals(compiledReals, src), ok: false };
    const r = translate(forward, src);
    const left = findReals(compiledReals, r.text);
    return { text: r.text, count: r.count, left: left, ok: r.count > 0 && !left.length };
  }

  /**
   * The question's words. `opts.canClean` says a cleaned version exists;
   * otherwise `opts.master` (the chat carries the distilled master key, which
   * must never clean a case's text) or a non-empty `opts.left` says why not.
   *
   * Returns { head, body, clean, asIs, cancel }.
   */
  function pasteNote(hits, opts) {
    const o = opts || {};
    const list = (hits || []).filter((h) => h && h.real);
    const n = list.length;
    const one = n === 1;
    const them = one ? "it" : "them";
    let body =
      "This paste carries " +
      (one ? "“" + list[0].real + "”, a real value" : n + " real values") +
      ". claude.ai can turn a long paste into an attachment, where the draft warning cannot see it, " +
      "so it is checked here, before claude.ai takes it.";
    if (o.canClean) {
      body += " Paste with the fakes swaps " + them + " the way the key's cleaner does.";
    } else if (o.master) {
      body +=
        " This chat's key is the master key, which knows the parties but not the whole case, so it " +
        "will not clean the text for you — clean it with the case's own key, or paste it as is.";
    } else if ((o.left || []).length) {
      body += " Not every one of " + them + " could be swapped, so there is no cleaned version to offer.";
    }
    return {
      head: PASTE_HEAD,
      body: body,
      clean: "Paste with the fakes",
      asIs: "Paste as is",
      cancel: "Don't paste",
    };
  }

  /**
   * What is owed when the hand-back did not land. A choice the operator made
   * that silently did nothing is the failure this extension is built against,
   * and each way out says the next move.
   */
  function pasteMissNote(choice) {
    if (choice === "clean")
      return (
        "claude.ai didn't take the cleaned text back from the extension, so nothing was pasted. " +
        "Copy the cleaned text and paste it yourself — with no real names in it, it goes straight through."
      );
    return (
      "claude.ai didn't take the paste back from the extension, so nothing was pasted. Paste " +
      "again — the same text goes straight through this time, without the question."
    );
  }

  // ---- a copy that carries the real names ------------------------------------
  //
  // The display translation's boundary was always "what LEAVES the page reads
  // claude.ai's own state, which still holds the fakes" — with one declared
  // exception: text you select and copy by hand out of the translated view
  // carries what you are looking at.
  //
  // That exception has quietly grown. Copy ruling copies the RENDERED message
  // now (src/copy-ruling.js — the markdown route lost on three separate
  // counts), so the extension's own button takes the real names too, and so
  // does every ⌘C, every right-click Copy, every drag of a paragraph out of an
  // answer. Which is usually exactly right: a tentative ruling is pasted into
  // a minute order, and a minute order says the parties' real names.
  //
  // It is catastrophic in one direction only — back into a chat — and the
  // difference between the two is invisible on the clipboard. So a copy that
  // carries real values says so, once, naming them. Warn, never rewrite: the
  // clipboard is the user's, exactly as the composer is.
  const COPY_WARN_MAX = 4;

  /**
   * What to say about a copy that carried real values, or null where there is
   * nothing to say. `hits` are findReals rows; `opts.caseName` is what the key
   * is called, where the caller knows.
   */
  function copyWarning(hits, opts) {
    const seen = new Set();
    const list = [];
    for (const h of hits || []) {
      const real = trim(h && h.real);
      if (!real || seen.has(fold(real))) continue;
      seen.add(fold(real));
      list.push({ real: real, fake: trim(h && h.fake) });
    }
    if (!list.length) return null;
    const name = trim((opts || {}).caseName);
    return {
      head: "⚠ That copy carries the REAL names",
      names: list.slice(0, COPY_WARN_MAX),
      more: Math.max(0, list.length - COPY_WARN_MAX),
      body:
        "The clipboard holds what this tab was showing you" +
        (name ? " for " + name : "") +
        " — the real values, not the pseudonyms claude.ai holds. That is what a " +
        "minute order wants. It is not what a chat can ever be given: do not " +
        "paste this back into Claude.",
    };
  }

  // ---- the last copy, remembered for the run forms ---------------------------
  //
  // A copy that carried real names raises the banner above, on the page it
  // was made on. The danger is a paste somewhere ELSE: the prompt of a run in
  // the options page, where a tentative's real names pasted into the final
  // run's step goes to Claude as written. A run's prompt is machine-sent, so
  // nothing at the composer reads it. So the last copy is remembered, with
  // the real names it carried, and the run and scheduled-send forms refuse a
  // paste carrying any of them (src/paste-guard.js). A later copy that
  // carried none clears it.
  //
  // Judged on the NAMES, not on the clipboard being the same text: a copy
  // made in Word afterwards is not seen by this, and refusing every paste
  // until the next claude.ai copy would be a form you cannot paste into for
  // no reason anyone could see. A paste that carries those names is refused
  // wherever it came from — it is still a real name going into a prompt.

  const LAST_COPY_KEY = "cum_pseudo_lastcopy";

  /** What a copy leaves behind: { at, names: [{ real, fake }] }, names deduped. */
  function lastCopyRecord(hits, at) {
    const seen = new Set();
    const names = [];
    for (const h of hits || []) {
      const real = trim(h && h.real);
      if (!real || seen.has(fold(real))) continue;
      seen.add(fold(real));
      names.push({ real: real, fake: trim(h && h.fake) });
    }
    return { at: typeof at === "number" ? at : 0, names: names };
  }

  function recordNames(record, allow) {
    const let_ = allowFolds(allow);
    return ((record && record.names) || []).filter((n) => n && trim(n.real) && !let_.has(fold(n.real)));
  }

  // ---- a flagged value let through as pasted ---------------------------------
  //
  // An unrelated appellate case can share a real name with the matter. In a
  // run's paste hold, "Keep as pasted" lets that one value through for THIS
  // paste only: it is not faked and not refused, and it stays in the key —
  // unlike "Not a real name — remove from key", nothing is stored. The other
  // flagged values are still held or faked.

  function allowFolds(allow) {
    return new Set(Array.from(allow || [], (r) => fold(r)).filter(Boolean));
  }

  /** `key` as this paste reads it: the let-through values out, in memory only. */
  function keyLettingThrough(key, allow) {
    let k = key;
    for (const r of allow || []) k = unfakeKey(k, r);
    return k;
  }

  /**
   * The kept-as-typed spots (the right-click's "Send this one as typed") for
   * the let-through values a paste brought into the draft: the occurrences of
   * `allow` inside the stretch that changed between `before` and `after`.
   * [{ start, end, matched }].
   */
  function pastedSpots(before, after, compiledReals, allow) {
    const a = String(before == null ? "" : before);
    const b = String(after == null ? "" : after);
    const let_ = allowFolds(allow);
    if (!let_.size || a === b) return [];
    const max = Math.min(a.length, b.length);
    let head = 0;
    while (head < max && a.charCodeAt(head) === b.charCodeAt(head)) head++;
    let tail = 0;
    while (tail < max - head && a.charCodeAt(a.length - 1 - tail) === b.charCodeAt(b.length - 1 - tail)) tail++;
    const end = b.length - tail;
    return draftSpans(compiledReals, b)
      .filter((sp) => let_.has(fold(sp.real)) && sp.start >= head && sp.end <= end)
      .map((sp) => ({ start: sp.start, end: sp.end, matched: sp.matched }));
  }

  /**
   * Whether a paste of `text` into a run or scheduled-send form is refused:
   * { hold, names } — `names` being the remembered real values the paste
   * carries. Never held when the last copy carried none.
   */
  function copiedPasteHold(record, text, allow) {
    const names = recordNames(record, allow);
    const t = String(text == null ? "" : text);
    if (!names.length || !t) return { hold: false, names: [] };
    const found = findReals(compileReals({ warn: names }), t);
    return { hold: found.length > 0, names: found };
  }

  /**
   * The paste with the remembered names swapped for their pseudonyms, and
   * whether that is a clean version: `ok` only when every one carried a fake
   * and none is left standing.
   */
  function copiedPasteClean(record, text, allow) {
    const names = recordNames(record, allow);
    const t = String(text == null ? "" : text);
    if (!names.length || names.some((n) => !trim(n.fake))) return { text: t, ok: false };
    const key = { warn: names.map((n) => ({ real: n.real, fake: n.fake })) };
    const out = translate(compileForward(key), t).text;
    return { text: out, ok: out !== t && !findReals(compileReals(key), out).length };
  }

  // ---- a paste into a workflow needs a key -----------------------------------
  //
  // A workflow's prompts, its matter's name and its pasted-in documents go to
  // Claude as written — no composer reads them on the way. So nothing is
  // pasted into a workflow until there is a key to read the paste against:
  // a RUN's own key (the matter's), and for a TEMPLATE, which is no case's,
  // every key in the library. With the key, a paste carrying any of its real
  // values is refused, with an offer to paste the same text in its fakes.
  //
  // The master key is left out: it is distilled from the library's cases,
  // which a template reads directly, and a run never carries it.

  // The library entries a workflow paste is read against, with their ids:
  // the run's key for a run, every key for a template.
  function workflowPasteEntries(scope, library) {
    const lib = library && typeof library === "object" ? library : {};
    const s = scope || {};
    // A key emptied by hand (every row removed as flagged in error) is still
    // the case's key: it has been read, and found to fake nothing.
    const ok = (k) =>
      k && typeof k === "object" && !k.master && (warnRowsOf(k).length > 0 || unfakedOf(k).length > 0);
    const ids = s.mode === "template" ? Object.keys(lib) : s.keyId ? [s.keyId] : [];
    return ids.filter((id) => ok(lib[id])).map((id) => ({ id: id, key: lib[id] }));
  }

  /** The keys a workflow paste is read against: [key] for a run, all for a template. */
  function workflowPasteKeys(scope, library) {
    return workflowPasteEntries(scope, library).map((e) => e.key);
  }

  /**
   * The library with `real` removed BY HAND from each of `keyIds` (unfakeKey:
   * recorded under the entry's `unfaked`, so a reload of the workbook keeps it
   * out). { library, changed } — `changed` the ids actually changed; the same
   * library object back when none was.
   */
  function unfakeInLibrary(library, keyIds, real) {
    const lib = library && typeof library === "object" ? library : {};
    const changed = [];
    let out = lib;
    for (const id of keyIds || []) {
      const k = lib[id];
      const next = k ? unfakeKey(k, real) : k;
      if (!next || next === k) continue;
      if (out === lib) out = Object.assign({}, lib);
      out[id] = next;
      changed.push(id);
    }
    return { library: out, changed: changed };
  }

  /**
   * Whether a paste into a workflow is refused, and why:
   *   { hold: false }
   *   { hold: true, why: "nokey" }            no key to read it against
   *   { hold: true, why: "reals", names, clean: { text, ok } }
   * `paste` is { text, files, allow } — a count of files is enough; `allow`
   * the values let through as pasted (keyLettingThrough): neither flagged nor
   * faked in the clean version. A paste with nothing in it is never held. Files are held only for want of a key: a
   * file's contents are judged where it uploads (the upload guard).
   */
  function workflowPasteHold(scope, library, paste) {
    const text = String((paste && paste.text) || "");
    const files = (paste && paste.files) || 0;
    if (!text && !files) return { hold: false };
    const entries = workflowPasteEntries(scope, library);
    if (!entries.length) return { hold: true, why: "nokey" };
    if (!text) return { hold: false };
    const allow = (paste && paste.allow) || [];
    if (allow.length) entries.forEach((e) => (e.key = keyLettingThrough(e.key, allow)));
    const keys = entries.map((e) => e.key);
    const byReal = new Map();
    const names = [];
    let out = text;
    for (const e of entries) {
      const hits = findReals(compileReals(e.key), text);
      if (!hits.length) continue;
      for (const h of hits) {
        // Each name says which keys flagged it, so it can be taken out of
        // them when it was flagged in error.
        const f = fold(h.real);
        if (byReal.has(f)) {
          byReal.get(f).keyIds.push(e.id);
          continue;
        }
        const row = { real: h.real, fake: h.fake, keyIds: [e.id] };
        byReal.set(f, row);
        names.push(row);
      }
      out = translate(compileForward(e.key), out).text;
    }
    if (!names.length) return { hold: false };
    const left = keys.some((k) => findReals(compileReals(k), out).length > 0);
    return { hold: true, why: "reals", names: names, clean: { text: out, ok: out !== text && !left } };
  }

  /**
   * The same rule in the chats a RUN opened: the run's prompts and the
   * composer there are the workflow's too. { hold: false } outside a run's
   * chat, for an empty paste, for a paste let through once ("allowed"), and for
   * a Lexis or Westlaw report (nothing in it is faked). Otherwise:
   *   { hold: true, why: "nokey" }    the run has no key to read the paste against
   *   { hold: true, why: "reals" }    the paste carries the key's real values
   * Files are held only for want of a key, as in the editor.
   */
  function runChatPasteHold(o) {
    const x = o || {};
    if (!x.runChat || x.allowed) return { hold: false };
    const hasText = !!String(x.text || "");
    if (!hasText && !x.files) return { hold: false };
    if (!x.hasKey) return { hold: true, why: "nokey" };
    if (x.files || x.report) return { hold: false };
    const hits = (x.hits || []).filter((h) => h && trim(h.real));
    return hits.length ? { hold: true, why: "reals", names: hits } : { hold: false };
  }

  /** The run-chat refusal's words: { head, body }. */
  function runChatPasteNote(verdict) {
    const v = verdict || {};
    if (v.why === "nokey")
      return {
        head: "Not pasted — this run has no key",
        body:
          "This chat belongs to a workflow run, and nothing is pasted into a run's chats until the run has a " +
          "pseudonym key to read the paste against. Pick the matter's key under Pseudonym key in the run's editor " +
          "(Options, Runs), then paste again.",
      };
    const list = (v.names || []).filter((h) => h && h.real);
    const shown = list.slice(0, 4).map((h) => "“" + h.real + "”");
    const more = list.length > 4 ? " and " + (list.length - 4) + " more" : "";
    return {
      head: "Held — that carries real names",
      body:
        "This paste into a run's chat has the real " +
        (list.length === 1 ? "name " : "names ") +
        shown.join(", ") +
        more +
        " from the run's key. Paste it to have " +
        (list.length === 1 ? "it" : "them") +
        " faked at the send, or take a value flagged in error out of the key.",
    };
  }

  /** The workflow refusal's words: { head, body }. */
  function workflowPasteNote(verdict, scope) {
    const v = verdict || {};
    const template = scope && scope.mode === "template";
    if (v.why === "nokey")
      return {
        head: "Not pasted — attach a key first",
        body: template
          ? "Nothing is pasted into a workflow until a pseudonym key is loaded to read it against. " +
            "Load a case's pseudonym_key.xlsx in the extension's popup, then paste again."
          : "Nothing is pasted into a run until it has a pseudonym key to read the paste against. " +
            "Pick the matter's key under Pseudonym key (or load its pseudonym_key.xlsx in the popup), then paste again.",
      };
    const list = (v.names || []).filter((h) => h && h.real);
    const shown = list.slice(0, 4).map((h) => "“" + h.real + "”");
    const more = list.length > 4 ? " and " + (list.length - 4) + " more" : "";
    return {
      head: "Not pasted — that carries real names",
      body:
        "This paste has the real " +
        (list.length === 1 ? "name " : "names ") +
        shown.join(", ") +
        more +
        (template ? " from a loaded key" : " from this run's key") +
        ". A workflow goes to Claude exactly as written, so it is refused here" +
        (v.clean && v.clean.ok ? ". Paste it with the pseudonyms instead." : "."),
    };
  }

  /** The refusal's words: { head, body }. */
  function copiedPasteNote(found) {
    const list = (found || []).filter((h) => h && h.real);
    const shown = list.slice(0, 4).map((h) => "“" + h.real + "”");
    const more = list.length > 4 ? " and " + (list.length - 4) + " more" : "";
    return {
      head: "Not pasted — that carries real names",
      body:
        "Your last copy from a translated chat carried the real " +
        (list.length === 1 ? "name " : "names ") +
        shown.join(", ") +
        more +
        ", and this paste has " +
        (list.length === 1 ? "it" : "them") +
        " in it. A run's prompt goes to Claude exactly as written, so it is refused here. " +
        "Copy it again with the fakes showing (the fakes toggle), or paste it with the pseudonyms.",
    };
  }

  /**
   * Typeahead entries for the as-you-type prompt: the warning's own rows
   * (common English out), longest real first so "Helen Rasho" is offered
   * whole before its surname token, each carrying a regex that matches only
   * at the very END of the text — the word the caret just finished.
   *
   * `partial` marks a real that OPENS a longer real in the same key —
   * "Helen" when the key also binds "Helen Rasho", "Cross River Bank" beside
   * "Cross River Bank, LLC". The space bar cannot tell "Helen" the whole name
   * from "Helen" the first half of one, so it never swaps a partial: the arrow
   * still does, and the space simply types on toward the longer phrase, which
   * is offered whole (and swapped by space) the moment it is finished.
   */
  function compileTypeahead(key) {
    const warn = warnRowsOf(key).filter((w) => !isCommonReal(w.real));
    const folded = warn.map((w) => fold(w.real));
    return warn
      .slice()
      .sort((a, b) => b.real.length - a.real.length)
      .map((w) => ({
        real: w.real,
        fake: w.fake,
        cap: isCapOnlyReal(w),
        partial: isOpeningOfLonger(fold(w.real), folded),
        rx: new RegExp(
          "(?<![A-Za-z0-9_])" + valuePattern(w.real) + (POSS_TAIL_RE.test(w.real) ? "" : POSS_OPT) + "$",
          "i"
        ),
      }));
  }

  // Whether `f` (folded) begins some LONGER folded real in `all` at a word
  // edge: "helen" opens "helen rasho"; it does not open "helena rasho".
  function isOpeningOfLonger(f, all) {
    if (!f) return false;
    for (const other of all) {
      if (other.length <= f.length || other.slice(0, f.length) !== f) continue;
      if (!/[a-z0-9_]/i.test(other.charAt(f.length))) return true;
    }
    return false;
  }

  /**
   * The real value `textBefore` ENDS with — the name just typed out, caret
   * hard against its last character — or null. `matched` is the text as the
   * user actually typed it, which is what the swap must remove and what the
   * fake's casing mirrors. `partial` says the name may be the opening of a
   * longer one in the key (see compileTypeahead). Each test runs against only
   * the tail, so a long draft costs the same as a short one per keystroke.
   */
  function endingReal(ahead, textBefore) {
    const t = String(textBefore || "");
    if (!t) return null;
    for (const e of ahead || []) {
      const tail = t.slice(-(e.real.length * 2 + 8));
      const m = e.rx.exec(tail);
      if (m && !(e.cap && lowerLed(m[0]))) {
        // "Zachary's" typed against a bare "Zachary" row offers "John's" —
        // the possessive rides the swap rather than being lost by it.
        let fake = mirrorQuotes(m[0], e.fake);
        const mp = m[0].match(POSS_MATCH_RE);
        if (mp && !POSS_TAIL_RE.test(e.real)) fake = e.fake + mp[0];
        return { real: e.real, fake: fake, matched: m[0], partial: !!e.partial };
      }
    }
    return null;
  }

  /**
   * The real names in a draft that go to Claude as their fakes — the text
   * reader's way, on claude.ai: the composer keeps showing the real name you
   * typed, lightly highlighted to say it will be faked, and the fakes are typed
   * over them only as the draft is sent (src/pseudo-view.js). These are the
   * spans that are marked, and the spans that send types over.
   *
   * Every real the banner's Accept would type over (draftSpans), less:
   *
   *   a name in `kept` — the operator's Esc on the caret prompt, by real value,
   *   so every occurrence of it stays as typed and the banner and the send
   *   gate go on asking about it;
   *
   *   a name inside a citation (citationSpans) — a published party, never
   *   faked, so the banner and the gate are the net for it as before;
   *
   *   the whole draft, when it is a Lexis or Westlaw report (isLawReport).
   *
   * Returns draftSpans' own [{ start, end, matched, real, replacement }].
   */
  function sendSwaps(compiledReals, text, kept) {
    const t = String(text == null ? "" : text);
    if (!t || isLawReport(t)) return [];
    const keep = new Set(Array.from(kept || [], (k) => fold(k)));
    const spans = draftSpans(compiledReals, t).filter((sp) => !keep.has(fold(sp.real)));
    if (!spans.length) return spans;
    const cites = citationSpans(t);
    return spans.filter((sp) => !cites.some((c) => sp.start < c[1] && sp.end > c[0]));
  }

  /** `text` as it will be sent: every one of `spans` (sendSwaps) replaced. */
  function swappedText(text, spans) {
    const t = String(text == null ? "" : text);
    let out = "";
    let at = 0;
    for (const sp of spans || []) {
      if (sp.start < at) continue;
      out += t.slice(at, sp.start) + sp.replacement;
      at = sp.end;
    }
    return out + t.slice(at);
  }

  /**
   * Whether the space bar, pressed with `hit` under the caret, swaps the
   * name — yes for a whole name, no for one that may be the opening of a
   * longer real in the key. The arrow swaps either; this decides only what
   * the autocorrect is allowed to do on its own.
   */
  function swapsOnSpace(hit) {
    return !!hit && !hit.partial;
  }

  // A draft that opens with one of these headers is the operator pasting a
  // report the Workup Citation Cross-Opener extension copied out of Lexis+ or
  // Westlaw — pincites, a full opinion, a code section, a Shepard's report.
  // Published law, so the party-name collisions with the key's reals are
  // authorities, not leaks (the same reason the scrubber never touches a
  // citation). The whole draft's warning stands down; the report is the
  // operator's own declaration, exactly like a keep.
  //
  // Each header is the FIRST LINE of a report exactly as Cross-Opener's
  // content.js writes it (buildCollectionReport, buildOpinionCollectionReport,
  // buildCodeReport, buildCiteCheckReport) — the same lines its paste-watch.js
  // keys on. A header alone is not enough: every one of those reports also
  // carries its service's own `Source: Lexis+ — <url>` / `Source: Westlaw —
  // <url>` line, and that is what makes it a report taken from a service
  // rather than a heading someone typed. Tolerant of the dash, apostrophe and
  // spacing a copy-paste mangles, not of different words.
  const DASH = "\\s*[—–-]+\\s*";
  const LAW_REPORTS = [
    ["pincite", "PINCITE\\s+CHECK" + DASH + "OFFICIAL\\s+REPORTER\\s+PAGE\\s+BREAKS"],
    ["opinion", "OPINIONS?" + DASH + "FULL\\s+TEXT"],
    ["code", "CODE\\s+SECTION" + DASH + "FULL\\s+TEXT"],
    ["citecheck", "CITE\\s+CHECK" + DASH + "SHEPARD[’'`]?S\\s+REPORT"],
  ].map(([kind, head]) => [kind, new RegExp("^\\s*" + head + "[ \\t]*(?:\\r?\\n|$)", "i")]);
  const LAW_SOURCE_RE = /^[ \t]*Source:[ \t]*(?:Lexis\+?|Westlaw)\s*[—–-]+\s*https?:\/\//im;

  /**
   * Which Cross-Opener report `text` is — "pincite", "opinion", "code" or
   * "citecheck" — or "" when it is not one: its first line must be a report
   * header and the report must name Lexis+ or Westlaw as its source.
   */
  function lawReportKind(text) {
    const s = String(text || "");
    const hit = LAW_REPORTS.find(([, rx]) => rx.test(s));
    return hit && LAW_SOURCE_RE.test(s) ? hit[0] : "";
  }

  function isLawReport(text) {
    return !!lawReportKind(text);
  }

  // Which conversation a claude.ai URL is — the same identity content.js and
  // the workflow model use, restated here so the popup (which loads neither)
  // agrees with them exactly.
  function conversationKeyFromUrl(url) {
    const s = String(url || "");
    const m = s.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    if (m) return m[0];
    try {
      return new URL(s).pathname;
    } catch (e) {
      return s || null;
    }
  }

  /**
   * The conversation this URL IS — or "" where the address is not a
   * conversation at all.
   *
   * conversationKeyFromUrl above answers for ANY url, falling back to the
   * pathname, and it is right to: it is an IDENTITY, and two things looking at
   * the same page have to agree on what to call it.
   *
   * That is the wrong question for ATTACHING a key to. "/new" is a perfectly
   * good identity and a terrible conversation — a key attached to it is a key
   * attached to every new page you ever open, which is how the last matter's
   * names came to be sitting over the next one's blank composer. So does
   * "/cowork", "/recents", "/projects". The popup had already met two of them
   * and blocked those two by name, which is the shape of a rule nobody had
   * written down yet.
   *
   * So this asks the ADDRESS rather than the key: /chat/<uuid> and
   * /cowork/cse_<id>, and nothing else. A PROJECT page is refused too, though
   * its address carries a uuid that makes it look exactly like a chat's — the
   * path is what tells them apart, and only this function can see it.
   *
   * The spelling it answers in is conversationKeyFromUrl's, so what it hands
   * back is a key into the same maps.
   */
  function conversationFromUrl(url) {
    const s = String(url || "");
    let path = s;
    try {
      path = new URL(s).pathname;
    } catch (e) {
      /* not absolute — what we were given is the path */
    }
    path = path.replace(/\/+$/, "") || "/";
    if (/^\/chat\/[0-9a-f-]{36}/i.test(path) || /^\/cowork\/cse_[A-Za-z0-9_-]+/.test(path))
      return conversationKeyFromUrl(s);
    return "";
  }

  /**
   * Whether a STORED conversation key is one at all — for sweeping a map that
   * already holds entries this rule would never have written.
   *
   * Weaker than conversationFromUrl on purpose, because a key is not an
   * address: a bare uuid could be a chat's or a project page's and there is
   * nothing left in it to tell them apart, so it is kept. What it does catch
   * is every entry that is plainly a PAGE — "/new", "/recents", "/projects" —
   * which is the whole of the damage.
   */
  function isConversationKey(conv) {
    const s = trim(conv);
    if (!s) return false;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return true;
    return /(^|\/)cse_[A-Za-z0-9_-]+$/.test(s);
  }

  // ---- case numbers: the one value that must never go out unswapped --------
  //
  // A party's name in a chat title is a leak; a CASE NUMBER is the whole case.
  // It is unique, public, and searchable — one number turns a pseudonymized
  // draft back into the matter it came from, whatever the names were changed
  // to. So a run whose name carries one does not go out at all unless its
  // pseudonym key replaces that number (see the gate below).
  //
  // Modern LASC numbers are one shape: two digits of filing year, a two-
  // character court location code, a two-letter case type code and a five-digit
  // sequential number — 23STCV12345, 22SMCV01234, 24STLC00987. The pattern
  // takes the two letter groups together, since the parts are only meaningful
  // to a person: what matters here is that the whole token is a case number.
  //
  // The pre-2018 numbers the court still carries are two letters and six digits
  // — BC123456, EC098765 — and those are as real as the modern ones, so they
  // count too. Both are anchored on word boundaries and both are long and
  // shaped unlike anything a matter name is otherwise made of, which is what
  // keeps a gate this strict from firing on ordinary text.
  const CASE_NO_RES = [
    /\b\d{2}[A-Za-z]{4}\d{5}\b/g, // 23STCV12345
    /\b[A-Za-z]{2}\d{6}\b/g, // BC123456 (pre-2018)
  ];

  // Every case number in the text, in the order they appear, one entry per
  // number however many times it is written.
  function caseNumbers(text) {
    const s = String(text == null ? "" : text);
    const found = [];
    const seen = new Set();
    for (const re of CASE_NO_RES) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(s))) {
        const k = fold(m[0]);
        if (seen.has(k)) continue;
        seen.add(k);
        found.push({ at: m.index, text: m[0] });
      }
    }
    return found.sort((a, b) => a.at - b.at).map((f) => f.text);
  }

  // Which of the case numbers in these strings the key would NOT swap. The test
  // is the swap itself rather than a lookup in the rows: a key row reading
  // "Case No. 23STCV12345" doesn't replace the bare number, and the title
  // cleaner wouldn't replace it either — so "does the cleaner change it" is the
  // only question worth asking, and it is the same question the title asks.
  function uncoveredCaseNumbers(key, texts) {
    const list = Array.isArray(texts) ? texts : [texts];
    const fwd = key ? compileForward(key) : null;
    const out = [];
    const seen = new Set();
    for (const t of list) {
      for (const n of caseNumbers(t)) {
        const k = fold(n);
        if (seen.has(k)) continue;
        seen.add(k);
        const swapped = fwd && fwd.rx ? translate(fwd, n).text : n;
        if (fold(swapped) === k) out.push(n);
      }
    }
    return out;
  }

  function listNumbers(nums) {
    return nums.length === 1 ? nums[0] : nums.slice(0, -1).join(", ") + " and " + nums[nums.length - 1];
  }

  // May this run go out? `names` are the strings it can write into a chat title
  // (W.titleNames), `key` is the matter's parsed key and `looked` says the key
  // library answered at all.
  //
  // A name with no case number in it passes — this gate is about one value, not
  // about names in general, which the title cleaner handles. A name WITH one
  // passes only when the key actually replaces it. Everything else stops the
  // run, including "couldn't tell": a key library that wouldn't read is not a
  // key that carries the number.
  //
  // It is a refusal, not a hold — it never sits waiting for a condition to
  // change, and `why` carries both remedies (load a key that carries the
  // number, or take it out of the name), so the run says what to do rather than
  // parking silently.
  function caseNumberGate(state) {
    const s = state || {};
    const names = (s.names || []).filter(Boolean);
    const all = [];
    for (const n of names) for (const c of caseNumbers(n)) if (all.indexOf(c) === -1) all.push(c);
    if (!all.length) return { ok: true, numbers: [], why: "" };
    if (!s.looked)
      return {
        ok: false,
        numbers: all,
        why:
          "this run's name carries the case number " + listNumbers(all) +
          " and the pseudonym key library would not read, so nothing can say the number " +
          "would be replaced — a run whose name carries a real case number does not go out",
      };
    const missing = uncoveredCaseNumbers(s.key, names);
    if (!missing.length) return { ok: true, numbers: all, why: "" };
    return {
      ok: false,
      numbers: missing,
      why:
        "this run's name carries the case number " + listNumbers(missing) +
        ", and " +
        (s.key
          ? "this matter's pseudonym key does not replace it"
          : "no pseudonym key is attached to this matter") +
        " — a run whose name carries a real case number does not go out. Load a key that " +
        "carries that number, or take it out of the run's name.",
    };
  }

  // ---- names that LEAVE this browser ----------------------------------------
  //
  // A chat's title is not display: claude.ai stores it, shows it in the sidebar
  // and syncs it everywhere that account is signed in. So a run named for the
  // matter — which is how a run IS named, "8.11.26 Rasho MSJ" — would write the
  // real case name into Claude the moment it titled its first conversation,
  // with every paper that reached the chat carrying nothing but fakes. The
  // title is the leak the pseudonymization can't see.
  //
  // This is the cleaner's own direction (real → fake), compiled once for a
  // caller that has several strings to clean, and the identity function where
  // there is no key — a matter with no key attached is a matter with no fakes
  // to use, and inventing one would be worse than the real name.
  //
  // What it can promise is exactly what the cleaner promises: every value THE
  // KEY KNOWS is swapped. A name the key has never heard of passes through, so
  // the guarantee is only ever as complete as the key is.
  // Whether a chat's title can go out at all, and under what name. The caller
  // does the storage reading and hands over what it found: `looked` (the key
  // library answered at all), `keyId` (the key this matter names — its own or
  // its group's) and `key` (that key, actually in the library).
  //
  //   "plain"  no key on this matter: the run's name goes as typed. There are
  //            no fakes to use and nothing here to protect.
  //   "clean"  the key is here: real → fake, then send.
  //   "hold"   the matter HAS a key and the swap cannot be made. Then NO title
  //            goes — not the real name as a fallback — and `why` is what the
  //            run says out loud about the chat it left unnamed.
  //
  // The hold is the whole reason this is a decision rather than an `if`: every
  // path that can't produce a fake has to end in silence, and "couldn't tell"
  // is one of them. A library that wouldn't read is not a matter without a key.
  function titlePlan(state) {
    const s = state || {};
    if (!s.looked)
      return {
        mode: "hold",
        why: "the pseudonym key library would not read, so the run's name could not be checked against it",
      };
    if (!s.keyId) return { mode: "plain", why: "" };
    if (!s.key)
      return {
        mode: "hold",
        why: "this matter's pseudonym key is not in the key library any more, so the run's name could not be pseudonymized",
      };
    return { mode: "clean", why: "" };
  }

  function nameCleaner(key) {
    const fwd = key ? compileForward(key) : null;
    if (!fwd || !fwd.rx) return (s) => String(s == null ? "" : s);
    return (s) => translate(fwd, String(s == null ? "" : s)).text;
  }

  // ---- the title, coming back the other way ---------------------------------
  //
  // The title that LEFT is the fake, and it stays the fake: claude.ai stores
  // it, syncs it to every signed-in device and shows it in the sidebar, so
  // nothing here ever writes a real name back into it. But the person reading
  // that sidebar knows the case by its real name and its number, and a list of
  // "8.11.26 Strangeways MSJ" is a list they cannot navigate. So the title is
  // translated for DISPLAY exactly the way the messages are — the same map,
  // the same direction, in this tab only.
  //
  // A run moving through the chat does not stand this down the way it stands
  // the messages down (runTranslationHold, below): the hold is about what a
  // hand-off can pick up, and no hand-off has ever read a title.
  //
  // What is new is that one page shows MANY chats' titles at once and they are
  // not all this matter's. Each title is translated by ITS OWN chat's key
  // where that chat has one attached. Where it has none, by the one key in the
  // library that CLAIMS the title — and only where exactly one does, because a
  // wrong case name over a chat is worse than the fake it replaced.

  // claude.ai's own tail on the tab title — "8.11.26 Strangeways MSJ - Claude".
  // Only the NAME is translated; the tail is the site's own and stays as
  // written. The same shape content.js and save-chat.js strip to read the chat
  // name, so all three agree on where the name ends.
  const DOC_TITLE_TAIL_RE = /\s*[-–—|]\s*claude\b.*$/i;

  /** The tab title split into the chat's name and claude.ai's own tail. */
  function docTitleParts(title) {
    const s = String(title == null ? "" : title);
    const m = s.match(DOC_TITLE_TAIL_RE);
    return m ? { name: s.slice(0, m.index), tail: m[0] } : { name: s, tail: "" };
  }

  /** Every value a compiled matcher actually matched in `text`, in order. */
  function matchedValues(compiled, text) {
    const out = [];
    if (!compiled || !compiled.rx || !text) return out;
    compiled.rx.lastIndex = 0;
    let m;
    while ((m = compiled.rx.exec(text))) {
      out.push(m[0]);
      if (m[0] === "") compiled.rx.lastIndex++; // a zero-width match would spin
    }
    return out;
  }

  // Whether a fake standing in an UNATTACHED title is evidence the title is
  // that key's matter at all. A full name, a case number or a long invented
  // surname is; a short word that happened to be bound to a key row is not —
  // "Park" and "Alder" are pseudonyms in someone's key and also words another
  // case's chat can be called, and matching one of those by coincidence would
  // put the WRONG case's name over a chat, which is the one failure this path
  // has to avoid. Six letters is where a single word stops reading as ordinary
  // English; nothing rests on the exact number, since a miss costs a title
  // left in the fake and the attachment below always overrides it.
  //
  // Attached titles are never asked this question: the chat has been declared
  // that matter's, and its key translates whatever it translates.
  function isDistinctiveFake(value) {
    const f = fold(value);
    if (!f) return false;
    if (/\s/.test(f)) return true; // more than one word
    if (/[0-9]/.test(f)) return true; // a case number, or a fake carrying digits
    return f.length >= 6 && !COMMON_WORDS.has(f);
  }

  // The other way a title can be claimed: SEVERAL of one key's fakes standing
  // in it. "Park v. Bay hearing" is two short words that prove little apart
  // and a caption together — coincidence does not usually strike twice out of
  // the same key.
  function claimsTitle(matched) {
    if (matched.some(isDistinctiveFake)) return true;
    const distinct = new Set(matched.map(fold));
    return distinct.size >= 2;
  }

  // Which key in the library claims this title. `entries` are the compiled
  // reversal matchers, one per key ({ id, compiled }). Answers the swap that
  // key would make, or null where no key claims it — and null just the same
  // where TWO keys claim it with DIFFERENT answers, since a title that could
  // be either case is a title that gets neither and keeps the fake.
  function pickTitleKey(entries, text) {
    const src = String(text == null ? "" : text);
    if (!src.trim()) return null;
    let hit = null;
    for (const e of entries || []) {
      if (!e || !e.compiled) continue;
      if (!claimsTitle(matchedValues(e.compiled, src))) continue;
      const r = translate(e.compiled, src);
      if (!r.count) continue;
      if (!hit) {
        hit = { id: e.id, text: r.text, count: r.count };
        continue;
      }
      if (r.text !== hit.text) return null; // two keys, two answers
    }
    return hit;
  }

  // Which key translates one chat's title on screen. `attachedId` is the key
  // that chat has been given — through the popup, or by a run working the
  // matter — and it wins outright: an attachment is the operator saying which
  // case this is. Everything else falls to the library, under pickTitleKey's
  // one-claimant rule. `via` says which of the two answered, so the wiring can
  // say so.
  function titleKeyFor(state) {
    const s = state || {};
    if (s.attachedId) return { id: s.attachedId, via: "attached" };
    const hit = pickTitleKey(s.entries, s.text);
    return hit ? { id: hit.id, via: "match" } : null;
  }

  // ---- a run in flight holds the translation ---------------------------------
  //
  // A workflow run drives a conversation by machine: it sends, waits for the
  // answer, takes the reply and pastes it into the NEXT chat. It takes that
  // reply from claude.ai's own copy control where it can — but its fallback is
  // the RENDERED message (src/workflow-run.js, harvestReply, via "dom"), and the
  // rendered message is precisely what the display translation rewrites. Real
  // names would ride the hand-off into the next chat, which is the one thing
  // the pseudonymization exists to prevent.
  //
  // So while a run is MOVING, the MESSAGES in the conversations it can reach
  // show the fakes, exactly as claude.ai wrote them. Only the messages: what
  // a run can carry is what it can READ, and the one thing it never reads off
  // the screen is a chat's title (the Chat rename asks the conversation API,
  // the Cowork one reads an aria-label, and the title a run writes is its own
  // name run through the key first — titlePlan above). Holding the titles
  // bought nothing and cost the reader the line naming the case, in the very
  // minutes a run was working it.
  //
  // And only the conversations the run has RECORDED among its own. There used
  // to be a second arm — every chat on the run's KEY, for the chat a run opened
  // a beat ago and hadn't recorded yet. It protected nothing: a conversation
  // gets a key only from a direct attachment (cum_pseudo_chats, which runs never
  // write) or from a run recording it, so a run's unrecorded chat has no key and
  // nothing translated to hold back. What it did reach was every OTHER chat on
  // the case — a finished run's, your own — which kept showing the fakes for as
  // long as any run on that case was moving (the owner's report: "it keeps
  // holding the key even after the run is finished").
  //
  // MOVING is the whole test, and the hold is DERIVED rather than stored: it is
  // only ever a reading of the run's own status, so a run that pauses, is held
  // out for an outage, fails, is canceled or finishes brings the real names
  // back by itself. Nothing has to remember to switch anything on again — the
  // state that could be left behind doesn't exist.
  //
  // And a hold can never outlive the automation that asked for it. A run still
  // claiming "running" whose driver has gone quiet — tab closed, worker died
  // mid-step — is a failure, and a failure turns the translation back on: past
  // the ceiling, a silent run holds nothing. The run's heartbeat is the signal
  // (workflow.js writes it every 20 seconds from the page that holds the step),
  // with lastProgressAt beside it, and the ceiling is deliberately looser than
  // the watchdog's own STALE_MS so a worker handover doesn't flicker the badge.
  const HOLD_STALE_MS = 5 * 60 * 1000;

  function runNamesConv(run, conv) {
    if (!conv) return false;
    const chats = (run && run.chats) || {};
    for (const id of Object.keys(chats)) {
      const url = chats[id] && chats[id].url;
      if (url && conversationKeyFromUrl(url) === conv) return true;
    }
    return false;
  }

  // runs: every run in the store. opts: { conv, now, beats, staleMs }. Answers
  // the moving run that recorded `conv`, or null.
  function runTranslationHold(runs, opts) {
    const o = opts || {};
    const now = typeof o.now === "number" ? o.now : Date.now();
    const staleMs = typeof o.staleMs === "number" ? o.staleMs : HOLD_STALE_MS;
    const beats = o.beats || {};
    for (const run of runs || []) {
      // Every other status is a run that is not going to paste anything: draft,
      // queued, held, paused, failed, canceled, done.
      if (!run || run.status !== "running") continue;
      const beat = typeof beats[run.id] === "number" ? beats[run.id] : 0;
      const at = Math.max(
        typeof run.lastProgressAt === "number" ? run.lastProgressAt : 0,
        beat
      );
      if (!(at > 0) || now - at > staleMs) continue; // nothing alive is driving it
      if (runNamesConv(run, o.conv))
        return { runId: run.id, name: String(run.name || "").trim(), via: "chat" };
    }
    return null;
  }

  // ---- what a hand-off can READ off the page ---------------------------------
  //
  // Every shape a rendered TURN takes on claude.ai: the union of the two
  // cascades src/workflow-run.js walks to find the assistant's answer and the
  // human's message. It lives here, beside the hold, because it is the same
  // decision the hold is about — what a run can pick up off the screen — and
  // the display translation has to prune EXACTLY that set before it rewrites
  // anything while a run is moving. Two lists that drifted apart would be a
  // real name riding a hand-off into the next chat through a turn shape only
  // one of them knew about, so the suite holds them together
  // (test/pseudo.test.js reads workflow-run.js and checks this covers it).
  //
  // A superset is fine and a subset is not: the run takes the FIRST selector
  // that matches anything, so a shape it can reach is a shape the prune must
  // already have.
  const ASSISTANT_TURN_SELECTORS = [
    '[data-testid="assistant-message"]',
    ".font-claude-response",
    ".font-claude-message",
    "[data-is-streaming]",
  ];
  const HUMAN_TURN_SELECTORS = [
    '[data-testid="user-message"]',
    ".font-user-message",
    '[data-testid="human-message"]',
  ];

  /** Both cascades as one selector — what a page-wide pass must not walk into. */
  function turnSelector() {
    return ASSISTANT_TURN_SELECTORS.concat(HUMAN_TURN_SELECTORS).join(",");
  }

  const api = {
    isKeyFileName,
    sheetsLookLikeKey,
    isPinnedSheet,
    appliedSheet,
    PARSE_VERSION,
    keyNeedsReparse,
    matchNothingNote,
    sampleFakes,
    headerIndex,
    isKeepCell,
    parseKey,
    keySignature,
    sameCaseKey,
    libraryIdFor,
    keyTitle,
    keyInPlay,
    keyLabel,
    keepKeyFacts,
    fakePartGuess,
    markablePseudonym,
    addPseudonym,
    unaddPseudonym,
    addedPseudonyms,
    unfakeKey,
    refakeKey,
    unfakedNames,
    unfakedChanged,
    realForFake,
    shiftSpots,
    maskSpots,
    spanAtOffset,
    isSpotKept,
    RECENT_KEYS,
    recentKeys,
    hiddenKeyCount,
    compile,
    translate,
    citationSpans,
    ownCaption,
    compileReals,
    compileForward,
    isCommonReal,
    isCapOnlyReal,
    keyCase,
    findReals,
    copyWarning,
    COPY_WARN_MAX,
    LAST_COPY_KEY,
    lastCopyRecord,
    copiedPasteHold,
    copiedPasteClean,
    keyLettingThrough,
    pastedSpots,
    copiedPasteNote,
    workflowPasteKeys,
    unfakeInLibrary,
    workflowPasteHold,
    workflowPasteNote,
    runChatPasteHold,
    runChatPasteNote,
    compileTypeahead,
    endingReal,
    swapsOnSpace,
    sendSwaps,
    swappedText,
    mirrorCase,
    mirrorQuotes,
    caseShape,
    applyCase,
    lawReportKind,
    isLawReport,
    buildMatcher,
    conversationKeyFromUrl,
    conversationFromUrl,
    isConversationKey,
    caseNumbers,
    uncoveredCaseNumbers,
    caseNumberGate,
    nameCleaner,
    titlePlan,
    docTitleParts,
    matchedValues,
    isDistinctiveFake,
    claimsTitle,
    pickTitleKey,
    titleKeyFor,
    runTranslationHold,
    HOLD_STALE_MS,
    ASSISTANT_TURN_SELECTORS,
    HUMAN_TURN_SELECTORS,
    turnSelector,
    fold,
    foldQuotes,
    draftSpans,
    draftWarnSig,
    sendHold,
    sendHoldNote,
    SEND_HOLD_HEAD,
    pasteHold,
    cleanPaste,
    pasteNote,
    pasteMissNote,
    PASTE_HEAD,
    RELEASE_INPUT_WATCH_MS,
    releaseDeadline,
    releaseNext,
    releaseNote,
    releaseNoticeShown,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CUMPseudo = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
