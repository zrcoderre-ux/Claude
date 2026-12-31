/**
 * Claude Usage Meter — background service worker.
 *
 * Three responsibilities:
 *   1. Auto-continue keepalive: nudge claude.ai tabs to click "Continue" even
 *      when backgrounded (content-script timers throttle there).
 *   2. Scheduled sends: fire queued jobs at their set time, or when the usage
 *      window resets, by opening a claude.ai composer tab and driving it.
 *   3. Service status: poll status.claude.com so the pill can warn about an
 *      outage, and HOLD a scheduled send until Claude recovers.
 *   4. Workflow runs: walk a multi-chat workflow one step at a time, opening (or
 *      returning to) each chat's conversation and handing the last reply on to
 *      the next step.
 *
 * MV3 workers are short-lived, so a chrome.alarm keeps things ticking.
 */
// self.CUMJobs / CUMStatus / CUMWorkflow / CUMWfUsage / CUMUsageWarn / CUMPseudo
importScripts(
  "jobstore.js",
  "status.js",
  "workflow.js",
  // The diagnostics log: written here only, scrubbed of every key's real
  // values and every case name and number (see diaglog.js).
  "diaglog.js",
  "wfusage.js",
  "incognito.js",
  "cowork.js",
  "usagewarn.js",
  // The worker names conversations, and a chat's title is the one thing a run
  // SENDS that the pseudonymization never scrubbed — see chatTitleFor.
  // neverfake.js first: pseudo.js reads PDF-Linker's never-fake words off it.
  "neverfake.js",
  "pseudo.js",
  // The master key is kept up to date HERE, from the library's own storage
  // writes, rather than at each of the three places a key can be loaded. One
  // implementation, and it catches the fourth place too.
  "masterkey.js",
  // ...and for the same reason the library is RE-READ here when the parser
  // changes: the workbooks are kept beside it, and reparseKeys needs both to
  // heal a key loaded under an older reader. See reparseKeys.
  "xlsxread.js",
  "keyfile.js",
  // The Links button beside Ruling: which of a ruling's hrefs may open a tab.
  "tentative.js",
  // The runs as PDF+'s Home shows them (see "PDF+'s Home: the runs").
  "pdfplusstatus.js",
  // A run's PDF+ origin and the Next run button's request (src/pdfplus-run.js).
  "pdfplusrun.js"
);

const CFG_KEY = "cum_autocontinue";
const DL_CFG_KEY = "cum_autodownload"; // { enabled, max } — the file saver
const JOBS_KEY = "cum_jobs";
const WORKFLOWS_KEY = "cum_workflows";
const RUNS_KEY = "cum_wf_runs";
const WF_SEEDED_KEY = "cum_wf_seeded";
const WF_USAGE_KEY = "cum_wf_usage"; // workflow-attributed usage, by date
const STATE_KEY = "cum_state";
const STATUS_KEY = "cum_status"; // last status.claude.com snapshot
// The one "Go anyway" pass: good for every run, for the outage it was pressed
// through (see S.outagePass). Shared, not per run — the answer is about the
// outage, so a second run waiting on it is answered too.
const OUTAGE_PASS_KEY = "cum_outage_pass";
const STATUS_CFG_KEY = "cum_status_cfg"; // { warn, holdSends } — both default on
const WARN_KEY = "cum_warn"; // usage-pace warnings already fired (see usagewarn.js)
const WARN_CFG_KEY = "cum_warn_cfg"; // { enabled, dailyShare } — enabled defaults on
const PSEUDO_KEYS_KEY = "cum_pseudo_keys"; // id -> parsed key (see popup.js)
const MASTER_KEY = "cum_pseudo_master"; // { cases: [...] } — see masterkey.js
const PSEUDO_CHATS_KEY = "cum_pseudo_chats"; // conversation key -> key id
const KEEPALIVE = "cum-ac-keepalive";
const TIME_ALARM = "cum-job-time";
const RESET_ALARM = "cum-job-reset";
const STATUS_ALARM = "cum-status";
const BURST_MS = 5000;
const BURST_COUNT = 6;
const STATUS_POLL_MIN = 5; // normal cadence, minutes
const STATUS_POLL_HOT_MIN = 1; // while an outage is live or a job is held
// How long a remembered outage survives a status page we can no longer reach.
// Past that the reading degrades to "unknown", which holds nothing (fail open) —
// the meter must never become a second way for a send to silently not happen.
const STATUS_GRACE_MS = 15 * 60 * 1000;
// At fire time a poll-cadence-old reading isn't good enough; re-read if older.
const STATUS_FIRE_FRESH_MS = 60 * 1000;
// A run's window is maximized: claude.ai's compact layout can't render every
// block type and substitutes "This block is not supported on your current
// device", which the copy box then copies as if it were the reply. These
// bounds are the fallback for a window manager that won't maximize on request
// — deliberately larger than any ordinary display, because Chrome clamps them
// to the screen and that saves having to measure it.
const RUN_WINDOW_W = 4096;
const RUN_WINDOW_H = 2304;

const J = self.CUMJobs;
const S = self.CUMStatus;
const W = self.CUMWorkflow;
const CW = self.CUMCowork;
const U = self.CUMWfUsage;
const G = self.CUMIncognito;
const UW = self.CUMUsageWarn;

// ---- storage helpers ----------------------------------------------------
function get(keys) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(keys, (res) => resolve(res || {}));
    } catch (e) {
      resolve({});
    }
  });
}
function set(obj) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set(obj, resolve);
    } catch (e) {
      resolve();
    }
  });
}
// A write whose failure the caller hears (set() above answers the same either
// way, which is right for a write nothing can be done about).
function setOrThrow(obj) {
  return new Promise((resolve, reject) => {
    try {
      chrome.storage.local.set(obj, () => {
        const err = chrome.runtime.lastError;
        if (err) reject(Object.assign(new Error(err.message || "storage write failed"), { name: "StorageError" }));
        else resolve();
      });
    } catch (e) {
      reject(e);
    }
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function updateJob(id, patch) {
  const { [JOBS_KEY]: jobs } = await get(JOBS_KEY);
  const list = (jobs || []).map((j) => (j.id === id ? Object.assign({}, j, patch) : j));
  await set({ [JOBS_KEY]: list });
}

async function deleteJobFiles(job) {
  if (!job.files || !job.files.length) return;
  const keys = job.files.map((f) => J.fileKey(f.id));
  try {
    chrome.storage.local.remove(keys);
  } catch (e) {
    /* ignore */
  }
}

function notify(title, message) {
  try {
    if (!chrome.notifications) return;
    chrome.notifications.create({
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon128.png"),
      title,
      message: String(message || "").slice(0, 200),
    });
  } catch (e) {
    /* ignore */
  }
}

// ==== Usage-pace warnings ================================================
// The pill reports a reading; this decides what it has just earned. Serialized
// through warnQueue so the read-modify-write can't interleave with another
// tab's — see the message handler.
let warnQueue = Promise.resolve();

async function usageWarnFor(reading) {
  if (!UW) return [];
  const r = await get([WARN_KEY, WARN_CFG_KEY]);
  const cfg = r[WARN_CFG_KEY] || {};
  if (cfg.enabled === false) return []; // opted out; don't bank state either
  const out = UW.due(r[WARN_KEY] || UW.EMPTY, reading, cfg);
  await set({ [WARN_KEY]: out.state });
  for (const w of out.fire) notify(w.title, w.message);
  return out.fire;
}

// ==== Auto-continue keepalive ===========================================
// Any of the auto-clickers being on is reason to keep nudging: a backgrounded
// tab's own timers throttle, and each clicker has its own toggle — Allow-once
// independent of Continue's, and the file saver independent of both.
function acEnabled() {
  return new Promise((resolve) => {
    get([CFG_KEY, DL_CFG_KEY]).then((r) => {
      const c = r[CFG_KEY] || {};
      const d = r[DL_CFG_KEY] || {};
      resolve(!!(c.enabled || c.allowOnce || d.enabled));
    });
  });
}
function pollTabs() {
  try {
    chrome.tabs.query({ url: "https://claude.ai/*" }, (tabs) => {
      for (const t of tabs || []) {
        if (t.id == null) continue;
        try {
          chrome.tabs.sendMessage(t.id, "cum-ac-poll", () => void chrome.runtime.lastError);
        } catch (e) {
          /* ignore */
        }
      }
    });
  } catch (e) {
    /* ignore */
  }
}
async function acBurst() {
  if (!(await acEnabled())) return;
  pollTabs();
  let n = 1;
  const id = setInterval(async () => {
    if (n++ >= BURST_COUNT || !(await acEnabled())) return clearInterval(id);
    pollTabs();
  }, BURST_MS);
}

// ==== Claude service status ==============================================
// Polled here rather than in the content script for two reasons: one fetch
// serves every open tab, and a send can fire with no tab open at all — the gate
// below needs a reading it can get on its own.
let statusBusy = null; // in-flight refresh, so concurrent callers coalesce

// What claude.ai answers on when nothing says otherwise. Used to decide whether
// an outage confined to particular models is one of yours: a workflow that names
// no model isn't using "no model", it is using whatever your account is set to.
const DEFAULT_MODEL = "Opus 5";

async function statusCfg() {
  const c = (await get(STATUS_CFG_KEY))[STATUS_CFG_KEY] || {};
  return {
    warn: c.warn !== false,
    holdSends: c.holdSends !== false,
    defaultModel: (typeof c.defaultModel === "string" && c.defaultModel.trim()) || DEFAULT_MODEL,
  };
}

async function readStatus() {
  return (await get(STATUS_KEY))[STATUS_KEY] || null;
}

function statusHeadline(snap) {
  const lines = S.detailLines(snap);
  return lines.length ? lines.slice(0, 2).join(" — ") : S.shortLabel(snap);
}

async function refreshStatus() {
  if (statusBusy) return statusBusy;
  statusBusy = (async () => {
    const prev = await readStatus();
    let snap;
    try {
      const res = await fetch(S.SUMMARY_URL, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      snap = S.parseSummary(await res.json(), Date.now());
    } catch (e) {
      const err = (e && e.message) || String(e || "unreachable");
      // A status page we can't reach must not erase an outage we already know
      // about — a held job would then fire straight into it. Keep the last good
      // reading (its own fetchedAt, so the UI can say how old it is) until the
      // grace window runs out.
      if (prev && prev.ok && Date.now() - prev.fetchedAt < STATUS_GRACE_MS) {
        // fetchedAt stays put (it's the age of the data), checkedAt advances (it's
        // when we last tried) — so the poll cadence holds instead of retrying on
        // every worker start for as long as the status page is down.
        snap = Object.assign({}, prev, { error: err, checkedAt: Date.now() });
      } else {
        snap = S.unknown(err, Date.now());
      }
    }
    await set({ [STATUS_KEY]: snap });
    // The outage a Go anyway was given for has ended: the next one asks again.
    await dropSpentPass(snap);

    const wasBlocking = !!(prev && prev.ok && prev.blocking);
    const nowBlocking = !!(snap.ok && snap.blocking);
    const cfg = await statusCfg();
    if (cfg.warn && nowBlocking && !wasBlocking) {
      notify("Claude is having problems", statusHeadline(snap));
    } else if (cfg.warn && wasBlocking && !nowBlocking) {
      notify("Claude is back", S.shortLabel(snap));
    }
    return snap;
  })();
  try {
    return await statusBusy;
  } finally {
    statusBusy = null;
  }
}

async function readOutagePass() {
  return (await get(OUTAGE_PASS_KEY))[OUTAGE_PASS_KEY] || null;
}
async function dropSpentPass(snap) {
  const pass = await readOutagePass();
  if (S.passSpent(pass, snap)) await set({ [OUTAGE_PASS_KEY]: null });
}

// A reading fresh enough to gate a send on, fetched now if need be.
async function statusForGate() {
  const snap = await readStatus();
  if (snap && !S.isStale(snap, Date.now(), STATUS_FIRE_FRESH_MS)) return snap;
  return refreshStatus();
}

// Only refresh when the stored reading has actually aged out. This runs on every
// worker start, and the keepalive restarts the worker every 30 seconds — polling
// unconditionally would hammer status.claude.com.
async function refreshStatusIfStale() {
  const snap = await readStatus();
  const hot = !!(snap && snap.ok && snap.blocking);
  const every = (hot ? STATUS_POLL_HOT_MIN : STATUS_POLL_MIN) * 60 * 1000;
  if (S.isDuePoll(snap, Date.now(), every)) return refreshStatus();
  return snap;
}

function getAlarm(name) {
  return new Promise((resolve) => {
    try {
      chrome.alarms.get(name, (a) => resolve(a || null));
    } catch (e) {
      resolve(null);
    }
  });
}

// Poll faster while an outage is live or a job is stuck behind one, so a held
// send goes out within a minute of Claude recovering instead of up to five.
async function ensureStatusAlarm(hot) {
  let want = !!hot;
  if (hot == null) {
    const snap = await readStatus();
    const jobs = (await get(JOBS_KEY))[JOBS_KEY] || [];
    const runs = await readRuns();
    want =
      !!(snap && snap.ok && snap.blocking) ||
      J.hasHeldJobs(jobs) ||
      W.heldRuns(runs).length > 0;
  }
  const period = want ? STATUS_POLL_HOT_MIN : STATUS_POLL_MIN;
  // Creating an alarm RESETS its countdown, and this is called on every worker
  // start — which the 30-second keepalive triggers over and over. Re-creating it
  // blindly would push the poll out forever and it would never fire, so only
  // touch it when it's missing or on the wrong cadence.
  const existing = await getAlarm(STATUS_ALARM);
  if (existing && existing.periodInMinutes === period) return;
  try {
    chrome.alarms.create(STATUS_ALARM, { periodInMinutes: period });
  } catch (e) {}
}

// ==== Scheduled sends ====================================================
let running = false;

function waitTabComplete(tabId, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      try {
        chrome.tabs.onUpdated.removeListener(listener);
      } catch (e) {}
      resolve(ok);
    };
    function listener(id, info) {
      if (id === tabId && info.status === "complete") done(true);
    }
    try {
      chrome.tabs.onUpdated.addListener(listener);
      chrome.tabs.get(tabId, (t) => {
        if (chrome.runtime.lastError) return done(false);
        if (t && t.status === "complete") done(true);
      });
    } catch (e) {
      done(false);
    }
    setTimeout(() => done(true), timeoutMs || 30000);
  });
}

async function sendRun(tabId, jobId) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await chrome.tabs.sendMessage(tabId, { type: "cum-run-job", jobId });
      if (res) return res;
    } catch (e) {
      /* content script maybe not ready yet */
    }
    await sleep(1500);
  }
  return { ok: false, error: "no response from page (content script not ready?)" };
}

// All open claude.ai tabs, across every window type — normal browser windows
// AND installed-PWA app windows (windowType "app"). Some Chrome versions omit
// app windows from an unfiltered query, so we union a few explicit queries.
async function claudeTabs() {
  const seen = new Map();
  const queries = [
    { url: "https://claude.ai/*" },
    { url: "https://claude.ai/*", windowType: "app" },
    { url: "https://claude.ai/*", windowType: "normal" },
    { url: "https://claude.ai/*", windowType: "popup" },
  ];
  for (const q of queries) {
    const tabs = await new Promise((res) => {
      try {
        chrome.tabs.query(q, (t) => {
          void chrome.runtime.lastError; // invalid windowType combos just no-op
          res(t || []);
        });
      } catch (e) {
        res([]);
      }
    });
    for (const t of tabs) if (t && t.id != null) seen.set(t.id, t);
  }
  return Array.from(seen.values());
}

// Find an already-open tab showing this conversation (browser tab or PWA).
async function findChatTab(chatUrl) {
  if (!chatUrl) return null;
  const want = J.targetUrl({ chatUrl });
  for (const t of await claudeTabs()) {
    if (t.url && J.sameConversationUrl(t.url, want)) return t;
  }
  return null;
}

// Hold this job if Claude is down, rather than driving files and a prompt into a
// composer that can't send them. `opts.force` is an explicit "Run now" — the
// operator overriding the gate — and never holds.
async function outageGate(job, opts) {
  const cfg = await statusCfg();
  if (!cfg.holdSends || (opts && opts.force)) return { hold: false };
  const o = opts || {};
  const snap = await statusForGate();
  // Only workflow runs carry the shared Go anyway pass (opts.usePass); a
  // scheduled send has no Go anyway button and still waits.
  const pass = o.usePass ? await readOutagePass() : null;
  const decision = S.holdDecision(snap, {
    enabled: true,
    heldSince: typeof job.heldSince === "number" ? job.heldSince : null,
    // A run's "Go anyway": good for the outage it was pressed through only.
    pass,
    // The model this particular piece of work would answer on. An outage the
    // status page attributes to other models isn't one that stops it. Work
    // that names none is on whatever your account is set to, which is the
    // point of the default — falling back to null here would mean a plain
    // scheduled send waits out every model-specific outage.
    model: S.modelKey(o.model || cfg.defaultModel),
    now: Date.now(),
  });
  // The outage it was given for is over: the caller drops it, so the next one
  // holds the run as if Go anyway had never been pressed.
  if (S.passSpent(pass, snap)) await set({ [OUTAGE_PASS_KEY]: null });
  return decision;
}

async function executeJob(job, opts) {
  const gate = await outageGate(job, opts);
  if (gate.hold) {
    const firstHold = job.status !== "waiting";
    await updateJob(job.id, {
      status: "waiting",
      heldSince: typeof job.heldSince === "number" ? job.heldSince : Date.now(),
      holdReason: gate.reason,
      error: null,
    });
    if (firstHold) {
      notify(
        "Scheduled send is waiting",
        (job.name ? job.name + " — " : "") +
          "holding until Claude recovers (" + gate.reason + ")."
      );
    }
    ensureStatusAlarm(true); // poll hard so it goes out as soon as this clears
    return;
  }
  // Waited out the ceiling: go anyway, but say so — a queued send that never
  // leaves is its own failure.
  const heldNote = gate.expired
    ? "sent after waiting " + S.fmtWaited(gate.waitedMs) + " for " + gate.reason
    : // Or not held at all, because the outage is confined to models this send
      // isn't using — worth saying, since the pill is showing an outage warning
      // at the same moment.
      gate.spared
      ? "sent during an outage confined to " + gate.spared
      : null;

  await updateJob(job.id, {
    status: "running",
    firedAt: Date.now(),
    error: null,
    heldSince: null,
    holdReason: null,
  });
  const url = J.targetUrl(job);
  let tab = null;
  let createdTab = false;

  // For a "this chat" target, reuse the tab/PWA window already on that
  // conversation rather than opening a duplicate. New-chat and project targets
  // always open fresh (that's the point — a new conversation).
  if (job.chatUrl) {
    try {
      tab = await findChatTab(job.chatUrl);
    } catch (e) {
      tab = null;
    }
  }
  if (!tab) {
    try {
      tab = await chrome.tabs.create({ url, active: false });
      createdTab = true;
    } catch (e) {
      await updateJob(job.id, { status: "error", error: "could not open tab" });
      notify("Scheduled send failed", "Could not open a claude.ai tab.");
      return;
    }
  }
  await waitTabComplete(tab.id, 30000);
  await sleep(createdTab ? 2500 : 800); // a fresh tab needs the SPA to render
  let res = await sendRun(tab.id, job.id);
  // If the page never answered, its content script may be stale (the extension
  // was reloaded/updated while this tab stayed open) — reload the tab to inject
  // fresh scripts and try once more before giving up.
  if (res && !res.ok && /no response from page/.test(res.error || "")) {
    try {
      await chrome.tabs.reload(tab.id);
      await waitTabComplete(tab.id, 30000);
      // `complete` is the document, not the app: a Cowork page keeps booting
      // its sandbox well past it, too busy to answer a message.
      await sleep(8000);
      res = await sendRun(tab.id, job.id);
    } catch (e) {
      /* keep the original failure */
    }
  }
  if (res && res.ok) {
    const note = [heldNote, res.note].filter(Boolean).join(" · ") || null;
    await updateJob(job.id, { status: "done", note });
    await deleteJobFiles(job);
    const base = job.name || "Your scheduled message was sent.";
    notify("Sent to Claude", note ? base + " (" + note + ")" : base);
  } else {
    await updateJob(job.id, { status: "error", error: (res && res.error) || "unknown" });
    notify("Scheduled send failed", (res && res.error) || "See the extension options.");
  }
}

// Run any due jobs, one at a time (avoid opening many tabs at once). "hold"
// retries the jobs an outage parked — their trigger already fired, so the status
// poll is the only thing that will wake them.
async function runJobs(kind /* "time" | "reset" | "hold" */) {
  if (running) return;
  running = true;
  try {
    const now = Date.now();
    const { [JOBS_KEY]: jobs } = await get(JOBS_KEY);
    const list = jobs || [];
    const due =
      kind === "hold"
        ? J.heldJobs(list)
        : kind === "reset"
        ? J.pendingResetJobs(list)
        : J.dueTimeJobs(list, now);
    for (const job of due) {
      // Re-read to respect any cancellation between iterations.
      const fresh = J.getJob((await get(JOBS_KEY))[JOBS_KEY] || [], job.id);
      if (J.isQueued(fresh)) await executeJob(fresh);
    }
  } finally {
    running = false;
  }
  await reschedule();
}

// (Re)create alarms for the next time trigger and the reset trigger. Scheduled
// sends and workflow runs share both alarms — they answer the same two
// questions, "what's the soonest clock trigger" and "is anything waiting for the
// usage window to roll over".
async function reschedule() {
  const { [JOBS_KEY]: jobs, [STATE_KEY]: state } = await get([JOBS_KEY, STATE_KEY]);
  const list = jobs || [];
  const runs = await readRuns();

  const times = [
    J.nextTimeTrigger(list, Date.now()),
    W.nextRunTrigger(runs, Date.now()),
    // A run held by a timed pause step wakes on the same alarm.
    W.nextClockResume(runs, Date.now()),
  ].filter((t) => typeof t === "number");
  const nextTime = times.length ? Math.min.apply(null, times) : null;
  try {
    chrome.alarms.clear(TIME_ALARM);
    if (nextTime != null) {
      chrome.alarms.create(TIME_ALARM, { when: Math.max(Date.now() + 1000, nextTime) });
    }
  } catch (e) {}

  try {
    chrome.alarms.clear(RESET_ALARM);
    const resetAt = state && state.resetAt;
    const wantsReset = J.hasPendingResetJobs(list) || W.pendingResetRuns(runs).length > 0;
    // A run that paused for usage wakes on the same alarm, but not necessarily
    // at the same time: it may be the WEEKLY window it ran out of, which resets
    // long after the 5-hour one. Whichever comes first is when the worker needs
    // to be awake — it decides what is actually due once it is.
    const wakeAt = [
      wantsReset && typeof resetAt === "number" ? resetAt : null,
      W.nextUsageResume(runs),
    ].filter((t) => typeof t === "number" && t > Date.now());
    if (wakeAt.length) {
      // Fire shortly after the window resets so fresh usage is available.
      chrome.alarms.create(RESET_ALARM, { when: Math.min.apply(null, wakeAt) + 5000 });
    } else if (W.usageWaitingRuns(runs).length) {
      // Waiting on a window whose reset time the meter never gave us. Keep a
      // slow heartbeat rather than nothing at all: a run that quietly never
      // resumed would be worse than one that checked every half hour.
      chrome.alarms.create(RESET_ALARM, { when: Date.now() + 30 * 60 * 1000 });
    }
  } catch (e) {}

  // A held job wants the fast status cadence; nothing held drops back to slow.
  await ensureStatusAlarm(null);
}

// ==== Workflow runs ======================================================
// A run walks its workflow's steps: post the composed message into that step's
// chat, wait for Claude to finish, carry the reply into the next step. The tab's
// content script (src/workflow-run.js) owns the step and writes its result to
// storage, so the worker dying mid-step costs nothing — the pickup pass below
// finds the run again and continues from wherever it actually got to.
const drivingRuns = new Set();

// Runs live one per storage key (see workflow.js), so two runs going at once
// can't overwrite each other's progress.
async function readRunIds() {
  return (await get(W.RUN_IDS_KEY))[W.RUN_IDS_KEY] || [];
}
async function readRuns() {
  const ids = await readRunIds();
  if (!ids.length) return [];
  const store = await get(ids.map(W.runKey));
  return ids.map((id) => store[W.runKey(id)]).filter(Boolean);
}
async function readRun(id) {
  const k = W.runKey(id);
  return (await get(k))[k] || null;
}
// What a run's conversation is called, with the matter's real names swapped for
// the key's fakes on the way out. Answers { title, held }: the title to send,
// or null with `held` saying why nothing is being sent.
//
// A run is named for its matter, because that is what makes one run's chats
// findable among a year of them — and claude.ai's sidebar is not this browser.
// Titling a conversation "8.11.26 Rasho MSJ" would hand Claude the real case
// name in the very run whose every uploaded paper was scrubbed of it, and it
// would stay handed over: a title is stored, synced and searchable.
//
// The key is the run's own, or its GROUP's (a group is one matter and a matter
// has one key — W.runPseudoKey settles it), which is the same key the papers
// were scrubbed with. Only the values the key knows are swapped, so the promise
// is exactly the key's own reach.
//
// Where the matter has NO key, the run's name goes as typed: there are no fakes
// to use, and there is nothing here to protect. Where it HAS one and the swap
// can't be made — the key library wouldn't read, the module isn't there — the
// chat is left unnamed and the run SAYS SO. A title that quietly went out with
// the real name in it is the one outcome this must never have.
// The matter's pseudonym key: its own, or its GROUP's (a group is one matter
// and a matter has one key — W.runPseudoKey settles it). `looked` says the key
// library answered at all, which is not the same as "no key": everything that
// reads this treats "couldn't tell" as a reason to stop, never as a clear run.
async function runKeyRecord(run) {
  let keyId = run && run.pseudoKeyId ? run.pseudoKeyId : null;
  try {
    const res = await get(["cum_pseudo_keys", "cum_run_groups"]);
    if (!keyId && run) keyId = W.runPseudoKey(run, await readRuns(), res.cum_run_groups || []);
    return { keyId: keyId, key: keyId ? (res.cum_pseudo_keys || {})[keyId] || null : null, looked: true };
  } catch (e) {
    return { keyId: keyId, key: null, looked: false };
  }
}

// The case-number gate: may this run go out at all?
//
// A party's name reaching claude.ai is a leak; the CASE NUMBER is the whole
// case — unique, public and searchable, so one of them turns a pseudonymized
// draft back into the matter it came from whatever the names were changed to.
// So a run whose name carries one goes nowhere unless the matter's key
// replaces it. P.caseNumberGate owns the decision and the words; this reads the
// key and hands over the names the run could write into a chat title.
//
// A refusal, not a hold: it never waits for anything, and what it answers is
// said out loud where the run is (an error on the run, a notification) with
// both remedies in it — load a key carrying the number, or take the number out
// of the run's name. Nothing here can sit quietly stuck, which is the reason
// the other gates in this file need ceilings and this one does not.
async function caseNumberBlock(run, src) {
  const P = self.CUMPseudo;
  if (!P)
    return (
      "the pseudonym module is not loaded, so this run's name could not be checked for a " +
      "case number — a run whose name carries a real case number does not go out"
    );
  const rec = await runKeyRecord(run);
  const gate = P.caseNumberGate({
    names: W.titleNames(run, src),
    key: rec.key,
    looked: rec.looked,
  });
  return gate.ok ? null : gate.why;
}

async function chatTitleFor(run, chatName) {
  const P = self.CUMPseudo;
  const unnamed = (why) => ({
    title: null,
    held: "left this chat unnamed: " + why + " — the real name is not going into a chat title",
  });
  // Same importScripts as everything else here, so a worker missing it is a
  // worker that is broken — and a broken worker must not be how a real name
  // reaches a chat title.
  if (!P) return unnamed("the pseudonym module is not loaded");
  const rec = await runKeyRecord(run);
  const plan = P.titlePlan({ looked: rec.looked, keyId: rec.keyId, key: !!rec.key });
  if (plan.mode === "hold") return unnamed(plan.why);
  return {
    title: W.chatTitle(run, chatName, plan.mode === "clean" ? P.nameCleaner(rec.key) : null),
    held: null,
  };
}

// ---- the diagnostics log ----------------------------------------------------
//
// What runs did, step by step, for finding out how one went wrong — with no
// real value from any pseudonym key, no case name and no case number in it
// (src/diaglog.js says how). Written only here: pages send their entries with
// cum-diag, so one writer appends and none is lost to a race. Entries queue
// and go to storage together a moment later.
const DIAG = self.CUMDiagLog;
let diagQueue = [];
let diagTimer = null;
let diagKeySecrets = null; // from the key library and master key; dropped when either changes
let diagSalt = null;
// Flushes run one at a time. A flush awaits the key library, every run and
// the log before it writes, and with four or five runs going that took longer
// than the 400 ms timer: the next flush read the log before the first had
// written it, and the later write took the earlier batch with it (the owner's
// Dec 9 export: page.step.start with no step.dispatch, a run's chat with no
// run.chat, a step's reply with no page.step.end).
let diagFlushing = Promise.resolve();
function diag(kind, fields) {
  if (!DIAG) return;
  diagQueue.push({ kind: kind, fields: fields || {}, t: Date.now() });
  if (!diagTimer) diagTimer = setTimeout(queueDiagFlush, 400);
}
// A flush that fails, or never comes back, used to cost its entries and say
// nothing; and since flushes run one behind another, one that never came back
// held every later entry until the worker died with them (the owner's Dec 11
// export: twenty minutes with three runs going and not one entry, across four
// take-backs of two steps). So each flush has a ceiling, and what a failed or
// abandoned one cost is counted and written by the next that lands
// (diag.lost) — a hole in the log that says it is one.
const DIAG_FLUSH_MAX_MS = 20000;
let diagLost = { entries: 0, flushes: 0, why: "" };
function noteDiagLost(count, why) {
  diagLost = { entries: diagLost.entries + count, flushes: diagLost.flushes + 1, why: why };
}
function queueDiagFlush() {
  const go = () => {
    diagTimer = null;
    const batch = diagQueue;
    diagQueue = [];
    if (!batch.length || !DIAG) return null;
    let over = false;
    let timer = null;
    const ceiling = new Promise((resolve) => {
      timer = setTimeout(() => {
        over = true;
        noteDiagLost(batch.length, "timeout");
        resolve();
      }, DIAG_FLUSH_MAX_MS);
    });
    const work = flushDiag(batch).then(
      () => void 0,
      (e) => {
        // Counted once: a flush given up on that fails later is already lost.
        if (!over) noteDiagLost(batch.length, (e && e.name) || "Error");
      }
    );
    return Promise.race([work, ceiling]).then(() => {
      clearTimeout(timer);
      if (diagQueue.length && !diagTimer) diagTimer = setTimeout(queueDiagFlush, 400);
    });
  };
  diagFlushing = diagFlushing.then(go, go);
}
async function diagSaltNow() {
  if (diagSalt) return diagSalt;
  const had = (await get(DIAG.SALT_KEY))[DIAG.SALT_KEY];
  if (typeof had === "string" && had.length >= 16) return (diagSalt = had);
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => ("0" + b.toString(16)).slice(-2)).join("");
  await set({ [DIAG.SALT_KEY]: fresh });
  return (diagSalt = fresh);
}
async function flushDiag(batch) {
  if (!diagKeySecrets) {
    const got = await get([PSEUDO_KEYS_KEY, MASTER_KEY]);
    diagKeySecrets = DIAG.secretsFrom(got[PSEUDO_KEYS_KEY] || {}, [], got[MASTER_KEY] || null);
  }
  const runs = await readRuns();
  const byId = new Map(runs.map((r) => [r.id, r]));
  const secrets = DIAG.secretsFrom({}, runs).concat(diagKeySecrets).sort((a, b) => b.length - a.length);
  const salt = await diagSaltNow();
  const owed = diagLost;
  const all = owed.entries
    ? [{ kind: "diag.lost", fields: { entries: owed.entries, flushes: owed.flushes, why: owed.why }, t: batch[0].t }].concat(batch)
    : batch;
  const entries = all.map((b) => {
    const f = Object.assign({}, b.fields);
    // A case told apart from another without being named: see caseTag.
    const r = f.run && byId.get(f.run);
    if (r && r.pdfplusOrigin && !f.caseTag) f.caseTag = DIAG.caseTag(r.pdfplusOrigin.folderName, salt);
    return DIAG.makeEntry(b.kind, f, secrets, b.t);
  });
  // In parts (DIAG.appendParts): only the newest is read and written.
  const head = await get([DIAG.PARTS_KEY, DIAG.KEY]);
  const index = head[DIAG.PARTS_KEY] || [];
  const tailKey = index.length ? DIAG.partKey(index[index.length - 1]) : null;
  const tail = tailKey ? (await get(tailKey))[tailKey] || [] : [];
  const plan = DIAG.appendParts(index, tail, entries, head[DIAG.KEY]);
  await setOrThrow(plan.set);
  if (plan.remove.length) chrome.storage.local.remove(plan.remove, () => void chrome.runtime.lastError);
  if (owed.entries) diagLost = { entries: diagLost.entries - owed.entries, flushes: diagLost.flushes - owed.flushes, why: diagLost.why };
}

async function saveRun(run) {
  await set({ [W.runKey(run.id)]: run });
  const ids = await readRunIds();
  if (ids.indexOf(run.id) === -1) await set({ [W.RUN_IDS_KEY]: ids.concat([run.id]) });
  return run;
}
function localDateStr(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

// Book a finished step's usage into the ledger the Usage tab divides by the
// daily totals. Written HERE rather than in the page that ran the step: this is
// one shared key, and two runs finishing a step in the same instant would each
// read it, add their own, and write back over the other. The worker is one
// thread, so its read-modify-write can't lose an increment.
async function recordStepUsage(prev, run) {
  if (!run) return;
  const rows = run.transcript || [];
  // Everything recorded since the last look — one row for an ordinary step,
  // several for a wave, where only the first carries the figure because the
  // meter can't be split between chats that ran at once.
  const had = prev ? (prev.transcript || []).length : Math.max(0, rows.length - 1);
  if (had >= rows.length) return;
  const pct = rows
    .slice(had)
    .reduce((a, t) => a + (typeof t.usedWeekly === "number" ? t.usedWeekly : 0), 0);
  if (!(pct > 0)) return;
  const t = { usedWeekly: pct };
  const wf = W.getWorkflow((await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [], run.workflowId);
  const ledger = (await get(WF_USAGE_KEY))[WF_USAGE_KEY] || U.EMPTY;
  await set({
    [WF_USAGE_KEY]: U.observe(ledger, {
      dateStr: localDateStr(Date.now()),
      pct: t.usedWeekly,
      workflowId: run.workflowId || run.id,
      // The template's name, not the run's — a run is named for the matter, and
      // a breakdown by matter would grow a line every time you started one.
      workflowName: (wf && (wf.templateName || wf.name)) || run.templateName || null,
    }),
  });
}

// A finished run's total goes into its workflow's running average, so the next
// time you're about to start one it can say what it usually costs.
async function noteRunUsage(run) {
  if (!run || !run.workflowId) return;
  const list = (await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [];
  const wf = W.getWorkflow(list, run.workflowId);
  if (!wf) return; // the template was deleted or replaced — nothing to average
  const next = W.noteRunUsage(wf, run);
  if (next !== wf) await set({ [WORKFLOWS_KEY]: W.upsertWorkflow(list, next) });
}

// ---- combining a run's text documents -----------------------------------
//
// Done HERE — in the worker, before a run touches a tab — rather than in the
// page as each step sends. Building the combined file is ordinary string work
// that can't fail for interesting reasons, and doing it inside the send path put
// it in the worst place for it: mid-run, between opening a conversation and
// uploading to it, where a failure costs an afternoon and has to be recovered
// from by hand. Up front, a document that can't be read is a run that hasn't
// started yet.
//
// It's idempotent, so it can run at the top of every step without doing the work
// twice: once a group is folded, its members no longer name that chat, and
// bundlePlan stops seeing a group at all.
function dataUrlToText(dataUrl) {
  const s = String(dataUrl || "");
  const comma = s.indexOf(",");
  if (comma === -1) return null;
  const meta = s.slice(0, comma);
  const payload = s.slice(comma + 1);
  try {
    if (!/;base64/i.test(meta)) return decodeURIComponent(payload);
    const bin = atob(payload);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    // The bytes are somebody's brief, so decode them strictly: mojibake in a
    // combined file is worse than not combining, because it still gets read.
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (e) {
    return null;
  }
}

function textToDataUrl(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return "data:text/plain;base64," + btoa(bin);
}

async function materialiseBundles(run) {
  if (!run || !run.bundleText) return run;
  const src = W.runSource(run, null);
  const groups = W.bundlePlan(Object.assign({ bundleText: true }, src));
  if (!groups.length) return run;

  let docs = run.docs || [];
  let changed = false;
  for (const g of groups) {
    const byId = new Map(W.allDocs(src).map((d) => [d.id, d]));
    const blobs = await get(g.docIds.map((id) => J.fileKey(id)));
    const parts = [];
    let readable = true;
    for (const id of g.docIds) {
      const text = dataUrlToText(blobs[J.fileKey(id)]);
      if (text == null) {
        readable = false;
        break;
      }
      parts.push({ name: (byId.get(id) || {}).name || "untitled", text: text });
    }
    // Unreadable, or empty once read: leave the group alone and let the papers
    // go up as they are. Combining is an improvement, never a precondition.
    const combined = readable ? W.bundleText(parts) : "";
    if (!combined) continue;
    const id = crypto.randomUUID();
    await set({ [J.fileKey(id)]: textToDataUrl(combined) });
    docs = W.foldBundle(docs, g, {
      id: id,
      name: "combined-documents.txt",
      type: "text/plain",
      size: combined.length,
    });
    changed = true;
  }
  if (!changed) return run;
  return await saveRun(Object.assign({}, run, { docs: docs }));
}

// ---- incognito recovery, swept ------------------------------------------
// An incognito chat is kept against the tab being closed by accident, not kept
// full stop: a permanent copy of a conversation you asked not to be recorded is
// not a recovery feature. Swept here rather than in a page, because the sweep
// has to happen whether or not you go back to claude.ai.
async function sweepGhosts() {
  if (!G) return;
  const ids = (await get(G.INDEX_KEY))[G.INDEX_KEY] || [];
  if (!ids.length) return;
  const store = await get(ids.map(G.recordKey));
  const now = Date.now();
  const dead = [];
  const keep = [];
  for (const id of ids) {
    const rec = store[G.recordKey(id)];
    // A record whose bytes are gone is an id pointing at nothing.
    if (!rec || G.isExpired(rec, now)) dead.push(id);
    else keep.push(id);
  }
  if (!dead.length) return;
  try {
    chrome.storage.local.remove(dead.map(G.recordKey));
  } catch (e) {
    /* ignore */
  }
  await set({ [G.INDEX_KEY]: keep });
}

// Each run's heartbeat, written only by the page that holds its current step.
async function readBeats(ids) {
  if (!ids.length) return {};
  const store = await get(ids.map(W.beatKey));
  const out = {};
  for (const id of ids) out[id] = store[W.beatKey(id)] || 0;
  return out;
}

// One-time move from the old single-array store. Runs in flight survive it.
// Carry stored workflows and runs into the current shape of the settings: the
// ruling marker moved from the chat to the step, two switches changed their
// default, and one went away. A stored record holds what it was given rather
// than what it meant, so this is done once, in storage, rather than guessed at
// by every reader — see CUMWorkflow.migrateSettings for what "once" means.
async function migrateSettings() {
  try {
    const list = (await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [];
    const next = list.map((wf) => W.migrateSettings(wf));
    if (next.some((wf, i) => wf !== list[i])) await set({ [WORKFLOWS_KEY]: next });
  } catch (e) {
    /* a migration that throws must not stop the worker starting */
  }
  try {
    for (const run of await readRuns()) {
      const moved = W.migrateRunSettings(run);
      if (moved !== run) await saveRun(moved);
    }
  } catch (e) {
    /* ignore */
  }
}

async function migrateRuns() {
  const store = await get([RUNS_KEY, W.RUN_IDS_KEY]);
  const old = store[RUNS_KEY];
  if (!Array.isArray(old)) return;
  if (old.length) {
    const writes = {};
    const ids = (store[W.RUN_IDS_KEY] || []).slice();
    for (const r of old) {
      if (!r || !r.id) continue;
      writes[W.runKey(r.id)] = r;
      if (ids.indexOf(r.id) === -1) ids.push(r.id);
    }
    writes[W.RUN_IDS_KEY] = ids;
    await set(writes);
  }
  try {
    chrome.storage.local.remove(RUNS_KEY);
  } catch (e) {
    /* ignore */
  }
}

// Put the pre-built workflow in place once. The flag means deleting it makes it
// stay deleted — re-seeding a workflow the user threw away would be rude.
async function seedWorkflows() {
  const store = await get([WORKFLOWS_KEY, WF_SEEDED_KEY]);
  if (store[WF_SEEDED_KEY]) return;
  const list = store[WORKFLOWS_KEY] || [];
  const wf = W.builtinWorkflow(() => crypto.randomUUID(), Date.now());
  await set({ [WORKFLOWS_KEY]: W.upsertWorkflow(list, wf), [WF_SEEDED_KEY]: true });
}

function windowExists(id) {
  return new Promise((resolve) => {
    try {
      chrome.windows.get(id, () => resolve(!chrome.runtime.lastError));
    } catch (e) {
      resolve(false);
    }
  });
}

// Whatever you were doing stays in front.
//
// A run's window is opened behind on purpose — but SIZING a window is a request
// to the window manager, and window managers raise the windows they are asked to
// resize or maximize. That is how a run that must never interrupt you ended up
// taking the screen on every single step: the size check ran before each send,
// the state came back as something other than "maximized" (which platforms
// report inconsistently), and the fix-up raised the window every time.
//
// Two rules now. Size it ONCE, when the run opens it, and afterwards leave it
// alone unless it is actually too narrow to render Claude properly. And bracket
// anything that could still raise it with this: note what had the screen, put it
// back if it moved.
async function keepingFocus(fn) {
  let before = null;
  try {
    before = await chrome.windows.getLastFocused();
  } catch (e) {
    /* ignore */
  }
  try {
    return await fn();
  } finally {
    try {
      // Only when Chrome had the screen to begin with. If you were in another
      // application, "restoring" focus to a Chrome window would be the very
      // theft this exists to prevent.
      if (before && before.id != null && before.focused) {
        const now = await chrome.windows.getLastFocused();
        if (now && now.id !== before.id)
          await chrome.windows.update(before.id, { focused: true });
      }
    } catch (e) {
      /* ignore */
    }
  }
}

// A focus loan out to a Cowork page (cum-borrow-focus): where the screen was,
// and the timer that gives it back if the page never says it is done. Held in
// memory only — the page echoes the loan back, so a worker restarted mid-loan
// can still give focus back from what the page carries.
let focusLoan = null;

async function returnFocus(echoed, reason) {
  const loan = focusLoan || echoed;
  if (focusLoan && focusLoan.timer) clearTimeout(focusLoan.timer);
  focusLoan = null;
  if (!loan) return { ok: true, why: "nothing was borrowed" };
  if (!loan.fromFocused) return { ok: true, why: "Chrome was not in front before, so there was nothing to give back" };
  try {
    // Only where the borrowed window still has the screen. If the user has
    // since clicked into something else, "giving back" would be taking.
    const now = await chrome.windows.getLastFocused();
    if (now && now.focused && now.id !== loan.windowId)
      return { ok: true, why: "the screen had already moved on, so it was left where it was" };
    if (loan.from == null || !(await windowExists(loan.from)))
      return { ok: true, why: "the window it came from is gone" };
    await chrome.windows.update(loan.from, { focused: true });
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
  return { ok: true, why: "given back" + (reason ? " — " + reason : "") };
}

// Below this, claude.ai serves its compact client, which cannot render some
// block types — it shows "This block is not supported on your current device"
// where the content should be, and the copy box then copies that notice into
// the next chat as the material to work from. So a window this narrow is worth
// raising to fix. A window already wider than this is left entirely alone.
const RUN_MIN_W = 1100;

// Maximize a run's window if it isn't already — one the operator resized, or one
// from before this mattered.
async function ensureWindowSize(windowId) {
  const win = await new Promise((resolve) => {
    try {
      chrome.windows.get(windowId, (w) => {
        void chrome.runtime.lastError;
        resolve(w || null);
      });
    } catch (e) {
      resolve(null);
    }
  });
  if (!win || win.state === "maximized" || win.state === "fullscreen") return;
  // Wide enough for the full client already. Whatever the window manager calls
  // that state, there is nothing here worth taking the screen for.
  if (typeof win.width === "number" && win.width >= RUN_MIN_W) return;
  // Maximize as a SEPARATE update rather than at creation: `state` can't be
  // combined with bounds at create time, and a create that rejects the
  // combination takes the whole window with it.
  // Twice, with a pause. A window that has only just been created can swallow
  // the first request; the second lands.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await chrome.windows.update(windowId, { state: "maximized" });
      const after = await new Promise((resolve) => {
        try {
          chrome.windows.get(windowId, (w) => {
            void chrome.runtime.lastError;
            resolve(w || null);
          });
        } catch (e) {
          resolve(null);
        }
      });
      if (after && after.state === "maximized") return;
    } catch (e) {
      /* try again, then fall through to bounds */
    }
    await sleep(600);
  }
  // A window manager that won't maximize on request still honours bounds.
  // Asking for more than the screen is fine — Chrome clamps it — and that's
  // the point: fill whatever display this is on without needing to measure it.
  try {
    await chrome.windows.update(windowId, {
      left: 0,
      top: 0,
      width: RUN_WINDOW_W,
      height: RUN_WINDOW_H,
    });
  } catch (e) {
    /* ignore */
  }
}

// Press Stop in every tab of a run's window. Best-effort and fire-and-forget:
// a tab with no content script listening, or none generating, simply says
// nothing. An answer nobody is going to read is still an answer being paid for.
function stopGeneratingIn(run) {
  if (!run || typeof run.windowId !== "number") return;
  // In a window of its own, every tab is the run's. In a window it is only
  // borrowing, most of them are yours — and pressing Stop in a chat you are
  // in the middle of is exactly the kind of surprise a background run must
  // never spring. So there, only the conversations this run actually owns.
  const mine = new Set();
  // A run from PDF+ may be a guest in its case's eCourt window: its own chats only there too.
  const onlyMine = !run.newWindow || !!run.caseWindowUrl;
  if (onlyMine) {
    for (const id in run.chats || {}) {
      const u = run.chats[id] && run.chats[id].url;
      if (u) mine.add(u);
    }
  }
  tabsInWindow(run.windowId).then((tabs) => {
    for (const t of tabs) {
      if (t.id == null) continue;
      if (onlyMine) {
        const known = t.url && Array.from(mine).some((u) => J.sameConversationUrl(t.url, u));
        if (!known) continue;
      }
      try {
        chrome.tabs.sendMessage(t.id, { type: "cum-wf-stop-generating" }, () => {
          void chrome.runtime.lastError;
        });
      } catch (e) {
        /* ignore */
      }
    }
  });
}

async function tabsInWindow(windowId) {
  return new Promise((resolve) => {
    try {
      chrome.tabs.query({ windowId }, (t) => {
        void chrome.runtime.lastError;
        resolve(t || []);
      });
    } catch (e) {
      resolve([]);
    }
  });
}

// No Options page goes into a run's window (the owner, 2026-12-15: "a bunch of
// left over Claude Usage Meter options pages open", and of the one pinned in
// each run's own window, "yes, gone too"). A run's controls are in its chats'
// own panel; Options is opened when you ask for it.

// The Options page a run was set up on (PDF+'s Claude button, Next run),
// where its window became the run's own: it cannot be closed when the run
// starts, because it is the window's only tab and the window would go with
// it. Written down, and closed once one of the run's chats is open beside it
// (stepTab). In session storage: a tab id means nothing after a restart.
const SETUP_PAGES_KEY = "cum_setup_pages";
let setupPagesChain = Promise.resolve();
function withSetupPages(fn) {
  const job = setupPagesChain.then(async () => {
    try {
      const had = (await chrome.storage.session.get(SETUP_PAGES_KEY))[SETUP_PAGES_KEY] || {};
      const next = await fn(had);
      if (next && next !== had) await chrome.storage.session.set({ [SETUP_PAGES_KEY]: next });
    } catch (e) {
      /* the page stays open: clutter, never a failed run */
    }
  });
  setupPagesChain = job.catch(() => {});
  return job;
}
function optionsTabsOnly(tabs) {
  const base = chrome.runtime.getURL("src/options.html");
  return tabs.length > 0 && tabs.every((t) => t && (t.url || t.pendingUrl || "").indexOf(base) === 0);
}
async function closeSetupPage(runId) {
  await withSetupPages(async (had) => {
    const id = had[runId];
    if (typeof id !== "number") return null;
    let t = null;
    try {
      t = await chrome.tabs.get(id);
    } catch (e) {
      t = null;
    }
    const base = chrome.runtime.getURL("src/options.html");
    const next = Object.assign({}, had);
    if (t && (t.url || "").indexOf(base) === 0) {
      // Still the window's only kind of tab: not yet.
      if (optionsTabsOnly(await tabsInWindow(t.windowId))) return null;
      try {
        await chrome.tabs.remove(id);
        diag("setup.page", { run: runId, action: "closed beside the run's chat", tabId: id, windowId: t.windowId });
      } catch (e) {
        /* closed under us */
      }
    }
    delete next[runId];
    return next;
  });
}

// A run's chats sit together in a TAB GROUP, named and colored for the case
// (W.tabGroupTitle / tabGroupColor — the color seeds on the run's key, so
// every run of one case wears the same color). Stateless on purpose: the
// group is found by looking at where the run's other chats already sit, so a
// browser restart or a hand-closed group never leaves a stale id behind — the
// next tab simply starts a fresh group. A tab the operator grouped by hand is
// respected, a pinned tab is never grouped, and
// any failure is swallowed whole: grouping is a nicety, and a run must never
// fail over furniture.
async function groupRunTab(run, tab) {
  if (!run || !tab || typeof tab.id !== "number" || tab.pinned) return;
  if (!chrome.tabGroups || !chrome.tabs || !chrome.tabs.group) return;
  try {
    if (typeof tab.groupId === "number" && tab.groupId !== -1) return; // already grouped
    const urls = Object.values(run.chats || {})
      .map((c) => c && c.url)
      .filter(Boolean);
    let groupId = null;
    for (const t of await tabsInWindow(tab.windowId)) {
      if (!t || t.id === tab.id || typeof t.groupId !== "number" || t.groupId === -1) continue;
      if (t.url && urls.some((u) => J.sameConversationUrl(t.url, u))) {
        groupId = t.groupId;
        break;
      }
    }
    if (groupId != null) {
      await chrome.tabs.group({ tabIds: tab.id, groupId });
      return;
    }
    // In the tab's OWN window. Without createProperties.windowId Chrome makes
    // the group in the current window — the one you last used — and moves the
    // tab into it: every run's first chat was opened in the case's window and
    // then carried off to whichever window had focus, another case's run window
    // as often as not (the owner, 2026-12-04: "Claude runs are still starting
    // in the same windows as other cases' claude runs"; the diagnostics showed
    // step.tab in the run's window and step.dispatch, seconds later, in another).
    if (typeof tab.windowId !== "number") return;
    groupId = await chrome.tabs.group({ tabIds: tab.id, createProperties: { windowId: tab.windowId } });
    const keysRes = await get("cum_pseudo_keys");
    await chrome.tabGroups.update(groupId, {
      title: W.tabGroupTitle(run, keysRes.cum_pseudo_keys || {}),
      color: W.tabGroupColor(run.pseudoKeyId || run.id),
      collapsed: false,
    });
  } catch (e) {
    /* grouping is a nicety */
  }
}

// Every tab in `windowId` holding one of this run's conversations, gathered
// into the run's group — the catch-up pass Open-chats uses, since it meets
// tabs that were opened long ago as well as ones it just made.
async function groupRunChats(run, windowId) {
  if (!run || windowId == null) return;
  const urls = Object.values(run.chats || {})
    .map((c) => c && c.url)
    .filter(Boolean);
  if (!urls.length) return;
  for (const t of await tabsInWindow(windowId)) {
    if (t && t.url && urls.some((u) => J.sameConversationUrl(t.url, u)))
      await groupRunTab(run, t);
  }
}

// A tab showing `url` inside this run's own window. Deliberately scoped to that
// window: a conversation the operator happens to have open elsewhere is theirs,
// and driving a message into the tab they're reading would be a nasty surprise.
async function runTab(run, url, canReuse) {
  let windowId = typeof run.windowId === "number" ? run.windowId : null;
  if (windowId != null && !(await windowExists(windowId))) windowId = null;
  // A run for a case uses only a window that is the case's own
  // (W.windowFitsCase): never your everyday Claude window, even where one of
  // its chats has been opened there, and even where the run once recorded it.
  const caseKey = W.runCaseKey(run);
  const fits = await caseWindowTest(caseKey, run.caseWindowUrl);
  if (windowId != null && fits && !(await fits(windowId))) {
    diag("window.refused", { run: run.id, windowId: windowId, why: "recorded window is not the case's own" });
    windowId = null;
  }
  // Where the run's chats are NOW, if they have left the window it recorded
  // (W.runChatsWindow: moved out from behind your tab by cum-show-tab, into a
  // case's window by E-Court Suite, or dragged): a new chat joins them there,
  // and the caller makes that the run's window (withWindow) — for a case's
  // run, only where that window is the case's own.
  const follow = await runChatsHome(run, windowId);
  if (follow != null) {
    if (!fits || (await fits(follow))) windowId = follow;
    else diag("window.refused", { run: run.id, windowId: follow, why: "a chat of the run is open there, but the window is not the case's own" });
  }
  // A run set up from PDF+ for a case (run.caseWindowUrl): its chats go into
  // the window the case's eCourt page is open in, if one is, as a tab of
  // each, rather than a window of their own (the owner, November 2026: a
  // case's Claude run and its eCourt page share one window).
  if (windowId == null && run.newWindow && run.caseWindowUrl) windowId = await caseEcourtWindow(run.caseWindowUrl, fits);
  // Else a window that is already the case's (an earlier run's).
  if (windowId == null && fits && run.newWindow) windowId = await caseHomeWindow(fits);
  diag("window.pick", { run: run.id, windowId: windowId, caseRun: !!caseKey, newWindow: !!run.newWindow });

  // Sharing a window rather than opening one. Everything the isolated window
  // gave for free has to be given up deliberately here: nothing is resized (the
  // window is yours), no Options tab is pinned into it (it would be clutter in
  // a window you are using), and a tab is only ever reused when it holds a
  // conversation this run already owns — see the `canReuse` guard below, which
  // is what stops a first step typing into whatever /new tab you had open.
  if (!run.newWindow) {
    if (windowId == null) windowId = await hostWindow();
    if (windowId == null) return { tab: null, windowId: null };
    if (canReuse && W.reusableStepAddress(url)) {
      for (const t of await tabsInWindow(windowId)) {
        if (t && t.url && J.sameConversationUrl(t.url, url)) {
          await groupRunTab(run, t);
          return { tab: t, windowId, created: false };
        }
      }
    }
    try {
      const tab = await chrome.tabs.create({ url, windowId, active: false });
      if (tab) await groupRunTab(run, tab);
      return tab ? { tab, windowId, created: true } : { tab: null, windowId };
    } catch (e) {
      return { tab: null, windowId };
    }
  }

  if (windowId == null) {
    try {
      // focused:false — a run must never take the screen away from what you're
      // doing. Its window opens behind, holding only this run's chats.
      //
      // Created plainly, then maximized as its own step. Asking for a state at
      // creation is the fragile version — it can't be combined with bounds, and
      // a create that rejects the combination takes the window with it.
      //
      // The size is not cosmetic. claude.ai is responsive, and below its
      // breakpoint it serves a compact client that cannot render some block
      // types — showing "This block is not supported on your current device"
      // where the content should be. The copy box then copies that notice, and
      // the shell travels to the next chat as the material to work from.
      // Filling the screen puts the layout as far from that breakpoint as the
      // display allows.
      // Maximized AT CREATION where Chrome will take it, which is the one way
      // of getting a full-size window that never involves asking the window
      // manager to raise an existing one. `state` can't be combined with bounds
      // — it can perfectly well be combined with `focused: false`.
      let win = null;
      try {
        win = await keepingFocus(() =>
          chrome.windows.create({ url, focused: false, state: "maximized" })
        );
      } catch (e) {
        win = await keepingFocus(() => chrome.windows.create({ url, focused: false }));
      }
      // A beat before maximizing. Asked for immediately the request is ignored
      // — the giveaway being that the same call lands perfectly well later,
      // when the run opens its second tab.
      if (win && win.id != null) {
        if (win.state !== "maximized" && win.state !== "fullscreen") {
          await sleep(300);
          await keepingFocus(() => ensureWindowSize(win.id));
        }
      }
      const tab = win && win.tabs && win.tabs[0];
      if (win && win.id != null) await noteCaseWindow(win.id, caseKey);
      if (tab) await groupRunTab(run, tab);
      return tab ? { tab, windowId: win.id, created: true } : { tab: null, windowId: null };
    } catch (e) {
      return { tab: null, windowId: null };
    }
  }

  // NOT sized again here. This runs before every step, and re-asserting a
  // window's size on each one is what put the run's window in front of whatever
  // you were doing, over and over, for the length of a run. ensureWindowSize
  // now leaves a window that is already wide enough completely alone, and the
  // request it does make when one isn't goes through keepingFocus.
  await keepingFocus(() => ensureWindowSize(windowId));
  // By its address only where that names a conversation, and only for a chat
  // that has one (canReuse): a project's page or a fresh composer already
  // open in the window is another chat's, about to send its own message
  // (W.reusableStepAddress). This loop used to take any tab at the address,
  // whatever the caller said.
  if (canReuse && W.reusableStepAddress(url)) {
    for (const t of await tabsInWindow(windowId)) {
      if (t && t.url && J.sameConversationUrl(t.url, url)) {
        await groupRunTab(run, t);
        return { tab: t, windowId, created: false };
      }
    }
  }
  try {
    const tab = await chrome.tabs.create({ url, windowId, active: false });
    if (tab) await groupRunTab(run, tab);
    return { tab, windowId, created: true };
  } catch (e) {
    return { tab: null, windowId };
  }
}

// ---- a case's own window (W.windowFitsCase) ---------------------------------
//
// Windows a run of a case opened, by window id → the case (W.runCaseKey).
// Dropped when Chrome starts (forgetBrowserSession): a window id means
// nothing after a restart. In local storage, not session: an extension
// reload empties session storage while every window keeps its id, and a run
// was then refused its own window as "not the case's own".
const CASE_WINDOWS_KEY = "cum_wf_case_windows";
async function madeCaseWindows() {
  try {
    return (await chrome.storage.local.get(CASE_WINDOWS_KEY))[CASE_WINDOWS_KEY] || {};
  } catch (e) {
    return {};
  }
}
// One at a time, for the same reason as the diagnostics flush: two runs for
// two cases starting together each read the record, and the second write
// dropped the first case's window from it — which then no longer counted as
// that case's own, and its next step was refused it and opened a new window.
let caseWindowNoting = Promise.resolve();
function noteCaseWindow(windowId, key) {
  const go = () => noteCaseWindowNow(windowId, key);
  caseWindowNoting = caseWindowNoting.then(go, go);
  return caseWindowNoting;
}
async function noteCaseWindowNow(windowId, key) {
  if (windowId == null || !key) return;
  try {
    const had = await madeCaseWindows();
    if (had[windowId] === key) return;
    // A window is one case's: never handed on to another.
    if (had[windowId]) {
      diag("window.refused", { windowId: windowId, why: "already recorded as another case's window" });
      return;
    }
    await chrome.storage.local.set({ [CASE_WINDOWS_KEY]: Object.assign({}, had, { [windowId]: key }) });
  } catch (e) {
    /* the window is still recognised by what it holds */
  }
}
// A test for "is this window the case's own?", for a run (or the case key and
// eCourt address of one being made). null for a run that is not for a case:
// it goes where it always went.
async function caseWindowTest(key, caseUrl) {
  if (!key) return null;
  const runs = await readRuns();
  const convs = W.caseConversations(runs, key);
  const foreign = W.foreignConversations(runs, key);
  const made = await madeCaseWindows();
  return async (winId) => {
    if (winId == null) return false;
    try {
      const w = await chrome.windows.get(winId);
      if (!w || w.type !== "normal" || w.incognito) return false;
    } catch (e) {
      return false;
    }
    const urls = (await tabsInWindow(winId)).map((t) => (t && (t.url || t.pendingUrl)) || "");
    const ok = W.windowFitsCase(urls, {
      caseUrl: caseUrl || "",
      convs: convs,
      foreign: foreign,
      same: (a, b) => J.sameConversationUrl(a, b),
      made: made[winId] === key,
    });
    return ok;
  };
}
// Another window that is already the case's own (an earlier run's, say), or null.
async function caseHomeWindow(fits) {
  if (!fits) return null;
  let wins = [];
  try {
    wins = await chrome.windows.getAll({ windowTypes: ["normal"] });
  } catch (e) {
    wins = [];
  }
  // The one you looked at last first.
  wins.sort((a, b) => (b.focused ? 1 : 0) - (a.focused ? 1 : 0));
  for (const w of wins) if (w && !w.incognito && (await fits(w.id))) return w.id;
  return null;
}

// The ordinary window holding the run's chats (W.runChatsWindow), or null.
async function runChatsHome(run, recorded) {
  const urls = W.runChatOrder(run);
  if (!urls.length) return null;
  try {
    const wins = await chrome.windows.getAll({ windowTypes: ["normal"] });
    const ok = new Set((wins || []).filter((w) => w && !w.incognito).map((w) => w.id));
    const tabs = (await chrome.tabs.query({ url: "https://claude.ai/*" })).filter((t) => t && ok.has(t.windowId));
    return W.runChatsWindow(urls, tabs, recorded, (x, y) => J.sameConversationUrl(x, y));
  } catch (e) {
    return null;
  }
}

// The tab a step should run in: the chat's existing conversation if it has one
// (that's the whole point — chat A comes back to its own thread), otherwise a
// fresh composer at the chat's configured destination. Always inside the run's
// own window.
// An ordinary window to put a run's tabs in, when it isn't getting one of its
// own. The last focused normal window, or any normal window, or — if the
// browser somehow has none — nothing, which the caller reports rather than
// papering over.
/**
 * The case's own window (W.isCaseWindow: showing its eCourt page and nothing
 * but that case and Claude), else null. A window that merely has the case's
 * page open among other work is never borrowed, nor one holding another
 * case's chats (`fits`, from caseWindowTest: W.windowFitsCase's foreign test).
 */
async function caseEcourtWindow(caseUrl, fits) {
  try {
    const tabs = await chrome.tabs.query({ url: "https://civil.lacourt.org/ecourt/*" });
    for (const t of tabs || []) {
      if (!t || !W.sameEcourtCase(t.url || t.pendingUrl || "", caseUrl)) continue;
      try {
        const w = await chrome.windows.get(t.windowId);
        if (!w || w.type !== "normal" || w.incognito) continue;
        const all = (await tabsInWindow(w.id)).map((x) => (x && (x.url || x.pendingUrl)) || "");
        if (!W.isCaseWindow(all, caseUrl)) continue;
        if (fits && !(await fits(w.id))) {
          diag("window.refused", { windowId: w.id, why: "the case's eCourt page is there, among another case's chats" });
          continue;
        }
        return w.id;
      } catch (e) {
        /* closed meanwhile */
      }
    }
  } catch (e) {
    /* no tabs to look at */
  }
  return null;
}

/**
 * Whether a run's window holds eCourt too, so it is shared rather than the
 * run's alone: the run went into its case's eCourt window, or E-Court Suite
 * put the case's eCourt page into the run's window (the owner, 2026-11-25: "a
 * later E-court click should open in that existant window if it is still
 * open"). Either way Close window must not take eCourt with it.
 */
async function inCaseWindow(run) {
  if (!run || typeof run.windowId !== "number") return false;
  return (await tabsInWindow(run.windowId)).some((t) => t && /^https:\/\/civil\.lacourt\.org\//i.test(t.url || t.pendingUrl || ""));
}

async function hostWindow() {
  const pick = (opts) =>
    new Promise((resolve) => {
      try {
        chrome.windows.getLastFocused(opts, (w) => {
          void chrome.runtime.lastError;
          resolve(w && w.type === "normal" ? w.id : null);
        });
      } catch (e) {
        resolve(null);
      }
    });
  const focused = await pick({});
  if (focused != null) return focused;
  return new Promise((resolve) => {
    try {
      chrome.windows.getAll({ windowTypes: ["normal"] }, (ws) => {
        void chrome.runtime.lastError;
        const w = (ws || [])[0];
        resolve(w && w.id != null ? w.id : null);
      });
    } catch (e) {
      resolve(null);
    }
  });
}

// Where a run opens a chat it has no link for yet. A chat saved before
// claude.ai merged Chat and Cowork, and set up on Cowork, keeps the Cowork
// project address it was set up against (see targetUrl); nothing new carries a
// surface.
function chatTargetUrl(chat) {
  const t = (chat && chat.target) || {};
  return J.targetUrl({
    projectHref: t.projectHref || null,
    projectUuid: t.projectUuid || null,
    codeRepo: t.codeRepo || null,
    surface: t.surface || null,
  });
}

// The project page a fresh chat opens at, by id, or null — so the page checks
// the address only when the tab was actually sent to a project's own page.
function chatProjectPage(chat) {
  return J.projectPageAt(chatTargetUrl(chat));
}

// The tabs a run opened for chats that had no conversation yet — see
// W.orphanTabAction. A key per run, so writing it can never race the run's own
// record (the page writes that while the worker is opening the next tab).
// A tab id means nothing after Chrome restarts, and the next session hands the
// same numbers out again, so these records are dropped when the browser
// starts (forgetBrowserSession, onStartup). NOT kept in session storage, and
// not stamped with anything kept there: reloading the extension empties
// session storage while every tab keeps its id, and a run that lost its tabs
// that way opened its first chat a second time (the owner's second Dec 15
// export: an update loaded 70 s after a run's first step was sent).
async function readOpenedTabs(runId) {
  const k = W.tabsKey(runId);
  return (await get(k))[k] || {};
}
async function noteOpenedTab(runId, chatId, tabId) {
  const k = W.tabsKey(runId);
  const had = await readOpenedTabs(runId);
  await set({ [k]: Object.assign({}, had, { [chatId]: tabId }) });
}
async function forgetOpenedTabs(runId, chatIds) {
  const k = W.tabsKey(runId);
  const had = await readOpenedTabs(runId);
  const next = Object.assign({}, had);
  for (const id of chatIds || []) delete next[id];
  await set({ [k]: next });
}
// What is only true while this browser session lasts, kept in local storage
// so that an extension reload does not lose it: dropped when Chrome starts.
async function forgetBrowserSession() {
  try {
    const ids = await readRunIds();
    await chrome.storage.local.remove(ids.map((id) => W.tabsKey(id)).concat([CASE_WINDOWS_KEY]));
  } catch (e) {
    /* a stale tab id is only believed while its tab still shows the chat */
  }
}
// The tab this run opened for a chat that has no conversation recorded, now
// showing a conversation no run has recorded: the step's message WENT, and
// the page that sent it could not say so (its script was cut off by an
// extension reload, or the worker's record was lost). Sending again would
// start the chat twice. Null where the tab is gone, is still on the page it
// was opened at, or shows a conversation some run has.
async function freshSendWent(runId, chatId, targetUrl) {
  const id = (await readOpenedTabs(runId))[chatId];
  if (typeof id !== "number") return null;
  let t = null;
  try {
    t = await chrome.tabs.get(id);
  } catch (e) {
    return null;
  }
  if (!t || !t.url) return null;
  const same = (a, b) => J.sameConversationUrl(a, b);
  const recorded = [];
  for (const r of await readRuns())
    for (const c of Object.values((r && r.chats) || {})) if (c && c.url) recorded.push(c.url);
  const how = W.knownTabFor(targetUrl, t.url, (u) => recorded.some((x) => same(u, x)), same);
  return how === "adopt" ? t : null;
}
// Opening a chat afresh for a step that was opened before and never got as far
// as posting: the earlier tab is still sitting on the project page (or /new),
// and it goes, rather than piling up one more every time the step is retried.
async function closeOrphanTab(runId, chatId, url) {
  const id = (await readOpenedTabs(runId))[chatId];
  if (typeof id !== "number") return;
  let t = null;
  try {
    t = await chrome.tabs.get(id);
  } catch (e) {
    return; // already closed
  }
  if (!t || W.orphanTabAction(t.pendingUrl || t.url, url) !== "close") return;
  try {
    await chrome.tabs.remove(id);
  } catch (e) {
    /* closed under us */
  }
}

// The tab this run opened for a chat, if it still holds that chat's
// conversation — wherever it is now. A Cowork page asking to be seen is moved
// into a window of its own (cum-show-tab), and the run's window no longer has
// it; looking only there opened the conversation a second time. Known by the
// id the run itself recorded, and only believed while its address is still
// the conversation, so a tab you opened stays yours and a reused id is ignored.
// And where the record holds no conversation yet — the send went out from a
// project page and claude.ai moved the tab on only later — a tab that now
// shows a conversation no run has recorded is that chat's, and the run takes
// its address (W.knownTabFor). `adopted` says which of the two it was.
async function knownChatTab(runId, chatId, savedUrl) {
  const id = (await readOpenedTabs(runId))[chatId];
  if (typeof id !== "number") return null;
  let t = null;
  try {
    t = await chrome.tabs.get(id);
  } catch (e) {
    return null;
  }
  if (!t || !t.url) return null;
  const same = (a, b) => J.sameConversationUrl(a, b);
  let claimed = null;
  if (!W.stepConversation(savedUrl)) {
    const recorded = [];
    for (const r of await readRuns())
      for (const c of Object.values((r && r.chats) || {})) if (c && c.url) recorded.push(c.url);
    claimed = (u) => recorded.some((x) => same(u, x));
  }
  const how = W.knownTabFor(savedUrl, t.url, claimed, same);
  if (!how) return null;
  if (how === "adopt") {
    const fresh = await readRun(runId);
    const next = fresh ? W.adoptConversation(fresh, chatId, t.url) : null;
    if (next && next !== fresh) await saveRun(next);
    diag("step.adopted", { run: runId, chat: chatId, url: t.url, wasUrl: savedUrl, tabId: t.id });
  }
  return t;
}

async function stepTab(run, savedUrl, chat, chatId, opts) {
  const url = savedUrl || chatTargetUrl(chat);
  const ours = !!chatId && !!run && !!run.id;
  const fresh = !savedUrl && ours;
  // A first message that already went (freshSendWent): recorded as sent, and
  // the caller waits for its reply instead of sending it again.
  if (fresh && opts && opts.noteSent) {
    const went = await freshSendWent(run.id, chatId, url);
    if (went) {
      const now = await readRun(run.id);
      if (now && now.status === "running" && now.phase === "sending") {
        await saveRun(W.markSent(now, { chatId: chatId, url: went.url, now: Date.now() }));
        diag("step.adopted", { run: run.id, chat: chatId, url: went.url, wasUrl: "", tabId: went.id, how: "its first message had already gone from the tab this run opened for it" });
        return { tab: went, windowId: null, sentAlready: true };
      }
    }
  }
  if (fresh) await closeOrphanTab(run.id, chatId, url);
  if (savedUrl && ours) {
    const known = await knownChatTab(run.id, chatId, savedUrl);
    if (known) {
      // (A discarded one is reloaded by sendStep, as anywhere else.)
      // The run's own window stays its home here; a NEW chat follows the
      // run's chats to where they are now (runTab, runChatsHome).
      let home = typeof run.windowId === "number" ? run.windowId : known.windowId;
      // A case's run does not take up the window its chat happens to be
      // open in unless that window is the case's own.
      if (home === known.windowId && run.windowId !== known.windowId) {
        const fits = await caseWindowTest(W.runCaseKey(run), run.caseWindowUrl);
        if (fits && !(await fits(home))) home = typeof run.windowId === "number" ? run.windowId : null;
      }
      await closeSetupPage(run.id);
      diag("step.tab", { run: run.id, chat: chatId, url: savedUrl, how: J.sameConversationUrl(known.url, savedUrl) ? "the tab this run opened for it" : "the tab this run opened for it, now at the chat's new conversation", tabId: known.id, tabUrl: known.url, windowId: home });
      return { tab: known, windowId: home };
    }
  }
  // Reuse only where the address is a conversation this run already has. A
  // fresh composer is /new, and matching THAT against a shared window's tabs
  // would hand the step whatever new chat you happened to have open.
  const { tab, windowId, created } = await runTab(run, url, !!savedUrl);
  diag("step.tab", {
    run: run && run.id,
    chat: chatId,
    url: url,
    how: !tab ? "no tab could be opened" : created ? (savedUrl ? "opened at its conversation" : "opened fresh") : "an open tab showing its conversation",
    tabId: tab ? tab.id : null,
    windowId: windowId,
  });
  if (!tab) return { tab: null, windowId: null };
  // Every tab a chat's step runs in is remembered — a fresh one so a retry
  // can close it, any one so a later step can find it after it has moved.
  if (ours) await noteOpenedTab(run.id, chatId, tab.id);
  // The Options page the run was set up on, now that a chat is open beside it.
  if (ours) await closeSetupPage(run.id);
  if (created) {
    await waitTabComplete(tab.id, 30000);
    await sleep(2500); // the SPA needs a moment to render the composer
  }
  return { tab, windowId };
}

// Hand the step to the page. Only the "content script isn't listening yet" case
// retries — once it has the message, it owns the step (which can take the better
// part of an hour), and this waits.
async function sendStep(tabId, payload) {
  const t0 = Date.now();
  const p = payload || {};
  let where = null;
  try {
    const t = await chrome.tabs.get(tabId);
    where = t ? { tabUrl: t.url || t.pendingUrl || "", windowId: t.windowId, discarded: !!t.discarded, tabState: W.tabState(t) } : null;
  } catch (e) {
    where = { gone: true };
  }
  diag("step.dispatch", Object.assign({
    run: p.runId,
    type: p.type,
    stepIndex: p.stepIndex,
    chat: p.chatId,
    awaitOnly: !!p.awaitOnly,
    wave: !!p.waveKey,
    expectUrl: p.expectUrl || "",
    fileCount: Array.isArray(p.files) ? p.files.length : 0,
    textChars: typeof p.text === "string" ? p.text.length : 0,
    tabId: tabId,
  }, where || {}));
  const res = await sendStepInner(tabId, payload);
  const r = res || {};
  diag("step.result", {
    run: p.runId,
    type: p.type,
    stepIndex: p.stepIndex,
    chat: p.chatId,
    tabId: tabId,
    ok: !!r.ok,
    moved: !!r.moved,
    gone: !!r.gone,
    paused: !!r.paused,
    canceled: !!r.canceled,
    error: r.error || "",
    note: r.note || "",
    ms: Date.now() - t0,
  });
  return res;
}
// ---- tabs left behind by an extension reload ---------------------------------
//
// Reloading the extension (every update of the unpacked checkout) cuts off the
// content scripts in every claude.ai tab already open: Chrome injects none
// into them again, and the old one can no longer hear the worker. A step sent
// to such a tab used to sit through the whole retry ladder below — six tries,
// 31.5 s of sleeps, every one failing at once with "Receiving end does not
// exist" — before driveRun reloaded the tab (the owner, 2026-12-04: Fix &
// continue taking "a minute or so" to send a step in a chat already open; the
// diagnostics showed 33-42 s of "no response from page" on each such tab).
// So the tabs open at install/reload are written down, and a step to one of
// them that finds nobody listening reloads it straight away. A tab that
// answers is struck off: it was reloaded since, and is live.
const ORPHAN_TABS_KEY = "cum_orphan_tabs";
let orphansNoting = null;

async function noteOrphanTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: "https://claude.ai/*" });
    await chrome.storage.session.set({ [ORPHAN_TABS_KEY]: tabs.map((t) => t.id) });
    diag("tabs.orphaned", { count: tabs.length });
  } catch (e) {
    /* without the list a step falls back to the ladder, as before */
  }
}

async function orphanTabs() {
  if (orphansNoting) await orphansNoting;
  try {
    return (await chrome.storage.session.get(ORPHAN_TABS_KEY))[ORPHAN_TABS_KEY] || [];
  } catch (e) {
    return [];
  }
}

async function dropOrphan(tabId) {
  try {
    const ids = await orphanTabs();
    if (ids.indexOf(tabId) === -1) return;
    await chrome.storage.session.set({ [ORPHAN_TABS_KEY]: ids.filter((id) => id !== tabId) });
  } catch (e) {
    /* a stale entry costs one wasted reload at most */
  }
}

const NOBODY_LISTENING = /receiving end does not exist|could not establish connection/i;

async function sendStepInner(tabId, payload) {
  // A tab Chrome discarded to save memory has no content script at all until
  // it reloads, and a Cowork page is exactly the heavy, long-idle background
  // tab that gets discarded. Messaging it retries into a void; reloading it
  // first is the only thing that can work.
  try {
    const t = await chrome.tabs.get(tabId);
    if (t && t.discarded) {
      await chrome.tabs.reload(tabId);
      await waitTabComplete(tabId, 30000);
      await sleep(8000);
      await dropOrphan(tabId);
    }
  } catch (e) {
    /* the retries below still get their chance */
  }
  // A tab open when the extension was last reloaded: one try, and if nobody is
  // listening, reload it now rather than after the ladder.
  if ((await orphanTabs()).indexOf(tabId) !== -1) {
    let res = null;
    let why = "";
    try {
      res = await chrome.tabs.sendMessage(tabId, payload);
    } catch (e) {
      why = String((e && e.message) || e);
    }
    await dropOrphan(tabId);
    if (res) return res;
    if (NOBODY_LISTENING.test(why)) {
      diag("tab.reloaded", { tabId: tabId, why: "open across an extension reload" });
      try {
        await chrome.tabs.reload(tabId);
        await waitTabComplete(tabId, 30000);
        await sleep(2500); // the SPA needs a moment to render the composer
      } catch (e) {
        /* the ladder below still gets its chance */
      }
    }
  }
  // Patience grows per attempt. Six seconds total was calibrated for a chat
  // page; a Cowork tab pegs the CPU well past `complete` while its sandbox
  // boots, and a page too busy to answer is not a page with no script in it.
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await chrome.tabs.sendMessage(tabId, payload);
      if (res) return res;
    } catch (e) {
      /* content script maybe not ready yet */
    }
    await sleep(1500 + attempt * 1500);
  }
  return { ok: false, error: "no response from page (content script not ready?)" };
}

// A step handed to a page that never drew its message box (CW.editorWait):
// nothing was typed or attached, so the page is reloaded and the step handed
// over once more before the run is stopped for it.
async function sendPastBlank(tabId, payload) {
  const res = await sendStep(tabId, payload);
  if (!CW.noEditor(res) || (payload && payload.awaitOnly)) return res;
  diag("tab.reloaded", { run: payload.runId, stepIndex: payload.stepIndex, chat: payload.chatId, tabId: tabId, why: "no message box was drawn" });
  try {
    await chrome.tabs.reload(tabId);
    await waitTabComplete(tabId, 30000);
    await sleep(2500);
  } catch (e) {
    return res;
  }
  return sendStep(tabId, Object.assign({}, payload, { reloaded: true }));
}

// A step whose tab was taken to another conversation (workflow-run.js,
// movedResult) is picked back up in a tab of its OWN conversation: waiting
// for the reply where the message went, or sending afresh where it had not
// gone yet. The tab that left is left alone — it is the operator's now — and
// nothing was read from it (the owner, 2026-12-03: one case's run steps were
// showing in another case's chat). `member` is a wave member's step index.
const MOVED_REATTACH_MAX = 3;
async function reattachMoved(runId, chatId, chat, payload, res, member) {
  for (let i = 0; res && res.moved && i < MOVED_REATTACH_MAX; i++) {
    const run = await readRun(runId);
    if (!run || W.runHalted(run)) return res;
    const ms = typeof member === "number" ? await memberState(runId, member) : null;
    const sent = typeof member === "number" ? !!(ms && ms.sent) : run.phase === "awaiting-reply";
    const url = (ms && ms.url) || (run.chats && run.chats[chatId] && run.chats[chatId].url) || null;
    if (sent && !url)
      return {
        ok: false,
        error:
          "this chat's tab went to another conversation, and where its message went was not recorded — " +
          "open the chat, paste its link into the run, and Resume",
      };
    const { tab } = await stepTab(run, url, chat, chatId);
    if (!tab) return res;
    res = await sendStep(tab.id, sent ? Object.assign({}, payload, { awaitOnly: true, files: [] }) : payload);
  }
  return res;
}

// Read one chat's latest reply, without sending anything. Used both to re-read
// the hand-off when resuming, and to take the opening hand-off from a chat that
// stands in as step 0.
async function harvestChat(run, source, chatId, chatName) {
  const url = (run.chats && run.chats[chatId] && run.chats[chatId].url) || null;
  if (!url)
    return {
      ok: false,
      error:
        "this run has no conversation recorded for " + chatName +
        " — paste its chat link in, or carry on without re-reading it",
    };
  // A project page or a fresh composer is where a chat STARTS, not its
  // conversation: reading one hands on nothing, or the wrong thing. Say so
  // rather than open it (the owner, 2026-12-07: Fix & continue re-reading a
  // project page because a paused step never recorded its chat).
  if (!W.stepConversation(url))
    return {
      ok: false,
      error:
        "this run has only the page " + chatName + " started from, not its conversation" +
        " — paste its chat link in, or carry on without re-reading it",
    };
  const { tab, windowId } = await stepTab(run, url, W.getChat(source, chatId) || {}, chatId);
  if (!tab) return { ok: false, error: "could not open " + chatName };
  if (windowId != null && windowId !== run.windowId) await saveRun(W.withWindow(run, windowId));
  let res = await sendStep(tab.id, { type: "cum-wf-harvest", runId: run.id });
  if (res && !res.ok && /no response from page/.test(res.error || "")) {
    try {
      await chrome.tabs.reload(tab.id);
      await waitTabComplete(tab.id, 30000);
      // `complete` is the document, not the app: a Cowork page keeps booting
      // its sandbox well past it, too busy to answer a message.
      await sleep(8000);
      res = await sendStep(tab.id, { type: "cum-wf-harvest", runId: run.id });
    } catch (e) {
      /* keep the original failure */
    }
  }
  if (!res || !res.ok)
    return { ok: false, error: (res && res.error) || "could not read " + chatName };
  return {
    ok: true,
    text: res.text,
    from: chatName + (res.earlier ? " (an earlier reply — the newest one wouldn't render)" : ""),
    chars: res.chars,
  };
}

// Pick the hand-off back up from the chat that produced it. Resuming a run at
// step N means step N-1's chat is still open with its answer in it; reading
// that is what makes "continue from step N" work without copying anything
// across by hand.
async function refetchCarry(run, wf) {
  const source = W.runSource(run, wf);
  const src = W.carrySource(source, run.stepIndex);
  if (!src.needed) return { ok: true, text: null, skipped: true };
  // One chat for an ordinary step, several where the step before was a wave —
  // and then all of them, folded exactly as the run would have folded them.
  const got = [];
  for (const s of src.sources) {
    const one = await harvestChat(run, source, s.chatId, s.chatName);
    if (!one.ok) return one;
    got.push(Object.assign({}, one, { label: s.label }));
  }
  if (got.length === 1) return got[0];
  return {
    ok: true,
    text: W.foldWave(got.map((g) => ({ label: g.label, text: g.text }))),
    from: got.map((g) => g.from).join(", "),
    chars: got.reduce((a, g) => a + (g.chars || 0), 0),
  };
}

// ---- steps that run at the same time --------------------------------------
//
// A wave is several steps taking the same hand-off, in separate chats, none of
// them reading the others: three devil's-advocate reports written at once
// rather than one after another, and then compared. The step after the wave
// gets all of their replies.
//
// The worker drives it. Each page reports to a key of its OWN (see
// W.memberKey) and never writes the run: three tabs doing read-modify-write on
// one record would lose whichever write landed second, and what gets lost is a
// reply that cost a full Claude turn. This collects them and writes once.
//
// A caveat worth knowing rather than discovering: Chrome throttles timers in
// tabs that aren't in front, so the two members you aren't looking at may
// notice their replies late — a minute or so, on a step that takes many. The
// replies aren't lost, and the run doesn't stall; it just isn't three times
// faster in the way the arithmetic suggests.
async function memberState(runId, stepIndex) {
  const key = W.memberKey(runId, stepIndex);
  return (await get(key))[key] || null;
}

async function clearMembers(runId, indices) {
  try {
    await chrome.storage.local.remove(indices.map((i) => W.memberKey(runId, i)));
  } catch (e) {
    /* a leftover key costs nothing but space */
  }
}

// The run arrives already marked as started and sending, and its clock is
// already running — a wave is one thing the run is doing, so it is timed and
// measured as one.
async function driveWave(runId, run, src, plan, step) {
  const members = step.wave.map((i) => plan[i]);

  // Tabs first, one at a time. Two tab creations racing each other can put the
  // run's window in two places, and then the third member opens in neither.
  const opened = [];
  for (const m of members) {
    const chat = W.getChat(src, m.chatId) || {};
    const saved = (run.chats && run.chats[m.chatId]) || {};
    const { tab, windowId } = await stepTab(run, saved.url, chat, m.chatId);
    if (windowId != null && windowId !== run.windowId)
      run = await saveRun(W.withWindow(run, windowId));
    if (!tab) {
      await saveRun(
        W.markError(await readRun(runId), "could not open a claude.ai tab for step " + m.label, Date.now())
      );
      notify("Workflow stopped", "Could not open a claude.ai tab.");
      return { ok: false };
    }
    // Two members in one tab is two prompts posted into one conversation at
    // once, each taking the other's answer as its own. validate() forbids it
    // when the workflow is written; this is the same rule at the point where
    // getting it wrong would be expensive rather than annoying.
    if (opened.some((o) => o.tab.id === tab.id)) {
      const clash = opened.find((o) => o.tab.id === tab.id);
      await saveRun(
        W.markError(
          await readRun(runId),
          "steps " + clash.m.label + " and " + m.label +
            " run at the same time but landed in the same conversation — give each its own chat",
          Date.now()
        )
      );
      notify("Workflow stopped", "Two parallel steps share a conversation.");
      return { ok: false };
    }
    opened.push({ m: m, tab: tab, saved: saved, chat: chat });
  }

  const startedAt = Date.now();
  const results = await Promise.all(
    opened.map((o) => runMember(runId, run, src, plan, o, startedAt))
  );

  const after = await readRun(runId);
  if (!after || after.status === "canceled") return { ok: false };
  const failed = results.filter((r) => !r.ok);
  if (failed.length) {
    // One member's page paused or cancelled the run itself — it has already
    // said why, and saying it again over the top would replace the reason with
    // a summary of it.
    if (failed.some((f) => f.canceled || f.paused)) return { ok: false };
    const first = failed[0];
    await saveRun(
      W.markError(after, "step " + first.label + ": " + (first.error || "unknown"), Date.now())
    );
    notify(
      "Workflow stopped",
      W.runLabel(after).title + " failed at step " + first.label + ": " + (first.error || "unknown")
    );
    return { ok: false };
  }

  // Everyone answered. What the meter did while they all ran belongs to the
  // wave — three chats answering at once move one meter, and there's no honest
  // way to split that between them.
  const usageNow = W.usageSample((await get(STATE_KEY))[STATE_KEY]);
  const activity = (await get("cum_activity")).cum_activity || null;
  const mine = Object.keys(after.chats || {})
    .map((cid) => (after.chats[cid] || {}).url)
    .filter(Boolean)
    .map(W.conversationKey);
  const done = W.applyWaveResult(after, {
    members: results.map((r) => r.member),
    now: Date.now(),
    total: plan.length,
    usage: usageNow,
    usageClean: W.soleActor(activity, { from: after.stepStartedAt, to: Date.now(), conv: mine }),
  });
  const saved = await saveRun(done);
  await clearMembers(runId, step.wave);
  await recordStepUsage(after, saved);
  if (saved.status === "done") {
    await noteRunUsage(saved);
    notify("Workflow finished", W.runLabel(saved).title + " — all " + plan.length + " steps done.");
    return { ok: false }; // nothing left to drive
  }
  return { ok: true };
}

// One member of a wave. Returns what the run needs to record it, and never
// writes the run itself.
async function runMember(runId, run, src, plan, opened, waveStartedAt) {
  const { m, tab, saved, chat } = opened;
  const label = m.label;
  // Already answered — a wave that failed half way through is picked back up
  // rather than asked again. Re-sending would post the same message into a
  // conversation that has already replied to it.
  const had = await memberState(runId, m.index);
  if (had && typeof had.reply === "string" && had.reply) {
    return {
      ok: true,
      label: label,
      member: waveMember(m, had, waveStartedAt),
    };
  }

  const docs = W.allDocs(src)
    .filter((d) => m.docIds.indexOf(d.id) !== -1)
    .map((d) => ({ id: d.id, name: d.name, type: d.type, bundled: d.bundled || 0 }));
  const awaitOnly = !!(had && had.sent);
  // Cleaned of the matter's real names before it is sent — see chatTitleFor.
  const naming =
    run.nameChats !== false && m.firstInChat && W.ownsChatName(saved)
      ? await chatTitleFor(run, m.chatName)
      : { title: null, held: null };
  const payload = {
    type: "cum-wf-step",
    runId: runId,
    stepIndex: m.index,
    // Which step the RUN has to be sitting on for this to be current. A member
    // isn't at run.stepIndex — its wave is — so it can't check its own index.
    waveStart: m.waveStart,
    waveKey: W.memberKey(runId, m.index),
    label: label,
    chatId: m.chatId,
    chatName: m.chatName,
    total: plan.length,
    awaitOnly: awaitOnly,
    sentAtKnown: (had && had.sentAt) || null,
    marker: m.marker || null,
    text: W.composeStepText(m, run.lastReply),
    files: awaitOnly ? [] : docs,
    model: m.model && (m.modelOverride || !saved.url) ? m.model : null,
    // Naming is scoped to conversations the run itself opened — and stays
    // theirs on a resume, so a step re-attached after a worker restart can
    // catch up a rename the send-time pass never made. ownsChatName tells a
    // run-opened chat from one the operator pasted in.
    firstInChat: m.firstInChat && W.ownsChatName(saved),
    // The conversation this chat already has, which the step must find
    // (W.expectedConversationGone): one deleted since is a failed step, not a
    // new chat that has none of its work.
    expectUrl: saved.url || null,
    title: naming.title,
    titleHeld: naming.held,
    codeRepo: m.firstInChat && !saved.url ? (chat.target && chat.target.codeRepo) || null : null,
    approval: m.approval || null,
    // The run's first message into this conversation — where a page on
    // Manually approve is moved to Auto (CUMCowork.runApproval). A chat the
    // run hasn't opened yet counts too, so a re-run starting part-way in still
    // starts each fresh conversation on Auto.
    runStart: !!(m.firstInChat || !saved.url),
    // Only on the way in: the project is the address the chat was opened at,
    // so the page can check it landed there.
    coworkProject:
      m.firstInChat && !saved.url && chatProjectPage(chat)
        ? (chat.target && chat.target.projectName) || null
        : null,
    coworkProjectId: m.firstInChat && !saved.url ? chatProjectPage(chat) : null,
  };

  let res;
  try {
    res = await sendPastBlank(tab.id, payload);
  } catch (e) {
    res = { ok: false, error: String((e && e.message) || e) };
  }
  if (res && !res.ok && /no response from page/.test(res.error || "")) {
    // Same stale-content-script recovery as a lone step, and the same care: if
    // the message got out before the page went quiet, the retry waits instead
    // of posting it twice.
    const mid = await memberState(runId, m.index);
    try {
      await chrome.tabs.reload(tab.id);
      await waitTabComplete(tab.id, 30000);
      // `complete` is the document, not the app: a Cowork page keeps booting
      // its sandbox well past it, too busy to answer a message.
      await sleep(8000);
      res = await sendStep(
        tab.id,
        mid && mid.sent ? Object.assign({}, payload, { awaitOnly: true, files: [] }) : payload
      );
    } catch (e) {
      /* keep the original failure */
    }
  }
  if (res && res.moved) res = await reattachMoved(runId, m.chatId, chat, payload, res, m.index);
  if (!res || !res.ok)
    return {
      ok: false,
      label: label,
      error: (res && res.error) || "unknown",
      canceled: !!(res && res.canceled),
      paused: !!(res && res.paused),
    };

  const state = (await memberState(runId, m.index)) || {};
  const reply = typeof state.reply === "string" && state.reply ? state.reply : res.text || "";
  if (!reply)
    return { ok: false, label: label, error: "the page reported step " + label + " finished but saved no reply" };
  return {
    ok: true,
    label: label,
    member: waveMember(m, Object.assign({}, state, { reply: reply, url: state.url || res.url }), waveStartedAt),
  };
}

function waveMember(m, state, waveStartedAt) {
  const sentAt = typeof state.sentAt === "number" ? state.sentAt : null;
  const at = typeof state.at === "number" ? state.at : Date.now();
  return {
    stepIndex: m.index,
    label: m.chatName + " (" + m.label + ")",
    chatId: m.chatId,
    chatName: m.chatName,
    reply: state.reply,
    url: state.url || null,
    docs: typeof state.docs === "number" ? state.docs : (m.docIds || []).length,
    startedAt: waveStartedAt,
    sentAt: sentAt,
    // Measured per member, because the whole point is that they overlap: the
    // wave takes as long as its slowest, not as long as all of them added up.
    ms: Math.max(0, at - waveStartedAt),
    sendMs: sentAt != null ? Math.max(0, sentAt - waveStartedAt) : null,
    replyMs: sentAt != null ? Math.max(0, at - sentAt) : null,
  };
}

// A step that THROWS on its way out (anything between taking the run up and
// the page's answer) used to end here as a rejection nobody was waiting on:
// the run stayed "running" at "sending" with nothing driving it, the watchdog
// took it back three minutes later into the same throw, and after four of
// those it stopped as "went quiet" — a tab blamed for a failure that never
// reached one. The throw is the error, said on the run the first time.
// ---- one fresh send per page at a time (W.composerTurn) ----------------------
//
// In session storage: a turn means nothing after Chrome restarts. Taken one
// at a time, like every read-modify-write here.
const COMPOSER_TURNS_KEY = "cum_wf_composer_turns";
let composerTurnChain = Promise.resolve();
function takeComposerTurn(key, runId, stepIndex) {
  const job = composerTurnChain.then(async () => {
    let map = {};
    try {
      map = (await chrome.storage.session.get(COMPOSER_TURNS_KEY))[COMPOSER_TURNS_KEY] || {};
    } catch (e) {
      return { how: "free", holder: null }; // no session storage: no gate, as before
    }
    const lock = map[key] || null;
    const holder = lock && lock.run && lock.run !== runId ? await readRun(lock.run) : null;
    const how = W.composerTurn(lock, holder, runId, Date.now());
    if (!how) return { how: "", holder: lock.run };
    // Its own turn taken again keeps its time: the ceiling is counted from
    // when the page was first held, not from each look.
    const mine = lock && lock.run === runId && lock.stepIndex === stepIndex;
    try {
      await chrome.storage.session.set({
        [COMPOSER_TURNS_KEY]: Object.assign({}, map, { [key]: { run: runId, stepIndex: stepIndex, at: mine ? lock.at : Date.now() } }),
      });
    } catch (e) {
      /* the turn is not recorded; the send goes, as it did before the gate */
    }
    return { how: how, holder: lock && lock.run !== runId ? lock.run : null };
  });
  composerTurnChain = job.catch(() => {});
  return job;
}
// Wait for the page's turn. Answers whether it had to wait at all (the caller
// then looks at its run again). Never longer than the holder's ceiling plus a
// little: W.composerTurn hands an overdue turn over, and says so here.
async function awaitComposerTurn(key, runId, stepIndex) {
  const t0 = Date.now();
  let waited = false;
  for (;;) {
    let got;
    try {
      got = await takeComposerTurn(key, runId, stepIndex);
    } catch (e) {
      got = { how: "free", holder: null };
    }
    if (got.how) {
      if (waited || got.how === "overdue")
        diag("step.turn", { run: runId, stepIndex: stepIndex, page: key, how: got.how, waitedMs: Date.now() - t0, after: got.holder });
      return waited;
    }
    if (!waited) diag("step.turn.wait", { run: runId, stepIndex: stepIndex, page: key, behind: got.holder });
    waited = true;
    // Fail open: a gate that cannot be read for this long is not held to.
    if (Date.now() - t0 > W.COMPOSER_TURN_MAX_MS + 60000) return true;
    await sleep(2000);
    // (The run is between steps while it waits, which the watchdog does not
    // count as a step gone quiet.)
    const run = await readRun(runId);
    if (!run || !W.isRunActive(run) || W.runHalted(run)) return true;
  }
}

async function driveRun(runId, opts) {
  try {
    await driveRunInner(runId, opts);
  } catch (e) {
    const what = W.driveFailure(e);
    diag("run.threw", { run: runId, error: what });
    try {
      const run = await readRun(runId);
      if (run && run.status === "running") {
        const message = "step " + (run.stepIndex + 1) + " could not be run — " + what;
        await saveRun(W.markError(run, message, Date.now()));
        notify("Workflow stopped", W.runLabel(run).title + " — " + message);
      }
    } catch (e2) {
      /* the watchdog still counts it, as before */
    }
  }
}
async function driveRunInner(runId, opts) {
  if (drivingRuns.has(runId)) return;
  drivingRuns.add(runId);
  try {
    // Bounded so a bug can never spin the worker; far above any real workflow.
    for (let guard = 0; guard < 500; guard++) {
      let run = await readRun(runId);
      if (!run || !W.isRunActive(run)) return;
      const wf = W.getWorkflow((await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [], run.workflowId);
      if (!wf) {
        await saveRun(W.markError(run, "its workflow was deleted", Date.now()));
        notify("Workflow stopped", W.runLabel(run).title + " — its definition is gone.");
        return;
      }
      // A run executes its OWN snapshot of chats, steps and papers. The
      // template it came from may since have been re-armed for another matter,
      // edited, or deleted; none of that may change what this run does.
      // Fold this run's text documents into one file per upload, before any tab
      // is opened. A no-op once it's been done, so it costs a scan per step.
      run = (await materialiseBundles(run)) || run;
      const src = W.runSource(run, wf);
      // Before anything is planned, sent or even opened: a run whose name
      // carries a real case number does not go out. Checked every step rather
      // than once at the start — a run's name can be edited mid-flight, and the
      // step after the edit is as much of a send as the first one was.
      const blocked = await caseNumberBlock(run, src);
      if (blocked) {
        await saveRun(W.markError(run, blocked, Date.now()));
        notify("Workflow stopped", W.runLabel(run).title + " — " + blocked);
        return;
      }
      const plan = W.planRun(src);
      const step = plan[run.stepIndex];
      if (!step) {
        await saveRun(
          Object.assign({}, run, { status: "done", phase: "idle", finishedAt: Date.now() })
        );
        return;
      }

      // A pause the workflow itself asked for. Handled here rather than in a
      // tab: there is no conversation involved, nothing to send, and nothing to
      // read — it is a gate between two steps.
      //
      // The run steps PAST it first, the way any step is done once it has
      // happened, so Resume — yours or the clock's — carries straight on with
      // the step after it rather than pausing again on the same gate.
      const planned = W.planRun(W.runSource(run, wf))[run.stepIndex];
      if (planned && planned.kind === "pause") {
        const mins = planned.pauseMinutes;
        const at = mins > 0 ? Date.now() + mins * 60000 : null;
        const past = Object.assign({}, run, { stepIndex: run.stepIndex + 1 });
        const label = W.runLabel(run).title;
        await saveRun(
          Object.assign({}, W.markPausedForStep(past, Date.now(), at), {
            note: at
              ? "paused by step " + planned.label + " for " + W.formatMs(mins * 60000) +
                " — carrying on by itself at " + new Date(at).toLocaleTimeString() +
                ", or Resume to go now"
              : "paused by step " + planned.label + " — read the work so far, then Resume",
          })
        );
        notify(
          at ? "Workflow paused for a while" : "Workflow paused for you",
          label + " — " +
            (at
              ? "step " + planned.label + " pauses it for " + W.formatMs(mins * 60000) + "."
              : "step " + planned.label + " pauses it until you resume.")
        );
        await reschedule();
        return;
      }

      // Same gate as a scheduled send: a run driven through the real UI has
      // nothing to fall back on if Claude is down, so it waits — with the same
      // 6-hour ceiling, and Run now still overrides it.
      const gate = await outageGate(
        run,
        Object.assign({}, opts, {
          // Told in advance not to wait one out.
          force: (opts && opts.force) || W.ignoresOutage(run),
          // Go anyway, pressed on this run or any other, during this outage.
          usePass: true,
          // The step's model, or the chat's. Naming none leaves outageGate to
          // fall back to your default.
          model: W.stepModel(run, wf, null),
        })
      );
      if (gate.hold) {
        const firstHold = run.status !== "waiting";
        await saveRun(W.markHeld(run, gate.reason, Date.now()));
        if (firstHold)
          notify(
            "Workflow is waiting",
            W.runLabel(run).title + " — " +
              "holding at step " + (run.stepIndex + 1) + " until Claude recovers (" + gate.reason + ")."
          );
        ensureStatusAlarm(true);
        return;
      }
      // Nothing left to send into. Pause rather than post a message that will
      // be refused and then wait an hour for a reply that can't come — and
      // pause holding an arrangement to pick itself back up, since the only
      // thing it is waiting for arrives on a schedule.
      const meter = (await get(STATE_KEY))[STATE_KEY];
      if (W.usageBlocked(meter, Date.now())) {
        const back = W.usageBackAt(meter);
        await saveRun(
          Object.assign({}, W.markPausedForUsage(run, Date.now(), back), {
            note:
              "paused before step " + (run.stepIndex + 1) + " — your Claude usage has run out. " +
              (back
                ? "Carrying on by itself when it returns at " + new Date(back).toLocaleTimeString() + "."
                : "Carrying on by itself when it returns."),
          })
        );
        notify(
          "Workflow paused",
          W.runLabel(run).title + " — out of usage before step " + (run.stepIndex + 1) +
            (back ? ". Resumes itself at " + new Date(back).toLocaleTimeString() : ". Resumes itself when usage returns") + "."
        );
        await reschedule();
        return;
      }

      const heldNote = gate.expired
        ? "step " + (run.stepIndex + 1) + " sent after waiting " + S.fmtWaited(gate.waitedMs)
        : // Not held at all, because the outage is somebody else's models. Said
          // out loud: an outage warning on the pill and a run carrying on
          // regardless needs an explanation on the run itself.
          gate.spared
          ? "Claude is down for " + gate.spared + " — this run isn't on it"
          : null;

      // A chat standing in as step 0: take its latest reply as the opening
      // hand-off. Read here rather than at Start, because a scheduled run may
      // have been queued hours ago and what matters is what's in that chat when
      // it actually goes.
      if (run.seedFrom && !(run.lastReply || "").trim()) {
        const from = W.chatName(src, run.seedFrom);
        const got = await harvestChat(run, src, run.seedFrom, from);
        if (!got.ok) {
          await saveRun(
            W.markError(run, "couldn't read " + from + " to start from — " + got.error, Date.now())
          );
          notify("Workflow stopped", W.runLabel(run).title + " — " + got.error);
          return;
        }
        run = await saveRun(
          Object.assign({}, run, {
            lastReply: got.text,
            seedFrom: null,
            note: "started from " + got.from + "'s latest reply (" + got.chars + " chars)",
          })
        );
      }

      // Re-attaching to a step whose message already went out must NOT send it
      // again — it waits for the reply that is already coming.
      const awaitOnly = run.phase === "awaiting-reply";
      // A step that starts a conversation waits for its page's turn
      // (W.composerTurn) before its tab is opened. Having waited, the run is
      // looked at afresh: it may have been paused meanwhile.
      if (!awaitOnly && !step.parallel) {
        const savedNow = (run.chats && run.chats[step.chatId]) || {};
        const key = W.composerKey(savedNow.url || chatTargetUrl(W.getChat(src, step.chatId) || {}));
        if (key && (await awaitComposerTurn(key, runId, run.stepIndex))) continue;
      }
      const now = Date.now();
      // The meter as it stands before this step. What it reads when the step
      // lands, less this, is what your usage did while the step ran.
      const usageBefore = W.usageSample((await get(STATE_KEY))[STATE_KEY]);
      run = await saveRun(
        W.markSending(
          Object.assign({}, W.markStarted(run, now), heldNote ? { note: heldNote } : {}),
          now,
          usageBefore
        )
      );

      // Steps that run at the same time: sent together, waited on together, and
      // folded into one hand-off when the last of them lands. Everything above
      // — the outage gate, the usage check, the run's own clock — applies to the
      // wave as a whole, which is why this sits here rather than earlier.
      if (step.parallel) {
        const waved = await driveWave(runId, run, src, plan, step);
        if (!waved.ok) return;
        continue;
      }

      const chat = W.getChat(src, step.chatId) || {};
      const saved = (run.chats && run.chats[step.chatId]) || {};
      const { tab, windowId, sentAlready } = await stepTab(run, saved.url, chat, step.chatId, { noteSent: !awaitOnly });
      // Its message had gone already: the run now says so, and the next pass
      // waits for the reply in that conversation.
      if (sentAlready) continue;
      if (windowId != null && windowId !== run.windowId)
        run = await saveRun(W.withWindow(run, windowId));
      if (!tab) {
        await saveRun(W.markError(await readRun(runId), "could not open a claude.ai tab", Date.now()));
        notify("Workflow stopped", "Could not open a claude.ai tab.");
        return;
      }

      const docs = W.allDocs(src)
        .filter((d) => step.docIds.indexOf(d.id) !== -1)
        .map((d) => ({ id: d.id, name: d.name, type: d.type, bundled: d.bundled || 0 }));

      // Cleaned of the matter's real names before it is sent — see chatTitleFor.
      const naming =
        run.nameChats !== false && step.firstInChat && W.ownsChatName(saved)
          ? await chatTitleFor(run, step.chatName)
          : { title: null, held: null };
      const payload = {
        type: "cum-wf-step",
        runId: runId,
        stepIndex: run.stepIndex,
        chatId: step.chatId,
        chatName: step.chatName,
        total: plan.length,
        awaitOnly: awaitOnly,
        // The phrase this step's reply must contain before the run moves on.
        // Computed from the plan at dispatch, never stored — which is what
        // makes a change to the rule reach workflows and runs that already
        // exist, including one paused mid-flight.
        marker: step.marker || null,
        text: W.composeStepText(step, run.lastReply),
        files: awaitOnly ? [] : docs,
        // The model this step answers on. A step that names its own switches to
        // it wherever it is — claude.ai's picker works inside an existing
        // conversation, which is what lets one chat draft on one model and
        // revise on another. A chat's own setting stays first-message-only:
        // changing the model of a conversation the run didn't open would reach
        // into work that was already there.
        model: step.model && (step.modelOverride || !saved.url) ? step.model : null,
        // What to call this conversation, when the run is the one opening it.
        // ownsChatName is the test for that: a chat the run was pointed at
        // already had a link, and retitling a conversation you started yourself
        // is not the extension's business — while one the run's own send opened
        // stays the run's to name even on a resume, so a step re-attached after
        // a worker restart can catch up a rename the send-time pass never made.
        firstInChat: step.firstInChat && W.ownsChatName(saved),
        expectUrl: saved.url || null,
        title: naming.title,
        titleHeld: naming.held,
        codeRepo: step.firstInChat && !saved.url ? (chat.target && chat.target.codeRepo) || null : null,
        approval: step.approval || null,
        // The run's first message into this conversation — see the wave payload.
        runStart: !!(step.firstInChat || !saved.url),
        // Only on the way in — see the wave payload for why.
        coworkProject:
          step.firstInChat && !saved.url && chatProjectPage(chat)
            ? (chat.target && chat.target.projectName) || null
            : null,
        coworkProjectId: step.firstInChat && !saved.url ? chatProjectPage(chat) : null,
      };
      let res = await sendPastBlank(tab.id, payload);

      // A page that never answers usually has a stale content script: the
      // extension was reloaded (or updated) while this tab stayed open, which
      // orphans it. Reload the tab to inject fresh scripts and try once more.
      if (res && !res.ok && /no response from page/.test(res.error || "")) {
        // But re-read the run first. If the page managed to send before it went
        // quiet, the retry must WAIT for the reply rather than post the message
        // a second time.
        const mid = await readRun(runId);
        const alreadySent = !!(mid && mid.phase === "awaiting-reply");
        try {
          await chrome.tabs.reload(tab.id);
          await waitTabComplete(tab.id, 30000);
          await sleep(3000);
          res = await sendStep(
            tab.id,
            alreadySent ? Object.assign({}, payload, { awaitOnly: true, files: [] }) : payload
          );
        } catch (e) {
          /* keep the original failure */
        }
      }
      if (res && res.moved) res = await reattachMoved(runId, step.chatId, chat, payload, res, null);

      const after = await readRun(runId);
      if (!after || after.status === "canceled") return;
      if (!res || !res.ok) {
        // Cancelled, or paused because the reply came back cut off — the page
        // has already recorded why. Neither is an error to report over the top
        // of it.
        if (res && (res.canceled || res.paused)) {
          if (res.paused)
            notify(
              "Workflow paused",
              W.runLabel(run).title + " — Claude's response was interrupted at step " +
                (run.stepIndex + 1) + ". Read the chat, then Resume."
            );
          return;
        }
        await saveRun(W.markError(after, (res && res.error) || "unknown", Date.now()));
        notify(
          "Workflow stopped",
          W.runLabel(after).title + " failed at step " + (after.stepIndex + 1) + ": " +
            ((res && res.error) || "unknown")
        );
        return;
      }
      await recordStepUsage(run, after);
      if (after.status === "done") {
        await noteRunUsage(after);
        notify(
          "Workflow finished",
          W.runLabel(after).title + " — all " + plan.length + " steps done."
        );
        return;
      }
      if (after.stepIndex === run.stepIndex) {
        // The page said OK but the run hasn't moved here yet. It reports where
        // it left the run, so give the storage write a moment to land before
        // concluding anything went wrong.
        if (res.stepIndex != null && res.stepIndex > run.stepIndex) {
          await sleep(1000);
          const again = await readRun(runId);
          if (again && again.stepIndex > run.stepIndex) continue;
        }
        await saveRun(
          W.markError(
            after,
            "the page reported this step finished but recorded no result for it — " +
              "its reply was not saved, so the next step would have nothing to carry",
            Date.now()
          )
        );
        return;
      }
    }
  } finally {
    drivingRuns.delete(runId);
  }
}

// Start (or continue) whatever the given event makes due. Runs go one at a time
// — each one is already driving a full conversation.
// A run that paused only because the window was empty lifts its own pause.
//
// The METER decides, never the clock: the reset time a run recorded when it
// stopped is what the alarm is set by, but a window can reopen early, late, or
// at a time the meter had wrong, and the reading is the only thing that knows.
// So a wake-up that arrives while usage is still gone does nothing at all and
// leaves the run exactly as it is — the next reading will come along, and the
// storage listener means every meter update is one.
// A timed pause step's time is up. The same act as Resume, and deliberately the
// same code path: what the clock does when you aren't there must be what you
// would have done if you were.
async function resumeClockRuns() {
  const due = W.clockWaitingRuns(await readRuns(), Date.now());
  if (!due.length) return;
  for (const r of due) {
    const run = await readRun(r.id);
    if (!run || run.status !== "paused" || run.resumeOnUsage) continue;
    if (!(typeof run.resumeAt === "number" && run.resumeAt <= Date.now())) continue;
    const resumed = W.reviseRun(
      run,
      {
        stepIndex: run.stepIndex,
        phase: run.phase === "awaiting-reply" ? "awaiting-reply" : "idle",
      },
      Date.now()
    );
    await saveRun(
      Object.assign({}, W.holdPaused(resumed), {
        pausedByStep: false,
        note: "carried on by itself — the pause was up",
      })
    );
    notify(
      "Workflow resumed",
      W.runLabel(run).title + " — the pause is up, carrying on from step " + (run.stepIndex + 1) + "."
    );
    driveRun(run.id);
  }
  await reschedule();
}

let resumeBusy = null; // the alarm and a meter update can arrive together
async function resumeUsageRuns() {
  if (resumeBusy) return resumeBusy;
  resumeBusy = doResumeUsageRuns().finally(() => {
    resumeBusy = null;
  });
  return resumeBusy;
}

async function doResumeUsageRuns() {
  const runs = await readRuns();
  if (!W.usageWaitingRuns(runs).length) return;
  const meter = (await get(STATE_KEY))[STATE_KEY];
  if (W.usageBlocked(meter, Date.now())) return; // early wake-up; nothing to do yet
  let woke = false;
  for (const r of W.usageWaitingRuns(runs)) {
    // Re-read: this can be reached from the alarm and from a meter update at
    // once, and resuming a run twice would drive the same step in two places.
    const run = await readRun(r.id);
    if (!run || run.status !== "paused" || !run.resumeOnUsage) continue;
    const resumed = W.reviseRun(
      run,
      {
        stepIndex: run.stepIndex,
        // A message that already went out is waited for, not sent again — the
        // same distinction Resume makes by hand.
        phase: run.phase === "awaiting-reply" ? "awaiting-reply" : "idle",
      },
      Date.now()
    );
    await saveRun(
      Object.assign({}, W.holdPaused(resumed), {
        note: "carried on by itself — usage is back",
      })
    );
    notify(
      "Workflow resumed",
      W.runLabel(run).title + " — usage is back, carrying on from step " + (run.stepIndex + 1) + "."
    );
    woke = true;
    driveRun(run.id);
  }
  if (woke) await reschedule();
}

// Where the step that went quiet was running: the tab this run opened for the
// step's chat, and what has become of it. Ids, an address and flags only.
async function stallTab(run) {
  try {
    const step = W.planRun(W.runSource(run, null))[run.stepIndex];
    const id = step ? (await readOpenedTabs(run.id))[step.chatId] : null;
    if (typeof id !== "number") return { chat: step ? step.chatId : null, tabState: "none recorded" };
    let t = null;
    try {
      t = await chrome.tabs.get(id);
    } catch (e) {
      return { chat: step.chatId, tabId: id, tabState: "gone" };
    }
    return {
      chat: step.chatId,
      tabId: id,
      tabUrl: (t && (t.url || t.pendingUrl)) || "",
      windowId: t ? t.windowId : null,
      tabState: W.tabState(t),
    };
  } catch (e) {
    return { tabState: "unknown" };
  }
}

// The watchdog's looks, one at a time. When storage or the whole browser
// stalls, the keepalive alarms pile up and are all answered together, and each
// used to count the same quiet step again from its own old reading: two
// take-backs half a second apart, and runs stopped as "went quiet 4 times"
// whose replies were in the chat (the owner's Dec 31 export).
const WATCH_KEY = "cum_wf_watch";
const WATCH_LOOK_MAX_MS = 60 * 1000;
let watchLook = 0; // when the look under way began; 0 for none

// When the watchdog began watching without a break (W.watchSince).
async function watchingSince() {
  try {
    const was = (await chrome.storage.session.get(WATCH_KEY))[WATCH_KEY] || null;
    const next = W.watchSince(was, Date.now());
    if (next.gap) diag("watch.gap", { ms: next.gap, grace: next.since === next.at });
    await chrome.storage.session.set({ [WATCH_KEY]: { at: next.at, since: next.since, gaps: next.gaps } });
    return next.since;
  } catch (e) {
    return 0;
  }
}

async function startRuns(kind /* "time" | "reset" | "hold" | "pickup" */) {
  if (kind !== "pickup") return startDueRuns(kind, null);
  const mine = Date.now();
  if (watchLook && mine - watchLook < WATCH_LOOK_MAX_MS) return;
  watchLook = mine;
  // The look only: driving what it finds goes on for hours.
  const looked = () => {
    if (watchLook === mine) watchLook = 0;
  };
  try {
    return await startDueRuns(kind, looked);
  } finally {
    looked();
  }
}

async function startDueRuns(kind, looked) {
  const runs = await readRuns();
  let beats = {};
  if (kind === "pickup") {
    beats = await readBeats(runs.map((r) => r.id));
    // Time nobody was watching (the computer asleep, Chrome stalled) is not
    // time a step was quiet: its page could not report then either.
    const since = await watchingSince();
    for (const id of Object.keys(beats)) beats[id] = Math.max(beats[id], since);
  }
  const now = Date.now();
  const due =
    kind === "hold"
      ? W.heldRuns(runs)
      : kind === "reset"
      ? W.pendingResetRuns(runs)
      : kind === "pickup"
      ? W.pickupRuns(runs, now, W.STALE_MS, beats)
      : W.dueRuns(runs, now);
  // A step taken back from a driver that died is counted, and past
  // W.MAX_STALLS the run stops and says so instead of opening the chat again.
  const stopped = new Set();
  if (kind === "pickup") {
    for (const r of W.stalledMidStep(runs, now, W.STALE_MS, beats)) {
      if (drivingRuns.has(r.id)) continue; // still in hand here; nothing to take back
      const fresh = await readRun(r.id);
      if (!fresh || fresh.status !== "running" || fresh.phase !== r.phase) continue;
      // Moved on, or taken back, since the reading above.
      if (!W.stalledMidStep([fresh], Date.now(), W.STALE_MS, beats).length) continue;
      const counted = W.noteStall(fresh, Date.now());
      await saveRun(counted.run);
      diag("run.stall", Object.assign(
        { run: fresh.id, stepIndex: fresh.stepIndex, phase: fresh.phase, count: counted.count, stop: counted.stop },
        W.stallFacts(fresh, beats[fresh.id], now),
        await stallTab(fresh)
      ));
      if (counted.stop) {
        stopped.add(r.id);
        notify("Workflow stopped", W.runLabel(fresh).title + " — " + counted.message);
      }
    }
  }
  const go = due.filter((r) => !stopped.has(r.id));
  if (looked) looked();
  // Concurrently. Runs are independent — their own window, their own
  // conversations, their own storage keys — and a run is hours long, so driving
  // them one after another would mean a second matter queued for the same
  // trigger didn't start until the first had finished. (Pressing Start twice
  // always ran them side by side; this makes the scheduled path agree.)
  await Promise.all(go.map((r) => driveRun(r.id)));
  if (due.length) await reschedule();
}

// Refresh the cached project list. Rather than scrape the (virtualized) grid,
// drive the page's own project API: open/reuse a claude.ai tab, ask its content
// script to trigger an API pull, and wait for the harvested list to land in
// storage. This is hidden-tab friendly — no DOM rendering needed — and returns
// every project, not just the ones that happened to paint.
async function readProjects() {
  return (await get("cum_projects")).cum_projects || [];
}

async function refreshProjects() {
  const before = await readProjects();
  let tab;
  let createdTab = false;
  try {
    const tabs = await new Promise((res) =>
      chrome.tabs.query({ url: "https://claude.ai/*" }, (t) => res(t || []))
    );
    if (tabs.length) {
      tab = tabs[0]; // reuse an already-open claude.ai tab
    } else {
      tab = await chrome.tabs.create({ url: "https://claude.ai/new", active: false });
      createdTab = true;
      await waitTabComplete(tab.id, 30000);
      await sleep(1500); // let the content scripts attach
    }
  } catch (e) {
    return { error: "could not open a claude.ai tab" };
  }

  // Kick off API-based discovery (retry in case the content script isn't ready).
  for (let i = 0; i < 3; i++) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "cum-discover-projects" });
      break;
    } catch (e) {
      await sleep(1200);
    }
  }

  // Wait for the authoritative list to land, up to ~15s. It may grow (new
  // projects) or shrink (deleted ones), so break as soon as the SET changes.
  const key = (list) => list.map((p) => p.uuid).sort().join(",");
  const beforeKey = key(before);
  let projects = before;
  for (let i = 0; i < 15; i++) {
    await sleep(1000);
    const now = await readProjects();
    projects = now;
    if (key(now) !== beforeKey) break; // added or removed
  }

  if (createdTab) {
    try {
      chrome.tabs.remove(tab.id);
    } catch (e) {}
  }
  return { projects };
}

// ---- the Links button's open sets ---------------------------------------------
// key (the chat and its ruling) -> the tab ids that press opened. Session
// storage: it outlives the worker's restarts and is gone with the browser, as
// the tabs are.
const LINKS_OPEN_KEY = "cum_links_open";

function linksSessionArea() {
  return chrome.storage.session || chrome.storage.local;
}

async function linksSetSave(key, ids) {
  const area = linksSessionArea();
  const got = await area.get(LINKS_OPEN_KEY);
  const map = (got && got[LINKS_OPEN_KEY]) || {};
  if (ids && ids.length) map[key] = ids;
  else delete map[key];
  await area.set({ [LINKS_OPEN_KEY]: map });
}

async function linksSetAlive(key) {
  const area = linksSessionArea();
  const got = await area.get(LINKS_OPEN_KEY);
  const ids = ((got && got[LINKS_OPEN_KEY]) || {})[key] || [];
  const alive = [];
  for (const id of ids) {
    try {
      if (await chrome.tabs.get(id)) alive.push(id);
    } catch (e) {
      /* closed */
    }
  }
  return alive;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "cum-refresh-projects") {
    refreshProjects()
      .then(sendResponse)
      .catch((e) => sendResponse({ error: String(e) }));
    return true;
  }
  // The Links button beside Ruling: every link in a tentative, opened in tabs
  // after the chat's own, in the order the ruling cites them, without taking
  // focus off the chat. Filtered again here — the page is not trusted to say
  // what a tab may be opened on.
  // The Links button is a toggle: open, then press again to close what it
  // opened. Only the tabs it opened, and only those still open — one the
  // reader closed on their own is already gone.
  if (msg && msg.type === "cum-links-state" && msg.key) {
    linksSetAlive(String(msg.key))
      .then((alive) => sendResponse({ ok: true, open: alive.length }))
      .catch(() => sendResponse({ ok: false, open: 0 }));
    return true;
  }
  if (msg && msg.type === "cum-close-links" && msg.key) {
    (async () => {
      const key = String(msg.key);
      const alive = await linksSetAlive(key);
      let closed = 0;
      if (alive.length) {
        try {
          await chrome.tabs.remove(alive);
          closed = alive.length;
        } catch (e) {
          for (const id of alive) {
            try {
              await chrome.tabs.remove(id);
              closed++;
            } catch (e2) {
              /* gone already */
            }
          }
        }
      }
      await linksSetSave(key, []);
      return { ok: true, closed };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg && msg.type === "cum-open-links" && Array.isArray(msg.urls)) {
    (async () => {
      const T = self.CUMTentative;
      // The order is the page's (cases first, then the rest — T.orderLinks),
      // kept here: each tab goes after the last, so the cases are one run on
      // the left. The pdf viewer's ceiling for a deliberate request.
      const urls = (T && T.linksToOpen ? T.linksToOpen(msg.urls) : []).slice(0, 120);
      const from = sender && sender.tab;
      let index = from && typeof from.index === "number" ? from.index + 1 : undefined;
      let opened = 0;
      const ids = [];
      for (const url of urls) {
        try {
          const opts = { url, active: false };
          if (from && typeof from.windowId === "number") opts.windowId = from.windowId;
          if (index !== undefined) opts.index = index++;
          if (from && typeof from.id === "number") opts.openerTabId = from.id;
          const tab = await chrome.tabs.create(opts);
          opened++;
          if (tab && tab.id != null) ids.push(tab.id);
        } catch (e) {
          /* one link that will not open does not stop the rest */
        }
      }
      // One tab group of their own, named for the chat (the owner's choice,
      // November 2026; the pdf viewer's "Open all" does the same with
      // "Cases"): a ruling's links arrive as one labelled block that can be
      // collapsed or closed together, rather than as loose tabs or as new
      // members of whatever group the chat sits in. The order inside is kept
      // — cases on the left. A browser that will not group them has still
      // opened every one.
      if (chrome.tabs.group && ids.length) {
        try {
          const createProperties = from && typeof from.windowId === "number" ? { windowId: from.windowId } : {};
          const groupId = await chrome.tabs.group({ tabIds: ids, createProperties });
          if (chrome.tabGroups && chrome.tabGroups.update) {
            // Named for the chat ("<chat> Links", T.linksGroupTitle), so two
            // chats' groups are told apart.
            const title = typeof msg.group === "string" && msg.group.trim() ? msg.group.trim().slice(0, 60) : "Ruling links";
            await chrome.tabGroups.update(groupId, { title, color: "blue", collapsed: false });
          }
        } catch (e) {
          /* ungrouped, but open */
        }
      }
      // Remembered by the set's key (the chat and the ruling), so the same
      // button pressed again closes them — see cum-close-links.
      if (msg.key && ids.length) await linksSetSave(String(msg.key), ids);
      return { ok: true, opened, asked: urls.length };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  // PDF+'s Claude button (src/pdfplus-run.js): claude.ai was opened with the
  // bare marker only to reach this extension, so its tab goes, and Options
  // shows on Workflows — the open one told to look for PDF+'s request again,
  // or a new one, which looks when it loads.
  if (msg && msg.type === "cum-pdfplus-run") {
    (async () => {
      // In a window of its own, never a tab of the window in front (the
      // owner, 2026-11-25: runs from PDF+ opened in a window that "had a
      // different case's ecourt page up"). The run made from it keeps this
      // window as its own (cum-wf-run), so the setup and the run's chats are
      // one window. An Options page already open elsewhere is left alone: it
      // is not told to recheck, so only the new one sets the run up.
      // "&pdfplus-run": this copy, and no other Options page, sets the
      // request's run up (src/pdfplus-run.js) — an Options page that happens
      // to load meanwhile (a run window's pinned one, a reload) only shows it.
      const base = chrome.runtime.getURL("src/options.html");
      try {
        await chrome.windows.create({ url: base + "#workflows&pdfplus-run", focused: true, state: "maximized" });
      } catch (e) {
        await chrome.windows.create({ url: base + "#workflows&pdfplus-run", focused: true });
      }
      const from = sender && sender.tab && sender.tab.id;
      if (from != null) {
        try { await chrome.tabs.remove(from); } catch (e) { /* closed already */ }
      }
    })();
    return false;
  }
  // The Options page a run was set up on, once that run has started
  // (options.js): closed where the run's chats are in another window and its
  // own window holds nothing else (W.setupPageAction).
  if (msg && msg.type === "cum-pdfplus-setup-done" && msg.runId) {
    (async () => {
      const tab = sender && sender.tab;
      if (!tab || typeof tab.id !== "number") return;
      const run = await readRun(msg.runId);
      if (!run) return;
      const inIt = await tabsInWindow(tab.windowId);
      const onlyOptions = optionsTabsOnly(inIt);
      const what = W.setupPageAction(run.windowId, tab.windowId, onlyOptions);
      diag("setup.page", { run: run.id, action: what, tabId: tab.id, windowId: tab.windowId, runWindowId: typeof run.windowId === "number" ? run.windowId : null });
      if (what === "later") {
        await withSetupPages((had) => Object.assign({}, had, { [run.id]: tab.id }));
        // The run's first chat may have opened while this was written down.
        await closeSetupPage(run.id);
        return;
      }
      if (what !== "close") return;
      try {
        // The window with it where it holds nothing else; else this tab alone.
        await chrome.tabs.remove(onlyOptions ? inIt.map((t) => t.id) : tab.id);
      } catch (e) {
        /* closed already */
      }
    })();
    return false;
  }
  if (msg && msg.type === "cum-open-options") {
    try {
      chrome.runtime.openOptionsPage();
    } catch (e) {}
  }
  if (msg && msg.type === "cum-run-now" && msg.jobId) {
    (async () => {
      if (running) return { ok: false, error: "another job is running" };
      const { [JOBS_KEY]: jobs } = await get(JOBS_KEY);
      const job = J.getJob(jobs || [], msg.jobId);
      if (!job) return { ok: false, error: "job not found" };
      running = true;
      try {
        // An explicit Run now overrides the outage gate — the operator can see
        // the warning on the pill and has decided to try anyway.
        await executeJob(job, { force: true });
      } finally {
        running = false;
      }
      return { ok: true };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  // Queue a workflow run. The options page hands over the workflow id and a
  // trigger; the run itself is minted here so only one place decides what a
  // fresh run looks like.
  if (msg && msg.type === "cum-wf-run" && msg.workflowId) {
    (async () => {
      const wf = W.getWorkflow((await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [], msg.workflowId);
      if (!wf) return { ok: false, error: "workflow not found" };
      const problems = W.validate(wf).filter((p) => !/aren't assigned to a chat/.test(p));
      if (problems.length) return { ok: false, error: problems[0] };
      const now = Date.now();
      // A workflow is a template. The run takes this matter's name and its
      // papers; the template goes straight back to its resting name with no
      // documents, ready to be armed for the next matter — even while this run
      // is still going, which is why the run owns the documents from here.
      let run = W.newRun(wf, crypto.randomUUID(), now, msg.trigger, wf.docs);
      // A run for a case PDF+ asked for (the owner, 2026-11-25: runs from PDF+
      // "are still oopening in existing windows" … the window "had a different
      // case's ecourt page up"): never the window last used. Its window is
      // settled here, as it is made: the case's own window if one is open
      // (caseEcourtWindow), else the window this Options page was opened in
      // for the request, a new one holding nothing but Options (cum-pdfplus-run),
      // else a window of its own at its first step (newWindow).
      if (msg.pdfplus && typeof msg.pdfplus === "object") {
        const caseUrl = W.caseWindowUrl(msg.pdfplus.ecourtUrl || "") || null;
        // Where it came from (the request's id and the case, never the
        // folder's path), so its chats can offer Next run on the same folder.
        const RQ = self.CUMPdfPlusRun;
        const origin = RQ && msg.pdfplus.origin ? RQ.originOf(msg.pdfplus.origin) : null;
        run = Object.assign({}, run, { newWindow: true, caseWindowUrl: caseUrl }, origin ? { pdfplusOrigin: origin } : {});
        // The case's earlier runs number this one, so its chats' titles say
        // "(Run 2)", "(Run 3)" rather than repeat the last run's (W.caseRunCount).
        if (origin) {
          const count = W.caseRunCount(await readRuns(), origin, run.id);
          if (count > 0) run = Object.assign({}, run, { rerunCount: count });
        }
        const caseKey = W.runCaseKey(run);
        const fits = await caseWindowTest(caseKey, caseUrl);
        let home = caseUrl ? await caseEcourtWindow(caseUrl, fits) : null;
        // A Next run: the window of the chat it was asked from — when that
        // window is the case's own. Pressed in a chat you opened in your
        // everyday window, it is not, and the run does not go there.
        if (home == null && typeof msg.pdfplus.homeWindow === "number") {
          try {
            const w = await chrome.windows.get(msg.pdfplus.homeWindow);
            if (w && w.type === "normal" && (!fits || (await fits(w.id)))) home = w.id;
            else if (w) diag("window.refused", { run: run.id, windowId: w.id, why: "Next run was pressed in a window that is not the case's own" });
          } catch (e) {
            /* closed since */
          }
        }
        // Else a window that is already the case's (an earlier run's).
        if (home == null && fits) home = await caseHomeWindow(fits);
        if (home == null && sender && sender.tab && typeof sender.tab.windowId === "number") {
          const base = chrome.runtime.getURL("src/options.html");
          const inIt = await tabsInWindow(sender.tab.windowId);
          // Not one an earlier run made for another case, its chats since closed.
          const madeFor = (await madeCaseWindows())[sender.tab.windowId];
          if (inIt.length && inIt.every((t) => t && (t.url || t.pendingUrl || "").indexOf(base) === 0) && (!madeFor || madeFor === caseKey)) home = sender.tab.windowId;
        }
        if (home != null) {
          run = W.withWindow(run, home);
          await noteCaseWindow(home, caseKey);
        }
        diag("window.pick", { run: run.id, windowId: home, caseRun: !!caseKey, stage: "run created" });
      }
      // Told at the door rather than an hour later, for a run going out NOW. A
      // run being QUEUED is left alone deliberately: its key is attached in the
      // run editor, which is a thing you do after making the run — and the
      // gate in driveRun still stops it when its moment comes.
      if (run.trigger.type === "now") {
        const blocked = await caseNumberBlock(run, W.runSource(run, wf));
        if (blocked) return { ok: false, error: blocked };
      }
      await saveRun(run);
      const workflows = (await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [];
      await set({ [WORKFLOWS_KEY]: W.upsertWorkflow(workflows, W.resetToTemplate(wf, now)) });
      await reschedule();
      // A draft has no trigger yet — it sits in the runs list until it's given
      // one. Everything that picks runs up gates on "pending", so nothing here
      // has to know about it.
      if (run.trigger.type === "now") driveRun(run.id); // long-running: don't await
      return { ok: true, runId: run.id };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // Change when a queued run goes off — a different time, or across to "when
  // usage resets" or straight away.
  // Run a finished run again: a fresh draft from its own plan, starting where
  // you said, in its conversations or in new ones.
  if (msg && msg.type === "cum-wf-rerun" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "run not found" };
      if (!W.canRerun(run))
        return { ok: false, error: "this run can't be re-run — tick it on the workflow first" };
      const next = W.rerunOf(run, msg.opts || {}, crypto.randomUUID(), Date.now());
      if (!next) return { ok: false, error: "could not build the re-run" };
      if (next.trigger && next.trigger.type === "now") {
        const blocked = await caseNumberBlock(next, W.runSource(next, null));
        if (blocked) return { ok: false, error: blocked };
      }
      await saveRun(next);
      await reschedule();
      // Armed to go, unless the caller parked it. Not awaited — a run is hours.
      const started = next.trigger && next.trigger.type === "now";
      if (started) driveRun(next.id);
      return { ok: true, runId: next.id, started: started };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  if (msg && msg.type === "cum-wf-retrigger" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "run not found" };
      if (!W.canRetrigger(run))
        return { ok: false, error: "this run has already started — pause it instead" };
      const t = msg.trigger || {};
      if (t.type === "time" && !(typeof t.at === "number" && t.at > Date.now()))
        return { ok: false, error: "pick a time in the future" };
      if (t.type === "now") {
        const blocked = await caseNumberBlock(run, W.runSource(run, null));
        if (blocked) return { ok: false, error: blocked };
      }
      const next = await saveRun(W.retrigger(run, t, Date.now()));
      await reschedule();
      if (next.trigger.type === "now") driveRun(next.id); // long-running: don't await
      return { ok: true };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // Pause at the next step boundary. The page driving the current step lets go
  // on its next poll, keeping the run's place — so an edit can be made and
  // Resume picks up from exactly there.
  if (msg && msg.type === "cum-wf-pause" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "run not found" };
      await saveRun(W.markPaused(run, Date.now()));
      // Every chat this run is using, not only the one Pause was pressed in.
      // The pages driving a step see the pause in storage and stop their own
      // answer; this covers the rest of the run's window — a tab whose step has
      // already handed back but whose reply is still being written, and a tab
      // the worker was about to give a step to.
      stopGeneratingIn(run);
      await reschedule();
      return { ok: true };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // Push on through an outage. Not a resume — the run may be perfectly happy —
  // it is the answer to "this outage doesn't touch what I'm doing". It lasts
  // through THIS outage and covers EVERY run (owner's instruction, November
  // 2026): any run, this one or a separate one started later, goes without
  // asking again while the status page shows nothing new, but a new incident —
  // or the next outage after this one ends — holds runs as usual. The
  // workflow's "Keep going during a claude.ai outage" switch is the whole-run
  // answer; this is not it.
  if (msg && msg.type === "cum-wf-ignore-outage" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "run not found" };
      await set({ [OUTAGE_PASS_KEY]: S.outagePass(await statusForGate(), Date.now()) });
      // Every run parked by the outage goes back to running, not only the one
      // the button was pressed on — the answer was about the outage.
      const note =
        "carrying on through this outage — you said it doesn't affect your runs; a new one will hold them again";
      const waiting = W.heldRuns(await readRuns());
      for (const r of waiting) {
        await saveRun(
          Object.assign({}, W.reviseRun(r, { stepIndex: r.stepIndex, phase: r.phase }, Date.now()), { note })
        );
      }
      await reschedule();
      for (const r of waiting) driveRun(r.id);
      return { ok: true, released: waiting.length };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // Stop a usage pause lifting itself. Not a cancel and not a resume — the run
  // stays exactly where it is, and waits for you instead of for the meter.
  if (msg && msg.type === "cum-wf-hold-usage" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "run not found" };
      await saveRun(
        Object.assign({}, W.holdPaused(run), {
          note: "paused at step " + (run.stepIndex + 1) + " — waiting for you, not for usage",
        })
      );
      await reschedule();
      return { ok: true };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // Edit a run in progress — insert a step, fix a prompt, add this matter's
  // extra papers. It edits the RUN's own copy, never the template it came from.
  // The run editor's Save — and, when it asks for one, the START, in the SAME
  // message. It used to be two: save, then a second message from the page to
  // arm the run. Two messages to a service worker that is allowed to die
  // between them is a run that saves and then silently never goes, which is
  // the exact failure the editor's Run-now default exists to prevent. One
  // message, one handler, and the answer says whether it actually started.
  if (msg && msg.type === "cum-wf-edit-run" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "run not found" };
      if (run.status === "running")
        return { ok: false, error: "pause the run before editing it" };
      const now = Date.now();
      const saved = await saveRun(W.applyRunEdit(run, msg.patch || {}, now));
      const t = msg.trigger;
      // Saved, and nothing else asked for.
      if (!t || !t.type) return { ok: true, started: false };
      // The edit is already stored either way: everything below can only fail
      // to START it, and says so rather than reporting the save as failed.
      if (!W.canRetrigger(saved))
        return { ok: true, started: false, why: "it has already started — Pause is the tool now" };
      if (t.type === "time" && !(typeof t.at === "number" && t.at > now))
        return { ok: true, started: false, why: "that time has already passed" };
      if (t.type === "now") {
        const blocked = await caseNumberBlock(saved, W.runSource(saved, null));
        if (blocked) return { ok: true, started: false, why: blocked };
      }
      const next = await saveRun(W.retrigger(saved, t, now));
      await reschedule();
      if (next.trigger.type === "now") driveRun(next.id); // long-running: don't await
      return { ok: true, started: next.trigger.type !== "draft", trigger: next.trigger.type };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // Re-key a CASE from wherever the change was made: the run the given
  // conversation belongs to (or the named run), every member of its group —
  // a group is one case, one key — and any chat-level attachment shadowing
  // one of those conversations. Unlike an edit, this is allowed while a run
  // is RUNNING: the key is display-side only, and mid-run is precisely when
  // someone updates it from a chat.
  if (msg && msg.type === "cum-pseudo-rekey") {
    (async () => {
      const [runs, res] = await Promise.all([
        readRuns(),
        get(["cum_run_groups", "cum_pseudo_chats"]),
      ]);
      const plan = W.rekeyPlan(runs, res.cum_run_groups || [], {
        conv: msg.conv,
        runId: msg.runId,
      });
      for (const id of plan.runIds) {
        // Fresh read per run, so a concurrent write from the runner is never
        // clobbered by a stale copy.
        const run = await readRun(id);
        if (run) await saveRun(Object.assign({}, run, { pseudoKeyId: msg.keyId || null }));
      }
      const chats = res.cum_pseudo_chats || {};
      let dirty = false;
      for (const conv of plan.convs) {
        if (!(conv in chats)) continue; // a run-owned chat needs no entry of its own
        if (msg.keyId) {
          if (chats[conv] !== msg.keyId) {
            chats[conv] = msg.keyId;
            dirty = true;
          }
        } else {
          delete chats[conv];
          dirty = true;
        }
      }
      if (dirty) await set({ cum_pseudo_chats: chats });
      return { ok: true, runs: plan.runIds.length };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // Stop a run where it is. The page driving the current step notices on its
  // next poll and lets go; whatever Claude has already been sent stays sent.
  if (msg && msg.type === "cum-wf-cancel" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "run not found" };
      await saveRun(W.markCanceled(run, Date.now()));
      stopGeneratingIn(run); // the same reasoning as Pause, and more so
      await reschedule();
      return { ok: true };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // The eCourt button in a run's chats (src/run-panel.js; the owner,
  // 2026-12-01: open the case's eCourt page from the run "so I don't have to
  // go back to PDF+"). The run's own record names the page (caseWindowUrl,
  // given by PDF+'s request), never the page asking. It stays in the window
  // the chat is in: a tab there showing the case is brought forward
  // (W.caseEcourtTab), else the page opens as a new tab beside the chat. A
  // window holding eCourt is shared from then on (inCaseWindow), so Close
  // window leaves it, as it does an eCourt page E-Court Suite moved in.
  // Next run, in a run's chat (src/run-panel.js): the workflows to pick from
  // (names and ids only), and then the run itself, set up as PDF+'s Claude
  // button sets one up — Options on Workflows in a window of its own, which
  // finds the request in storage (src/pdfplus-run.js, "&pdfplus-again").
  if (msg && msg.type === "cum-wf-names") {
    (async () => {
      const list = (await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [];
      return { ok: true, workflows: list.filter((w) => w && w.id).map((w) => ({ id: w.id, name: String(w.name || "Workflow") })) };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // A page's diagnostics entry: scrubbed and written here (flushDiag).
  if (msg && msg.type === "cum-diag" && typeof msg.kind === "string") {
    const tab = sender && sender.tab;
    diag(
      "page." + msg.kind.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 32),
      Object.assign({}, msg.fields && typeof msg.fields === "object" ? msg.fields : {}, {
        tabId: tab ? tab.id : null,
        windowId: tab ? tab.windowId : null,
      })
    );
    sendResponse({ ok: true });
    return true;
  }
  if (msg && msg.type === "cum-pdfplus-again" && msg.runId && msg.workflowId) {
    (async () => {
      const RQ = self.CUMPdfPlusRun;
      if (!RQ) return { ok: false, error: "this extension's PDF+ module did not load" };
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "that run is gone" };
      if (!RQ.originOf(run.pdfplusOrigin)) return { ok: false, error: RQ.failText("noorigin") };
      const wf = W.getWorkflow((await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [], msg.workflowId);
      if (!wf) return { ok: false, error: "that workflow is gone" };
      const from = sender && sender.tab;
      const req = RQ.againRequest(run.pdfplusOrigin, wf, {
        id: crypto.randomUUID(),
        now: Date.now(),
        paste: !!msg.paste,
        pasteText: msg.paste && typeof msg.pasteText === "string" ? msg.pasteText : "",
        windowId: from && typeof from.windowId === "number" ? from.windowId : null,
      });
      if (!req) return { ok: false, error: "the request could not be made" };
      diag("nextrun.request", { run: run.id, fromChatUrl: from && from.url, windowId: from ? from.windowId : null, paste: !!msg.paste, pasteChars: req.pasteText ? req.pasteText.length : 0 });
      await chrome.storage.local.set({ [RQ.AGAIN_KEY]: req });
      const url = chrome.runtime.getURL("src/options.html") + "#workflows&pdfplus-again";
      try {
        await chrome.windows.create({ url, focused: true, state: "maximized" });
      } catch (e) {
        await chrome.windows.create({ url, focused: true });
      }
      return { ok: true };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  if (msg && msg.type === "cum-open-ecourt" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "that run is gone" };
      const url = W.caseWindowUrl(run.caseWindowUrl || "");
      if (!url) return { ok: false, error: "this run has no eCourt page" };
      const from = sender && sender.tab;
      const windowId = from && typeof from.windowId === "number" ? from.windowId : null;
      const have = windowId != null ? W.caseEcourtTab(await tabsInWindow(windowId), url) : null;
      if (have) {
        await chrome.tabs.update(have.id, { active: true });
        return { ok: true, opened: false };
      }
      const opts = { url, active: true };
      if (windowId != null) opts.windowId = windowId;
      if (from && typeof from.index === "number") opts.index = from.index + 1;
      await chrome.tabs.create(opts);
      return { ok: true, opened: true };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // Move to a step of a run, wherever it happened. The workflow index asks;
  // this owns the tabs, so it does the moving: find the conversation that step
  // ran in, bring it forward, and tell it which message to scroll to.
  //
  // This DOES focus a window, unlike everything else a run touches. You clicked
  // a step in order to go and read it; leaving you where you were would be the
  // bug.
  if (msg && msg.type === "cum-wf-goto" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "that run is gone" };
      const wf = W.getWorkflow((await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [], run.workflowId);
      const step = W.runDirectory(run, wf).find((s) => s.index === msg.stepIndex);
      if (!step) return { ok: false, error: "no such step" };
      if (!step.url) return { ok: false, error: "that chat hasn't been opened yet" };

      let tab = null;
      try {
        const all = await chrome.tabs.query({});
        tab = all.find((t) => t && t.url && J.sameConversationUrl(t.url, step.url)) || null;
      } catch (e) {
        /* fall through to opening one */
      }
      if (!tab) {
        // Closed since the run used it. A run still going gets its conversation
        // back in its OWN window, where the rest of them are. A finished one
        // has no window to keep together any more — reading it back is
        // ordinary browsing, so it opens beside whatever you're reading it
        // from.
        if (W.isRunActive(run)) {
          const opened = await runTab(run, step.url, true);
          tab = opened.tab;
        } else {
          try {
            tab = await chrome.tabs.create({
              url: step.url,
              active: true,
              windowId: (sender && sender.tab && sender.tab.windowId) || undefined,
            });
          } catch (e) {
            tab = null;
          }
        }
        if (!tab) return { ok: false, error: "couldn't open that conversation" };
        try {
          await waitTabComplete(tab.id, 20000);
        } catch (e) {
          /* it can still be told where to go */
        }
      }
      try {
        await chrome.tabs.update(tab.id, { active: true });
        if (tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
      } catch (e) {
        /* a tab that vanished between finding it and moving to it */
      }
      // Where to scroll, once it is looking at the right conversation. Sent a
      // few times: a tab that has only just been opened has no content script
      // listening yet, and the page it will render doesn't exist either.
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          const res = await chrome.tabs.sendMessage(tab.id, {
            type: "cum-goto-step",
            runId: msg.runId,
            stepIndex: step.index,
            prompt: step.prompt,
          });
          if (res && res.ok) break;
        } catch (e) {
          /* not ready yet */
        }
        await sleep(700);
      }
      return { ok: true };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // A page asks to be looked at. Cowork's project menu fetches its list only in
  // a tab that is on screen — the send that found this waited thirty-three
  // seconds on placeholders and stood down rather than post outside its
  // project. The ladder, decided by CW.tabRemedy:
  //   - a tab in a window that is NOT the one being worked in (or Chrome is
  //     not in front at all) becomes that window's visible tab. A visible tab
  //     of an unfocused window is visibilityState "visible", and nothing the
  //     user is looking at moves.
  //   - a tab BEHIND the one being worked in is moved out into a window of its
  //     own, unfocused — the first fix refused here ("switching your tab is
  //     not ours to do"), and it still is: the user's window keeps its tab,
  //     and this one becomes visible somewhere else.
  // Focus is a separate, opt-in rung (cum-borrow-focus, below).
  if (msg && msg.type === "cum-show-tab") {
    (async () => {
      const tab = sender && sender.tab;
      if (!tab || tab.id == null) return { ok: false, error: "no tab to show" };
      let focused = null;
      try {
        focused = await chrome.windows.getLastFocused();
      } catch (e) {
        /* treated as "nothing is focused", which is the cautious way round */
      }
      const remedy = CW.tabRemedy(tab, focused);
      if (remedy === "none") return { ok: true, why: "already the visible tab in its window" };
      if (remedy === "own-window" && msg.activateOnly)
        return { ok: false, error: "it is behind the tab you're working in, and was left there" };
      if (remedy === "activate") {
        try {
          await chrome.tabs.update(tab.id, { active: true });
        } catch (e) {
          return { ok: false, error: String((e && e.message) || e) };
        }
        return { ok: true, why: "made it the visible tab of its own window" };
      }
      // own-window. Maximized where Chrome will take it — claude.ai serves a
      // compact client below its breakpoint — and plain where it won't; the
      // window opens unfocused, and keepingFocus puts the screen back if the
      // window manager raised it anyway.
      let win = null;
      try {
        win = await keepingFocus(async () => {
          try {
            return await chrome.windows.create({ tabId: tab.id, focused: false, state: "maximized" });
          } catch (e) {
            return await chrome.windows.create({ tabId: tab.id, focused: false });
          }
        });
      } catch (e) {
        return {
          ok: false,
          error:
            "it is behind the tab you're working in, and moving it into a window of its own failed — " +
            String((e && e.message) || e),
        };
      }
      return {
        ok: true,
        why: "moved out from behind the tab you're working in into a window of its own, behind yours",
        windowId: win && win.id != null ? win.id : null,
      };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  // The rung above visibility. The owner's report after the first fix was
  // that the list arrives when the tab has FOCUS, so a page whose tab is on
  // screen and whose menu still shows placeholders may ask for the screen —
  // for a bounded time, only when the popup's switch allows it, never by
  // switching the tab of the window being worked in, and with focus handed
  // back afterwards (by the page when it is done, by a ceiling here if the
  // page never says).
  if (msg && msg.type === "cum-borrow-focus") {
    (async () => {
      const tab = sender && sender.tab;
      if (!tab || tab.id == null) return { ok: false, error: "no tab to focus" };
      const cfg = CW.coworkSettings((await get(CW.COWORK_KEY))[CW.COWORK_KEY]);
      if (!cfg.borrowFocus)
        return {
          ok: false,
          error:
            'off — the popup\'s "Borrow focus" switch is not on',
        };
      // Another page's loan is out: wait for it to come back (CW.loanTurn)
      // rather than hand it back from under a list still loading.
      const waitFrom = Date.now();
      let turn = CW.loanTurn(focusLoan, tab.id, Date.now());
      while (turn === "wait" && Date.now() - waitFrom < CW.LOAN_WAIT_MS) {
        await sleep(250);
        turn = CW.loanTurn(focusLoan, tab.id, Date.now());
      }
      if (turn === "wait")
        return {
          ok: false,
          error:
            "another run had the screen for its own project list for " +
            Math.round((Date.now() - waitFrom) / 1000) + "s and never gave it back",
        };
      const waited = Date.now() - waitFrom > 1000 ? Math.round((Date.now() - waitFrom) / 1000) : 0;
      // An expired loan whose timer was lost goes back before a new one starts.
      if (turn === "grant" && focusLoan) await returnFocus(null, "its time was up");
      const held = turn === "renew" ? focusLoan : null;
      let before = null;
      try {
        before = await chrome.windows.getLastFocused();
      } catch (e) {
        /* nothing to give back to, then */
      }
      if (!held && CW.tabRemedy(tab, before) === "own-window")
        return {
          ok: false,
          error: "it is behind the tab you're working in, and switching your tab is not ours to do",
        };
      if (held && held.timer) clearTimeout(held.timer);
      const ms = Math.max(1000, Math.min(30000, Math.floor(msg.ms) || 20000));
      try {
        await chrome.tabs.update(tab.id, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
      } catch (e) {
        if (held) focusLoan = null;
        return { ok: false, error: String((e && e.message) || e) };
      }
      // Renewed, the screen still came from where it first came from.
      const loan = held
        ? { from: held.from, fromFocused: held.fromFocused, windowId: tab.windowId, tabId: tab.id }
        : {
            from: before && before.id != null ? before.id : null,
            fromFocused: !!(before && before.focused),
            windowId: tab.windowId,
            tabId: tab.id,
          };
      focusLoan = Object.assign(
        { timer: setTimeout(() => returnFocus(null, "its ceiling passed"), ms), until: Date.now() + ms },
        loan
      );
      return {
        ok: true,
        why:
          (waited ? "waited " + waited + "s for another run's turn, then " : "") +
          "brought in front for up to " + Math.round(ms / 1000) + "s" +
          (loan.fromFocused ? ", then given back" : " (Chrome was not in front before, so there is nothing to give back to)"),
        loan: loan,
      };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg && msg.type === "cum-return-focus") {
    // Only the page's own loan: a late "done" must not end the next page's turn.
    const from = sender && sender.tab ? sender.tab.id : null;
    if (!CW.loanReturnFits(focusLoan, from)) {
      sendResponse({ ok: true, why: "its turn had already ended; another run has the screen now" });
      return true;
    }
    returnFocus(msg.loan || null, "the page finished")
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg && msg.type === "cum-wait") {
    const ms = Math.max(0, Math.min(25000, Math.floor(msg.ms) || 0));
    setTimeout(() => {
      try {
        sendResponse({ ok: true });
      } catch (e) {
        /* the page went away mid-wait */
      }
    }, ms);
    return true;
  }
  // Carry a stopped run on. With no patch it picks up exactly where it stopped
  // — including waiting for a reply to a message that already went out, rather
  // than posting it twice. With a patch, the operator has said where to resume
  // from, what text to carry in, and which conversation each chat is in.
  if (msg && msg.type === "cum-wf-resume" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "run not found" };
      const patch = msg.patch || {
        stepIndex: run.stepIndex,
        phase: run.phase === "awaiting-reply" ? "awaiting-reply" : "idle",
      };
      let revised = W.reviseRun(run, patch, Date.now());
      // A chat told to start afresh: the tab it had is not its tab any more.
      // Its old conversation is no run's from here, and freshSendWent would
      // otherwise take it for the new chat's first message having gone.
      if (patch.chats && typeof patch.chats === "object") {
        const cleared = Object.keys(patch.chats).filter((id) => !(revised.chats && revised.chats[id] && revised.chats[id].url));
        if (cleared.length) await forgetOpenedTabs(msg.runId, cleared);
      }
      let note = null;
      // Anything a wave had already collected from the step being restarted on
      // is thrown away. Told to do this step again, "again" has to mean the
      // whole of it — otherwise two of the three chats would quietly keep the
      // replies you just decided were worth redoing. Members before the resume
      // point are past and their keys were cleared when their wave landed.
      // …unless you've said the messages already went out, which is the one
      // case where those records are the thing keeping the run from posting the
      // same prompts into three conversations a second time.
      if (patch.phase !== "awaiting-reply")
        await clearMembers(
          msg.runId,
          Array.from({ length: (run.totalSteps || 0) + 1 }, (_, i) => i).filter(
            (i) => i >= revised.stepIndex
          )
        );
      // Re-read the hand-off from the previous chat before starting, so the
      // resumed step carries what's actually in that conversation now — not
      // whatever this run last managed to capture.
      if (patch.refetchCarry) {
        const wf = W.getWorkflow((await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [], run.workflowId);
        if (!wf) return { ok: false, error: "its workflow was deleted" };
        // Held as being driven while the hand-off is re-read. The run is saved
        // running and idle below, which is exactly what the watchdog's pickup
        // starts, and it did: the next step went out carrying the OLD hand-off
        // seconds into the re-read, before the re-read had finished (the
        // owner, 2026-12-07, case 8: twice). driveRun skips a run in here.
        const holding = !drivingRuns.has(msg.runId);
        if (holding) drivingRuns.add(msg.runId);
        let got;
        try {
          await saveRun(revised); // so the harvest can heartbeat against it
          got = await refetchCarry(revised, wf);
        } finally {
          if (holding) drivingRuns.delete(msg.runId);
        }
        // The re-read may have opened its chat in a new window and made that
        // the run's; saving `revised` as it was would put the old one back.
        const now = await readRun(msg.runId);
        if (now && now.windowId !== revised.windowId) revised = W.withWindow(revised, now.windowId);
        if (!got.ok) {
          // A harvest the operator canceled mid-way is a decision, not a
          // failure: the cancel has already written the run's own status, and
          // stamping "error: canceled" over it is how a stopped run reads as
          // a broken one.
          if (!/^canceled$/i.test(got.error || ""))
            await saveRun(W.markError(revised, got.error, Date.now()));
          return { ok: false, error: got.error };
        }
        if (!got.skipped) {
          revised = Object.assign({}, revised, { lastReply: got.text });
          note = "carried " + got.chars + " chars re-read from " + got.from;
        }
      }
      await saveRun(note ? Object.assign({}, revised, { note }) : revised);
      driveRun(msg.runId, { force: true }); // long-running: don't await
      return { ok: true, note };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // Bring a run's chats up: focus its window if it still has one, and reopen
  // the conversations if it doesn't. This is the one place a run's window is
  // deliberately given focus — you asked for it.
  if (msg && msg.type === "cum-wf-show-chats" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "run not found" };
      const wf = W.getWorkflow((await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [], run.workflowId);
      const src = W.runSource(run, wf);
      const recorded = run.chats || {};
      // Take the conversations in the run's own order first, then anything else
      // it recorded. That second part matters: a run made before runs carried
      // their own chats falls back to the workflow's, and if the workflow has
      // since been edited those ids no longer match — the conversation is still
      // in the run, and would otherwise be silently skipped.
      const named = (src.chats || []).map((c) => ({
        name: c.name,
        url: (recorded[c.id] || {}).url || null,
      }));
      const seenIds = new Set((src.chats || []).map((c) => c.id));
      const orphaned = Object.keys(recorded)
        .filter((id) => !seenIds.has(id))
        .map((id) => ({ name: "a chat this run recorded", url: (recorded[id] || {}).url || null }));

      const urls = [];
      for (const c of named.concat(orphaned)) {
        if (c.url && urls.indexOf(c.url) === -1) urls.push(c.url);
      }
      // Chats the run never got as far as opening — worth saying, since the
      // alternative is opening one of two and looking like it worked.
      const missing = named.filter((c) => !c.url).map((c) => c.name);
      if (!urls.length)
        return { ok: false, error: "this run hasn't opened any conversations yet" };

      const id = typeof run.windowId === "number" ? run.windowId : null;
      if (id != null && (await windowExists(id))) {
        // Still there — add back any chat whose tab was closed, then raise it.
        const tabs = await tabsInWindow(id);
        for (const u of urls) {
          if (tabs.some((t) => t && t.url && J.sameConversationUrl(t.url, u))) continue;
          try {
            await chrome.tabs.create({ url: u, windowId: id, active: false });
          } catch (e) {
            /* ignore */
          }
        }
        try {
          await chrome.windows.update(id, { focused: true });
        } catch (e) {
          /* ignore */
        }
        await ensureWindowSize(id);
        // Reopened and already-open alike: the run's chats sit in its group.
        await groupRunChats(run, id);
        return { ok: true, focused: true, opened: urls.length, missing };
      }

      // Its window gone, but one of its chats open in another (opened from
      // PDF+'s Home, say): the rest join that window, and the run adopts it,
      // rather than a fresh window with both (W.showChatsPlan).
      let allTabs = [];
      try { allTabs = await chrome.tabs.query({}); } catch (e) { allTabs = []; }
      const plan = W.showChatsPlan(urls, allTabs, (a, b) => J.sameConversationUrl(a, b));
      // A case's run takes up only a window that is the case's own; your
      // everyday window, holding one of its chats, is not (and the run's
      // chats then open in a window of their own, below).
      if (plan.windowId != null) {
        const fits = await caseWindowTest(W.runCaseKey(run), run.caseWindowUrl);
        if (fits && !(await fits(plan.windowId))) {
          diag("window.refused", { run: run.id, windowId: plan.windowId, why: "Open chats: a chat is open there, but the window is not the case's own" });
          // The case's own window instead, where one is open: the chats it
          // lacks open there.
          const home =
            (run.caseWindowUrl ? await caseEcourtWindow(run.caseWindowUrl, fits) : null) ?? (await caseHomeWindow(fits));
          plan.windowId = home;
          if (home != null) {
            const there = (await tabsInWindow(home)).map((t) => (t && (t.url || t.pendingUrl)) || "");
            plan.open = urls.filter((u) => !there.some((x) => J.sameConversationUrl(x, u)));
          }
        }
      }
      if (plan.windowId != null) {
        for (const u of plan.open) {
          try {
            await chrome.tabs.create({ url: u, windowId: plan.windowId, active: false });
          } catch (e) {
            /* ignore */
          }
        }
        try {
          await chrome.windows.update(plan.windowId, { focused: true });
        } catch (e) {
          /* ignore */
        }
        await saveRun(W.withWindow(await readRun(msg.runId), plan.windowId));
        await groupRunChats(run, plan.windowId);
        return { ok: true, focused: true, opened: urls.length, missing };
      }

      // Gone entirely — open all of its conversations in a fresh window, and
      // let the run adopt it so later steps go there too.
      try {
        const win = await chrome.windows.create({ url: urls, focused: true });
        if (win && win.id != null) {
          await saveRun(W.withWindow(await readRun(msg.runId), win.id));
          await sleep(300);
          await ensureWindowSize(win.id);
          await groupRunChats(run, win.id);
        }
        return { ok: true, opened: urls.length, missing };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // Close a finished run's window — its chats have been read and the window is
  // just taking up space now.
  if (msg && msg.type === "cum-wf-close-window" && msg.runId) {
    (async () => {
      const run = await readRun(msg.runId);
      if (!run) return { ok: false, error: "run not found" };
      if (typeof run.windowId !== "number") return { ok: false, error: "no window to close" };
      // Only a window the run OPENED. Borrowing one and then closing it would
      // take everything else in it with it — the tabs you were working in are
      // not this run's to tidy away.
      if (!run.newWindow)
        return { ok: false, error: "this run used your own window, so there is nothing of its own to close" };
      // A run from PDF+ that went into its case's eCourt window (runTab) is a
      // guest there: only its own chats' tabs go, and eCourt stays.
      if (await inCaseWindow(run)) {
        const mine = Object.keys(run.chats || {}).map((id) => run.chats[id] && run.chats[id].url).filter(Boolean);
        for (const t of await tabsInWindow(run.windowId)) {
          if (t && t.id != null && t.url && mine.some((u) => J.sameConversationUrl(t.url, u))) {
            try {
              await chrome.tabs.remove(t.id);
            } catch (e) {
              /* already gone */
            }
          }
        }
        await saveRun(W.withWindow(await readRun(msg.runId), null));
        return { ok: true };
      }
      try {
        await chrome.windows.remove(run.windowId);
      } catch (e) {
        /* already gone */
      }
      await saveRun(W.withWindow(await readRun(msg.runId), null));
      return { ok: true };
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  // What's already in your Downloads folder, by name.
  //
  // Asked for by the auto-downloader's catch-up mode, which saves files from
  // further up a conversation than the live rule allows and so needs a real
  // answer to "do I already have this?". Only the content script can see the
  // cards; only the worker can see the history — chrome.downloads is not
  // exposed to content scripts at all.
  //
  // Names only, and only the recent ones. A path would tell the page where your
  // files live, which is nothing to do with clicking a download button.
  // The newest download, by start time. Not for the ledger — for telling a save
  // that HAPPENED from a click that merely went out. The saver used to announce
  // a file the instant it pressed something, which is a claim it was in no
  // position to make: the control it pressed may have opened a menu it then
  // failed to find a Download in, and the toast said "Saved" all the same.
  if (msg && msg.type === "cum-dl-newest") {
    try {
      // The recent few rather than only the newest. One file's check used to
      // read "is the newest download newer than my press", which cannot tell
      // two files saved seconds apart from each other — each check could see
      // the other's file and claim it. A short list lets the asker match on the
      // NAME it pressed for (src/autodl.js, arrivalOf).
      chrome.downloads.search({ limit: 10, orderBy: ["-startTime"] }, (items) => {
        void chrome.runtime.lastError;
        const list = [];
        for (const it of items || []) {
          const full = (it && it.filename) || "";
          if (!full) continue;
          const at = it.startTime ? Date.parse(it.startTime) : 0;
          const cut = Math.max(full.lastIndexOf("/"), full.lastIndexOf("\\"));
          list.push({ name: full.slice(cut + 1), at: isFinite(at) ? at : 0 });
        }
        const top = list[0] || { name: "", at: 0 };
        sendResponse({ ok: true, at: top.at, name: top.name, items: list });
      });
    } catch (e) {
      // Unknown is not "nothing arrived": the saver treats an unanswered
      // question as unverifiable and says so, rather than as a failure.
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    }
    return true;
  }
  if (msg && msg.type === "cum-dl-history") {
    try {
      chrome.downloads.search(
        { limit: 400, orderBy: ["-startTime"] },
        (items) => {
          void chrome.runtime.lastError;
          const names = [];
          for (const it of items || []) {
            const full = (it && (it.filename || "")) || "";
            if (!full) continue;
            const cut = Math.max(full.lastIndexOf("/"), full.lastIndexOf("\\"));
            names.push(full.slice(cut + 1));
          }
          sendResponse({ ok: true, names: names });
        }
      );
    } catch (e) {
      // No permission, or a browser without the API: say so rather than send an
      // empty list, which would read as "you have none of these".
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    }
    return true;
  }
  // Usage-pace warnings. Every open tab reports its reading; the DECISION is
  // made here, once, because the fired-state has to be shared — three claude.ai
  // tabs crossing 75% together is one notification, not three. The reply tells
  // the asking tab what (if anything) fired, so it can flash its pill.
  //
  // One at a time, through warnQueue. Read-modify-write against storage is what
  // makes this decision, and two tabs reporting at the same moment would both
  // read the state before either wrote it — which is the exact duplicate this
  // handler exists to prevent, arriving by the back door.
  if (msg && msg.type === "cum-usage-warn") {
    warnQueue = warnQueue.then(() => usageWarnFor(msg.reading)).catch(() => []);
    warnQueue.then((fire) => sendResponse({ fire: fire || [] }));
    return true;
  }
  // The pill, popup and options page all read cum_status from storage; this is
  // how they ask for a fresh one (on load, or on demand).
  if (msg && msg.type === "cum-status") {
    (async () => {
      const cached = await readStatus();
      if (msg.force || S.isDuePoll(cached, Date.now(), STATUS_POLL_MIN * 60 * 1000)) {
        return await refreshStatus();
      }
      return cached;
    })()
      .then((snap) => sendResponse({ status: snap }))
      .catch((e) => sendResponse({ status: S.unknown(String(e), Date.now()) }));
    return true;
  }
});

// ==== Wiring =============================================================
function ensureKeepalive() {
  try {
    chrome.alarms.create(KEEPALIVE, { periodInMinutes: 0.5 });
  } catch (e) {}
}

chrome.runtime.onInstalled.addListener(() => {
  // First, before anything that could send a step: which tabs this reload
  // left without a live content script.
  orphansNoting = noteOrphanTabs();
  ensureKeepalive();
  acBurst();
  seedWorkflows();
  migrateRuns().then(migrateSettings).then(reschedule);
  refreshStatus();
  sweepGhosts();
});
chrome.runtime.onStartup.addListener(() => {
  // First: tab and window ids from the last browser session are dead.
  forgetBrowserSession();
  ensureKeepalive();
  acBurst();
  seedWorkflows();
  migrateSettings();
  reschedule();
  runJobs("time"); // catch anything whose time passed while the browser was off
  startRuns("time");
  // ...and a run whose window reopened while the browser was closed, which is
  // the ordinary case for one that ran out overnight.
  resumeUsageRuns();
  resumeClockRuns(); // ...and a pause that expired while the browser was closed
  sweepGhosts(); // a browser left closed for a week must not preserve them
  // ...and anything an outage parked before the browser closed. The stored
  // reading is hours old by now, so this always fetches.
  refreshStatusIfStale().then(() => {
    runJobs("hold");
    startRuns("hold");
  });
});

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === KEEPALIVE) {
    acBurst();
    // The keepalive is also the workflow watchdog: a run left between steps by a
    // worker that died mid-await gets picked up here, within 30 seconds.
    startRuns("pickup");
    // And the backstop for a usage pause, for the case where no meter reading
    // arrives to prompt one — a tab left on a page that isn't asking.
    resumeUsageRuns();
    // ...and for a timed pause whose alarm was lost to a browser restart.
    resumeClockRuns();
  } else if (a.name === TIME_ALARM) {
    runJobs("time");
    startRuns("time");
    resumeClockRuns();
  } else if (a.name === RESET_ALARM) {
    runJobs("reset");
    startRuns("reset");
    resumeUsageRuns();
  } else if (a.name === STATUS_ALARM) {
    // Always retry held jobs after a refresh — the gate itself decides whether
    // things have recovered, so this needs no separate recovery check.
    // Piggy-backed on the status poll rather than given an alarm of its own:
    // creating an alarm resets its countdown, and this worker restarts every
    // thirty seconds, so an alarm slower than that would never fire at all.
    sweepGhosts();
    refreshStatus().then(() => {
      runJobs("hold");
      startRuns("hold");
    });
  }
});

// ---- the master key ------------------------------------------------------
//
// Every case ever loaded, distilled to what a chat TITLE needs, so Recents reads
// back in the real case names without every case's spreadsheet having to be
// sitting in the library. Kept up to date from the library's own storage
// writes: the popup, the run editor and the Folder button all load keys, and
// hanging this off the write they share means there is one copy of it and a
// fourth loader would be covered the day it is written.
//
// Never removes a case. A key leaving the library is the point at which the
// master key starts earning its keep — that is a case whose spreadsheet is
// gone and whose chats would otherwise go back to reading as fakes. Emptying
// it is the popup's own control, and the only way it happens.
let masterBusy = false;
let masterForceOwed = false; // a forced refresh asked for while one was running
async function refreshMasterKey(opts) {
  const M = self.CUMMasterKey;
  if (!M) return;
  if (masterBusy) {
    if (opts && opts.force) masterForceOwed = true;
    return;
  }
  masterBusy = true;
  try {
    const res = await get([PSEUDO_KEYS_KEY, MASTER_KEY]);
    const got = M.rebuild(res[MASTER_KEY], res[PSEUDO_KEYS_KEY] || {}, opts);
    // Written only when it CHANGED: this runs off a storage write, and writing
    // back unconditionally would be a storage event answering a storage event.
    if (!got.added && !got.refreshed) return;
    await set({ [MASTER_KEY]: got.master });
  } catch (e) {
    /* the next key load tries again; nothing here is load-bearing for a send */
  } finally {
    masterBusy = false;
    if (masterForceOwed) {
      masterForceOwed = false;
      refreshMasterKey({ force: true });
    }
  }
}

// ---- a library read under an older reader --------------------------------
//
// A parsed key outlives the code that parsed it. The library stores `pairs`
// and `warn`, not the workbook, so a fix to src/pseudo.js heals nothing
// already loaded — and the cases already loaded are the ones being worked on.
// The pinned-tab fix (P.PARSE_VERSION 2) is exactly that shape: every key
// carrying a "Pinned (never in text)" tab had live mappings retired, and a
// chat titled from one read back in fakes with nothing on the page to say why.
//
// The loaders keep each key's own workbook beside the library (keyfile.js), so
// those keys can simply be read again. Under the SAME library id, which is
// what makes every chat and run attached to one follow onto the new rows.
//
// A key whose workbook was never kept (too big, or loaded before the store
// existed) cannot be healed here. It is left exactly as it is and COUNTED, so
// the key panel can say which cases want their spreadsheet loaded again rather
// than leaving the operator to notice a case that quietly still reads in
// fakes. Silence is what this whole bug was made of.
async function reparseKeys() {
  const P = self.CUMPseudo;
  const X = self.CUMXlsx;
  const KF = self.CUMKeyFile;
  if (!P || !P.keyNeedsReparse || !X || !X.parseXlsx || !KF) return;
  try {
    const res = await get([PSEUDO_KEYS_KEY, KF.FILES_KEY]);
    const keys = res[PSEUDO_KEYS_KEY] || {};
    const files = res[KF.FILES_KEY] || {};
    // Tried ONCE per reader, not once per worker start. The auto-continue
    // keepalive restarts this worker every 30 seconds, so a key that cannot be
    // healed — no workbook kept, or one that no longer reads as a key — would
    // otherwise be re-read and re-written twice a minute forever. The stamp
    // rides on the entry, so loading the spreadsheet again (which replaces the
    // entry outright) is what asks for another try.
    const behind = Object.keys(keys).filter(
      (id) => keys[id] && P.keyNeedsReparse(keys[id]) && keys[id].parseTried !== P.PARSE_VERSION
    );
    if (!behind.length) return;
    let healed = 0;
    for (const id of behind) {
      const rec = KF.fileFor(files, id);
      let next = null;
      if (rec) {
        try {
          const wb = await X.parseXlsx(KF.base64ToBytes(rec.b64));
          next = P.parseKey((wb && wb.sheets) || [], rec.name || keys[id].name);
        } catch (e) {
          next = null; // not a key any more, or not readable — said below
        }
      }
      // A workbook that was never kept, or that no longer reads as a key, is
      // not a reason to throw the entry away: the operator still has a
      // translating key, made by an older reader, and it keeps translating.
      // Nothing is shown about it — the owner's instruction (September 2026):
      // no warning anywhere about which reader made a key.
      if (!next || !next.rows) {
        keys[id] = Object.assign({}, keys[id], { parseTried: P.PARSE_VERSION });
        continue;
      }
      // keepKeyFacts carries the case FOLDER across; savedAt is this side's and
      // stays put — the picker and the master key order by it, and a re-read is
      // not the operator loading anything.
      keys[id] = Object.assign(P.keepKeyFacts(keys[id], next), {
        savedAt: (keys[id] && keys[id].savedAt) || 0,
      });
      healed++;
    }
    await set({ [PSEUDO_KEYS_KEY]: keys });
    // The distilled cases were built from the old reader's pairs and carry
    // whatever it got wrong. They are re-read under the same savedAt, so only a
    // forced refresh reaches them.
    if (healed) await refreshMasterKey({ force: true });
  } catch (e) {
    /* the next start tries again; nothing here is load-bearing for a send */
  }
}

// ---- attachments that were never a conversation --------------------------
//
// A key is attached per CONVERSATION, and the identity used to be whatever
// conversationKeyFromUrl made of the address — which for a page that is not a
// conversation is its path. So a key attached from "/new", "/cowork" or
// "/recents" was filed under that page, and every page of that shape from then
// on came up wearing it: the last matter's names over the next one's blank
// composer.
//
// Nothing can write one of those any more (P.conversationFromUrl decides it
// now, at both attach controls). This is for the ones already stored, since a
// rule that only stops new mistakes leaves the operator with the old one and
// no idea what to detach.
async function sweepChatKeys() {
  const P = self.CUMPseudo;
  if (!P || !P.isConversationKey) return;
  try {
    const res = await get(PSEUDO_CHATS_KEY);
    const chats = res[PSEUDO_CHATS_KEY];
    if (!chats || typeof chats !== "object") return;
    let dropped = 0;
    const kept = {};
    for (const conv of Object.keys(chats)) {
      if (P.isConversationKey(conv)) kept[conv] = chats[conv];
      else dropped++;
    }
    if (dropped) await set({ [PSEUDO_CHATS_KEY]: kept });
  } catch (e) {
    /* the next start tries again; nothing here is load-bearing for a send */
  }
}

// ---- PDF+'s Home: the runs ------------------------------------------------
//
// The owner (November 2026): "I'd like to have the dashboard display include
// the current status of any claude run going." PDF+ reads files, not this
// extension, so the runs (src/pdfplusstatus.js: each run's matter, workflow,
// progress, hold or failure, and last chat — nothing it sent or received) go
// to the E-Court Suite's native host, which writes them into Downloads as
// "Claude Run Status.json". Written when a run changes, and every
// PDFS.REFRESH_MS while one is going (on its heartbeat), so Home can tell a run
// gone quiet from one working. No host (not installed, or this extension not
// let in by its install.ps1): nothing is written, the reason is kept under
// PDFPLUS_STATUS_KEY, and it is not tried again for PDFPLUS_BACKOFF_MS.
const PDFS = self.CUMPdfPlusStatus;
const PDFPLUS_HOST = "com.lacourt.ecourt_host";
const PDFPLUS_STATUS_KEY = "cum_pdfplus_status"; // { at, ok, error, sig, path }
const PDFPLUS_BACKOFF_MS = 10 * 60 * 1000;
let pdfplusTimer = 0;
let pdfplusBackoffUntil = 0;
let pdfplusBusy = false;
function pdfplusStatusSoon(ms) {
  clearTimeout(pdfplusTimer);
  pdfplusTimer = setTimeout(writePdfPlusStatus, ms == null ? 3000 : ms);
}
async function writePdfPlusStatus(force) {
  if (!PDFS || pdfplusBusy || (!force && Date.now() < pdfplusBackoffUntil)) return;
  pdfplusBusy = true;
  try {
    const now = Date.now();
    const data = PDFS.summarize(await readRuns(), (await get(WORKFLOWS_KEY))[WORKFLOWS_KEY] || [], now);
    const last = (await get(PDFPLUS_STATUS_KEY))[PDFPLUS_STATUS_KEY] || null;
    if (!force && !PDFS.shouldWrite(data, last && last.ok ? last : null, now)) return;
    // Nothing to say and nothing ever said: no file at all.
    if (!data.runs.length && !data.workflows.length && !(last && last.ok)) return;
    const resp = await new Promise((res) => {
      try {
        chrome.runtime.sendNativeMessage(PDFPLUS_HOST, { action: "writeClaudeRuns", data }, (r) => {
          const err = chrome.runtime.lastError;
          res(err ? { ok: false, error: err.message } : r || { ok: false, error: "the native host did not answer" });
        });
      } catch (e) {
        res({ ok: false, error: String((e && e.message) || e) });
      }
    });
    if (!resp.ok) pdfplusBackoffUntil = Date.now() + PDFPLUS_BACKOFF_MS;
    await set({ [PDFPLUS_STATUS_KEY]: { at: Date.now(), ok: !!resp.ok, error: resp.ok ? "" : String(resp.error || ""), sig: resp.ok ? PDFS.signature(data) : "", path: resp.path || "" } });
  } catch (e) {
    /* the next change tries again */
  } finally {
    pdfplusBusy = false;
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  // The diagnostics log: every run's changes, whoever wrote them.
  if (DIAG) {
    if (changes[PSEUDO_KEYS_KEY] || changes[MASTER_KEY]) diagKeySecrets = null;
    for (const k of Object.keys(changes)) {
      let list = null;
      if (k.indexOf(W.RUN_PREFIX) === 0) list = DIAG.runChanges(changes[k].oldValue, changes[k].newValue);
      else if (k.indexOf("cum_wf_wave_") === 0) list = DIAG.memberChanges(k, changes[k].oldValue, changes[k].newValue);
      if (list) for (const c of list) diag(c.kind, c.fields);
    }
  }
  // PDF+'s Home: a run changed, or one going beat (the refresh is decided there).
  // The workflows too: PDF+'s Claude button lists them.
  if (Object.keys(changes).some((k) => k === W.RUN_IDS_KEY || k === WORKFLOWS_KEY || k.indexOf(W.RUN_PREFIX) === 0 || k.indexOf(W.BEAT_PREFIX) === 0)) pdfplusStatusSoon();
  if (changes[PSEUDO_KEYS_KEY]) {
    // A name removed from a key by hand (or put back) changes no savedAt, so
    // only a forced refresh carries it into the distilled cases.
    const P = self.CUMPseudo;
    const c = changes[PSEUDO_KEYS_KEY];
    const force = !!(P && P.unfakedChanged && P.unfakedChanged(c.oldValue, c.newValue));
    refreshMasterKey(force ? { force: true } : undefined);
  }
  if (changes[CFG_KEY] || changes[DL_CFG_KEY]) {
    ensureKeepalive();
    acBurst();
  }
  // Heartbeat keys change constantly and change nothing about scheduling, so
  // they're deliberately not a trigger.
  const runChanged = Object.keys(changes).some(
    (k) => k === W.RUN_IDS_KEY || (k.indexOf(W.RUN_PREFIX) === 0 && k.indexOf(W.BEAT_PREFIX) !== 0)
  );
  if (changes[JOBS_KEY] || changes[STATE_KEY] || runChanged) reschedule();
  // A step that failed in its page with no worker waiting on it. The worker
  // driving a step says so itself when the answer reaches it; this is for the
  // answer that had nobody to reach.
  for (const k of Object.keys(changes)) {
    if (k.indexOf(W.RUN_PREFIX) !== 0) continue;
    const c = changes[k];
    if (!W.pageFailedNow(c.oldValue, c.newValue)) continue;
    if (drivingRuns.has(c.newValue.id)) continue;
    notify(
      "Workflow stopped",
      W.runLabel(c.newValue).title + " failed at step " + (c.newValue.stepIndex + 1) + ": " +
        (c.newValue.error || "unknown")
    );
  }
  // The meter is the authority on whether usage is back, so every reading is a
  // chance to lift a usage pause — sooner and more reliably than the alarm,
  // which can only ever fire at the time the meter last predicted.
  if (changes[STATE_KEY]) resumeUsageRuns();
  // Turning the gate off should release anything it is holding right now.
  if (changes[STATUS_CFG_KEY]) {
    statusCfg().then((cfg) => {
      if (!cfg.holdSends) {
        runJobs("hold");
        startRuns("hold");
      }
    });
  }
});

// A worker's start, in the log: every take-back of a step follows one, and
// without it an export cannot tell a worker that died from one that hung.
diag("worker.start", {});
ensureKeepalive();
seedWorkflows();
// A key can be loaded while this worker is asleep — the listener above only
// hears the writes it is awake for — so the library is folded in on every
// start as well. It writes nothing when nothing changed.
refreshMasterKey();
// Before anything reads a key: a library left on an older parser is a library
// with mappings retired that should not be. Its own write wakes every tab's
// translation, so a chat sitting open comes right without a reload.
reparseKeys();
sweepChatKeys();
migrateRuns().then(migrateSettings).then(reschedule);
reschedule();
ensureStatusAlarm(null);
refreshStatusIfStale();
// What PDF+'s Home shows of the runs, brought up to date on every start.
pdfplusStatusSoon(5000);
// Options' "Try again" (its PDF+'s Home line): write now, past the back-off.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.type !== "cum-pdfplus-write-now") return;
  pdfplusBackoffUntil = 0;
  writePdfPlusStatus(true).then(() => reply({ ok: true }), () => reply({ ok: false }));
  return true;
});
