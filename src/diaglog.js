/**
 * Claude Usage Meter — the diagnostics log (pure).
 *
 * What a workflow run did, step by step, kept so that when one goes wrong
 * there is a record of HOW: which conversation each step was given, which tab
 * and window it ran in, what the page found there, how the send went, where the
 * reply came from, and why it stopped. The owner (2026-12-04): "develop some
 * kind of diagnostics log that can show how things went wrong. It cannot
 * include any real values from the pseudonym key, including the case name or
 * number."
 *
 * SO NOTHING ABOUT THE CASE GOES IN, and that is enforced three ways:
 *
 *   1. Shape. An entry is built from fields: ids, counts, durations, flags and
 *      claude.ai addresses reduced to their path (a conversation's uuid says
 *      nothing about a case). Fields that carry a matter's words by nature —
 *      a run's name, a prompt, a reply, a file name, a case folder, a title,
 *      an eCourt address — are DROPPED by name (DENY), whatever is in them.
 *   2. Scrub at write. Every string that is kept (an error, a note) passes
 *      through scrub(): every case number (both LASC shapes) becomes
 *      "[case no.]", and every real value of every key in the library, and
 *      every run's own name and case folder, becomes "[redacted]".
 *   3. Scrub again at export, against the library as it is THEN — a key loaded
 *      after an entry was written can name something the write-time scrub
 *      could not have known.
 *
 * A case is still told apart from another without naming it: an entry may
 * carry a `caseTag`, a salted hash of the case folder made with a salt that
 * never leaves this browser, and the export replaces each tag with "case 1",
 * "case 2" in order of appearance — so even the salted hash stays home.
 *
 * Pure: no chrome, no DOM. The worker writes (one writer, so entries are never
 * lost to two tabs' read-modify-write) and the Options page reads and exports.
 */
(function (root) {
  "use strict";

  const KEY = "cum_diag_log";
  const SALT_KEY = "cum_diag_salt";
  const MAX_ENTRIES = 4000;
  const MAX_STRING = 400;
  const KIND = "claude-usage-meter/diagnostics";
  const VERSION = 1;

  // Fields dropped whatever they hold: each is, by nature, the matter's words.
  const DENY = new Set([
    "name", "runName", "title", "chatTitle", "templateName",
    "text", "prompt", "reply", "lastReply", "paste", "pasteText",
    "file", "files", "fileName", "fileNames", "docs", "docNames",
    "folder", "folderName", "caseName", "caseNumber", "case", "matter",
    "ecourtUrl", "caseWindowUrl", "caseUrl", "path", "rel",
    "key", "keyName", "real", "reals", "fake", "fakes",
  ]);

  const CASE_NO_RES = [
    /\b\d{2}[A-Za-z]{4}\d{5}\b/g, // 23STCV12345
    /\b[A-Za-z]{2}\d{6}\b/g, // BC123456 (pre-2018)
  ];

  function str(v) {
    return v == null ? "" : String(v);
  }
  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // ---- what must never appear --------------------------------------------

  /**
   * Every value the log must not carry: each key's real values (its rows and
   * its warnings), and each run's own name and case folder. Values under three
   * characters are left out — a two-letter real would turn every log line to
   * confetti, and the case-number scrub does not depend on this list.
   * `keys` is the library ({id: key}); `runs` an array of runs.
   */
  // The words the log itself is written in. A real value's word that is one
  // of these is not scrubbed on its own (the whole value still is), or every
  // line would lose its grammar to a party called "Model Page Corp".
  const LOG_WORDS = new Set((
    "about after again attached attachment attachments before chat chats control conversation " +
    "copy document documents drop editor enter error file files found from input into landed " +
    "message model none page pressed project prompt reply sent send step steps still that their " +
    "there this upload uploads visible when with without could would should tab tabs window run runs " +
    "case cases court"
  ).split(" "));

  function secretsFrom(keys, runs, master) {
    const set = new Set();
    const add = (v) => {
      const t = str(v).replace(/\s+/g, " ").trim();
      if (t.length < 3) return;
      set.add(t);
      // And each word of four letters or more on its own, so a short form
      // the key has no row for ("Burger King" of "Burger King, Inc.") is
      // taken out word by word.
      for (const w of t.split(/[^A-Za-z\u00C0-\u024F'’]+/)) {
        const word = w.replace(/^['’]+|['’]+$/g, "").replace(/['’]s$/i, "");
        if (word.length >= 4 && !LOG_WORDS.has(word.toLowerCase())) set.add(word);
      }
    };
    for (const id of Object.keys(keys || {})) {
      const k = keys[id];
      if (!k || typeof k !== "object") continue;
      for (const p of k.pairs || []) if (p) add(p.real);
      for (const w of k.warn || []) if (w) add(w.real);
      for (const u of k.unfaked || []) if (u) add(u.real);
      for (const a of k.added || []) if (a) add(a.real);
      add(k.name);
      add(k.caseHint);
      add(k.folder);
    }
    for (const r of runs || []) for (const v of runSecrets(r)) add(v);
    // The master key's cases: each one's number(s), real case name and rows.
    for (const c of (master && Array.isArray(master.cases) ? master.cases : [])) {
      if (!c) continue;
      add(c.caseNo);
      add(c.real);
      for (const n of c.numbers || []) add(n);
      for (const p of c.pairs || []) if (p) add(p.real);
    }
    return Array.from(set).sort((a, b) => b.length - a.length);
  }

  // A run's own words: its name (and the name without its date label or run
  // number), and the case folder, case name and case number PDF+ gave it.
  function runSecrets(run) {
    const r = run || {};
    const out = [];
    const nm = str(r.name).replace(/\s+/g, " ").trim();
    if (nm) {
      out.push(nm);
      const bare = nm
        .replace(/\s*\((?:re-run|run)\s*\d*\)\s*$/i, "")
        .replace(/^\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s*/, "")
        .trim();
      if (bare && bare !== nm) out.push(bare);
    }
    const o = r.pdfplusOrigin || {};
    out.push(str(o.folderName), str(o.caseName), str(o.caseNumber));
    return out.filter((v) => v.trim().length >= 3);
  }

  // The secrets as an index over words: a set of single words, and the
  // phrases filed by their first word. A library with a master key can hold
  // thousands of values and every string of every entry is scrubbed, so the
  // text is read once, word by word, rather than once per value. Matching is
  // on words alone — case, spacing and punctuation between them aside, and a
  // possessive "'s" ignored — which only ever scrubs MORE than an exact match.
  const WORD_RE = /[A-Za-z0-9\u00C0-\u024F]+(?:['’][A-Za-z\u00C0-\u024F]+)*/g;
  function wordKey(w) {
    return str(w).toLowerCase().replace(/['’]s$/, "").replace(/['’]/g, "");
  }
  function wordsIn(text) {
    const out = [];
    WORD_RE.lastIndex = 0;
    let m;
    while ((m = WORD_RE.exec(text))) out.push({ k: wordKey(m[0]), at: m.index, end: m.index + m[0].length });
    return out;
  }
  const compiled = new WeakMap();
  function indexOf(secrets) {
    if (!Array.isArray(secrets) || !secrets.length) return null;
    if (compiled.has(secrets)) return compiled.get(secrets);
    const single = new Set();
    const phrases = new Map();
    for (const sec of secrets) {
      const ws = wordsIn(str(sec)).map((w) => w.k).filter(Boolean);
      if (!ws.length) continue;
      if (ws.length === 1) {
        single.add(ws[0]);
        continue;
      }
      if (!phrases.has(ws[0])) phrases.set(ws[0], []);
      phrases.get(ws[0]).push(ws);
    }
    for (const list of phrases.values()) list.sort((a, b) => b.length - a.length);
    const idx = { single: single, phrases: phrases };
    compiled.set(secrets, idx);
    return idx;
  }

  /**
   * `text` with every case number and every secret taken out. Case- and
   * spacing-insensitive, so "ACME  corp" goes the way "Acme Corp" does.
   */
  function scrub(text, secrets) {
    let s = str(text);
    if (!s) return s;
    for (const re of CASE_NO_RES) {
      re.lastIndex = 0;
      s = s.replace(re, "[case no.]");
    }
    const idx = indexOf(secrets);
    if (!idx) return s;
    const ws = wordsIn(s);
    const cuts = [];
    for (let i = 0; i < ws.length; i++) {
      let took = 0;
      for (const ph of idx.phrases.get(ws[i].k) || []) {
        if (i + ph.length > ws.length) continue;
        let ok = true;
        for (let j = 1; j < ph.length && ok; j++) ok = ws[i + j].k === ph[j];
        if (ok) {
          took = ph.length;
          break;
        }
      }
      // A single word is a name only where it is written as one: capitalised
      // (or a number). The log's own prose is lowercase, and with a master
      // key's worth of real values split into words, a case-blind match took
      // "running", "opened", "user", "tool" and "claude" out of
      // every line (the owner's Dec 9 export). Phrases still match case-blind.
      if (!took && idx.single.has(ws[i].k) && !/^[a-z\u00DF-\u00FF]/.test(s.charAt(ws[i].at))) took = 1;
      if (took) {
        cuts.push([ws[i].at, ws[i + took - 1].end]);
        i += took - 1;
      }
    }
    for (let c = cuts.length - 1; c >= 0; c--) s = s.slice(0, cuts[c][0]) + "[redacted]" + s.slice(cuts[c][1]);
    return s;
  }

  // ---- shapes ------------------------------------------------------------

  /**
   * A claude.ai address reduced to what a diagnosis needs: the path, with its
   * conversation or project id. No query, no hash (the hash can carry a
   * marker). Anything not on claude.ai is reduced to its kind alone — an
   * eCourt address names the case.
   */
  function urlShape(href) {
    const h = str(href);
    if (!h) return "";
    let u;
    try {
      u = new URL(h);
    } catch (e) {
      return h.charAt(0) === "/" ? h.split(/[?#]/)[0].slice(0, 160) : "(not a url)";
    }
    if (/(^|\.)claude\.ai$/i.test(u.hostname)) return u.pathname.slice(0, 160) || "/";
    if (/lacourt\.org$/i.test(u.hostname)) return "(eCourt page)";
    if (u.protocol === "chrome-extension:") return "(extension page)";
    return "(" + u.hostname + ")";
  }

  // A short handle for a run: the start of its id, which is random.
  function runHandle(runId) {
    const s = str(runId).replace(/[^A-Za-z0-9]/g, "");
    return s ? s.slice(0, 8) : "";
  }

  // A salted 32-bit FNV-1a, as hex. Only ever compared with tags from this
  // browser, and replaced by an ordinal at export.
  function caseTag(folderName, salt) {
    const t = str(folderName).replace(/\s+/g, " ").trim().toLowerCase();
    if (!t || !salt) return "";
    const s = str(salt) + "|" + t;
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8);
  }

  /**
   * One field's value, made safe: numbers, booleans and null as they are;
   * strings scrubbed and capped; arrays and plain objects one level deep, the
   * same way (nested objects deeper than that are dropped).
   */
  function cleanValue(v, secrets, depth) {
    if (v == null) return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    if (typeof v === "boolean") return v;
    if (typeof v === "string") {
      const s = scrub(v, secrets);
      return s.length > MAX_STRING ? s.slice(0, MAX_STRING) + "…" : s;
    }
    if ((depth || 0) >= 2) return undefined;
    if (Array.isArray(v)) {
      return v.slice(0, 40).map((x) => cleanValue(x, secrets, (depth || 0) + 1)).filter((x) => x !== undefined);
    }
    if (typeof v === "object") return cleanFields(v, secrets, (depth || 0) + 1);
    return undefined;
  }

  function cleanFields(fields, secrets, depth) {
    const out = {};
    for (const k of Object.keys(fields || {})) {
      if (DENY.has(k)) continue;
      // An address goes in by its shape alone.
      if (/(?:^url$|Url$|^href$|^at$|^from$|^to$)/.test(k) && typeof fields[k] === "string") {
        out[k] = urlShape(fields[k]);
        continue;
      }
      const v = cleanValue(fields[k], secrets, depth || 0);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }

  /** A log entry: { t, kind, ...fields }, every field made safe. */
  function makeEntry(kind, fields, secrets, now) {
    const f = cleanFields(fields || {}, secrets, 0);
    if (f.run) f.run = runHandle(f.run);
    if (f.fromRun) f.fromRun = runHandle(f.fromRun);
    return Object.assign({ t: typeof now === "number" ? now : Date.now(), kind: str(kind).slice(0, 40) }, f);
  }

  // The log is stored in PARTS of PART_SIZE entries, one key each, with the
  // list of parts under PARTS_KEY. It was one array under KEY: a megabyte at
  // 4,000 entries, rewritten whole for every few lines, and Chrome hands each
  // storage write, old value and new, to every open claude.ai tab. Only the
  // newest part is written now.
  const PARTS_KEY = "cum_diag_parts";
  const PART_PREFIX = "cum_diag_part_";
  const PART_SIZE = 100;
  function partKey(n) {
    return PART_PREFIX + n;
  }

  /**
   * What to write to add `entries`, given the list of parts, the newest part
   * and (once, on the way over) the old single array. Answers { set, remove }.
   * The oldest parts go once the rest hold MAX_ENTRIES.
   */
  function appendParts(index, tail, entries, legacy, max) {
    const cap = max || MAX_ENTRIES;
    const old = (Array.isArray(index) ? index : []).slice();
    const parts = old.slice();
    const set = {};
    const remove = [];
    let n = parts.length ? parts[parts.length - 1] : -1;
    let cur = parts.length && Array.isArray(tail) ? tail.slice() : [];
    let add = entries || [];
    if (Array.isArray(legacy)) {
      // Before any part was written, so in front of everything.
      if (!parts.length) add = legacy.concat(add);
      remove.push(KEY);
    }
    for (const e of add) {
      if (n < 0 || cur.length >= PART_SIZE) {
        n++;
        parts.push(n);
        cur = [];
      }
      cur.push(e);
      set[partKey(n)] = cur;
    }
    while (parts.length > 1 && (parts.length - 2) * PART_SIZE + cur.length >= cap) {
      const k = partKey(parts.shift());
      delete set[k];
      remove.push(k);
    }
    if (parts.length !== old.length || parts[0] !== old[0]) set[PARTS_KEY] = parts;
    return { set: set, remove: remove };
  }

  /** The whole log, oldest first, out of what storage answered. */
  function readParts(store) {
    const s = store || {};
    let out = [];
    for (const n of s[PARTS_KEY] || []) out = out.concat(s[partKey(n)] || []);
    if (!out.length && Array.isArray(s[KEY])) out = s[KEY];
    return out.length > MAX_ENTRIES ? out.slice(out.length - MAX_ENTRIES) : out;
  }

  // ---- out of the browser --------------------------------------------------

  /**
   * The file a person can hand over: every entry scrubbed again against the
   * library as it is now, case tags turned into "case 1", "case 2"…, and a
   * summary of each run the entries mention (status, steps, the
   * conversations it recorded — no names).
   */
  function toExport(log, opts) {
    const o = opts || {};
    const secrets = o.secrets || [];
    const tags = new Map();
    const tagOf = (t) => {
      if (!t) return t;
      if (!tags.has(t)) tags.set(t, "case " + (tags.size + 1));
      return tags.get(t);
    };
    const entries = (log || []).filter((e) => e && typeof e === "object").map((e) => {
      const rest = Object.assign({}, e);
      delete rest.t;
      delete rest.kind;
      const c = makeEntry(e.kind, rest, secrets, e.t);
      if (c.caseTag) c.caseTag = tagOf(c.caseTag);
      return c;
    });
    const runs = (o.runs || []).map((r) => runSummary(r, secrets, o.salt, tagOf));
    return {
      kind: KIND,
      version: VERSION,
      exportedAt: new Date(typeof o.now === "number" ? o.now : Date.now()).toISOString(),
      extensionVersion: str(o.extensionVersion),
      note:
        "No real values from any pseudonym key, no case names or numbers, no run names, prompts, replies or file names. " +
        "Runs are identified by the start of their id; cases by an ordinal within this file.",
      runs: runs,
      entries: entries,
    };
  }

  /** What a run's record says, minus everything about the matter. */
  function runSummary(run, secrets, salt, tagOf) {
    const r = run || {};
    const chats = {};
    for (const id of Object.keys(r.chats || {})) {
      const c = r.chats[id] || {};
      chats[id] = { url: urlShape(c.url), sentAt: typeof c.sentAt === "number" ? c.sentAt : null };
    }
    const plan = (r.plan && r.plan.chats) || [];
    const tag = r.pdfplusOrigin ? caseTag(r.pdfplusOrigin.folderName, salt) : "";
    return cleanFields(
      {
        run: runHandle(r.id),
        status: r.status,
        phase: r.phase,
        stepIndex: r.stepIndex,
        totalSteps: r.totalSteps,
        runNumber: (r.rerunCount || 0) + 1,
        createdAt: r.createdAt,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        trigger: r.trigger && r.trigger.type,
        fromPdfPlus: !!r.pdfplusOrigin,
        caseTag: tag && tagOf ? tagOf(tag) : null,
        windowId: r.windowId,
        newWindow: !!r.newWindow,
        chatIds: plan.map((c) => c && c.id),
        chats: chats,
        error: r.error,
      },
      secrets,
      0
    );
  }

  /**
   * What changed between two stored copies of a run, as log entries'
   * { kind, fields } — whoever wrote it (the worker, or the page running a
   * step). A new run, a status or phase change, a step reached, a conversation
   * recorded for a chat (or changed: the thing to read when one run's A turns
   * up in another), an error, a window settled.
   */
  function runChanges(prev, next) {
    const out = [];
    if (!next) {
      if (prev && prev.id) out.push({ kind: "run.removed", fields: { run: prev.id } });
      return out;
    }
    const p = prev || null;
    const n = next;
    const base = { run: n.id };
    if (!p) {
      out.push({
        kind: "run.new",
        fields: Object.assign({}, base, {
          status: n.status,
          trigger: n.trigger && n.trigger.type,
          totalSteps: n.totalSteps,
          chatIds: ((n.plan && n.plan.chats) || []).map((c) => c && c.id),
          runNumber: (n.rerunCount || 0) + 1,
          fromPdfPlus: !!n.pdfplusOrigin,
          newWindow: !!n.newWindow,
        }),
      });
    }
    const was = p || {};
    if (p && (was.status !== n.status || was.phase !== n.phase))
      out.push({
        kind: "run.status",
        fields: Object.assign({}, base, { status: n.status, phase: n.phase, wasStatus: was.status, wasPhase: was.phase, stepIndex: n.stepIndex }),
      });
    if (p && was.stepIndex !== n.stepIndex)
      out.push({ kind: "run.step", fields: Object.assign({}, base, { stepIndex: n.stepIndex, was: was.stepIndex, totalSteps: n.totalSteps }) });
    const pc = was.chats || {};
    const nc = n.chats || {};
    for (const id of Object.keys(nc)) {
      const a = (pc[id] && pc[id].url) || "";
      const b = (nc[id] && nc[id].url) || "";
      if (a !== b)
        out.push({
          kind: "run.chat",
          fields: Object.assign({}, base, { chat: id, url: urlShape(b), wasUrl: urlShape(a), replaced: !!a && !!b }),
        });
    }
    if (n.error && n.error !== was.error)
      out.push({ kind: "run.error", fields: Object.assign({}, base, { stepIndex: n.stepIndex, error: n.error }) });
    if (typeof n.windowId === "number" && n.windowId !== was.windowId)
      out.push({ kind: "run.window", fields: Object.assign({}, base, { windowId: n.windowId, was: typeof was.windowId === "number" ? was.windowId : null }) });
    return out;
  }

  /** A wave member's stored state changing: sent, and where it landed. */
  function memberChanges(key, prev, next) {
    const m = /^cum_wf_wave_(.+)_(\d+)$/.exec(str(key));
    if (!m || !next) return [];
    const p = prev || {};
    const out = [];
    if (next.sent !== p.sent || (next.url || "") !== (p.url || ""))
      out.push({
        kind: "wave.member",
        fields: { run: m[1], stepIndex: Number(m[2]), sent: !!next.sent, url: urlShape(next.url), wasUrl: urlShape(p.url) },
      });
    if (next.error && next.error !== p.error)
      out.push({ kind: "wave.error", fields: { run: m[1], stepIndex: Number(m[2]), error: next.error } });
    return out;
  }

  /** One line for the Options page's list. */
  function describe(e) {
    if (!e) return "";
    const d = new Date(e.t);
    const hh = ("0" + d.getHours()).slice(-2);
    const mm = ("0" + d.getMinutes()).slice(-2);
    const ss = ("0" + d.getSeconds()).slice(-2);
    const when = d.getMonth() + 1 + "/" + d.getDate() + " " + hh + ":" + mm + ":" + ss;
    const bits = [];
    for (const k of Object.keys(e)) {
      if (k === "t" || k === "kind") continue;
      const v = e[k];
      if (v == null || v === "") continue;
      bits.push(k + "=" + (typeof v === "object" ? JSON.stringify(v) : String(v)));
    }
    return when + "  " + e.kind + "  " + bits.join("  ");
  }

  const api = {
    KEY,
    SALT_KEY,
    MAX_ENTRIES,
    DENY,
    secretsFrom,
    runSecrets,
    scrub,
    urlShape,
    runHandle,
    caseTag,
    makeEntry,
    PARTS_KEY,
    PART_PREFIX,
    PART_SIZE,
    partKey,
    appendParts,
    readParts,
    toExport,
    runSummary,
    runChanges,
    memberChanges,
    describe,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CUMDiagLog = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
