const test = require("node:test");
const assert = require("node:assert");
const DL = require("../src/diaglog.js");

const KEYS = {
  k1: {
    name: "pseudonym_key.xlsx",
    pairs: [
      { fake: "Whopper Corp", real: "Burger King, Inc." },
      { fake: "Jones", real: "Smith" },
      { fake: "99XXXX00000", real: "23STCV00001" },
    ],
    warn: [{ real: "Burger King, Inc.", fake: "Whopper Corp" }, { real: "Jane Smith", fake: "Mary Jones" }],
    added: [{ real: "Burger", fake: "Whopper" }],
  },
};
const RUN = {
  id: "abcdef12-3456-7890-abcd-ef1234567890",
  name: "12.10.26 Burger King v. Smith (Run 2)",
  status: "failed",
  phase: "idle",
  stepIndex: 2,
  totalSteps: 9,
  rerunCount: 1,
  error: "project \"Burger King v. Smith 23STCV00001\" not chosen",
  pdfplusOrigin: { folderName: "23STCV00001 Burger King v Smith", caseName: "Burger King v. Smith", caseNumber: "23STCV00001", hearingDate: "2026-12-10" },
  plan: { chats: [{ id: "A" }, { id: "B" }] },
  chats: { A: { url: "https://claude.ai/chat/11111111-2222-3333-4444-555555555555?x=1#cum-pdfplus-run" } },
};
const SECRETS = DL.secretsFrom(KEYS, [RUN]);

test("scrub: every case number shape and every real value, case and spacing aside", () => {
  const s = DL.scrub("Opposition of BURGER  KING, INC. in 23stcv00001 and BC123456; Smith's reply", SECRETS);
  assert.doesNotMatch(s, /burger|king|smith|23stcv|BC123456/i);
  assert.match(s, /\[case no\.\]/);
  assert.match(s, /\[redacted\]/);
});

test("makeEntry: matter fields are dropped and addresses reduced to their path", () => {
  const e = DL.makeEntry("step.dispatch", {
    run: RUN.id,
    name: "Burger King v. Smith",
    text: "Draft the ruling for Smith",
    folderName: "x",
    files: ["Smith opposition.txt"],
    ecourtUrl: "https://civil.lacourt.org/ecourt/case/123",
    tabUrl: "https://claude.ai/chat/11111111-2222-3333-4444-555555555555?q=Smith#frag",
    at: "https://civil.lacourt.org/ecourt/case/123",
    error: "could not attach Smith exhibits.txt",
    notes: ["model ok", "project \"Burger King\" chosen"],
    stepIndex: 3,
    ok: false,
  }, SECRETS, 5);
  assert.equal(e.t, 5);
  assert.equal(e.kind, "step.dispatch");
  assert.equal(e.run, "abcdef12");
  for (const k of ["name", "text", "folderName", "files", "ecourtUrl"]) assert.ok(!(k in e), k + " kept");
  assert.equal(e.tabUrl, "/chat/11111111-2222-3333-4444-555555555555");
  assert.equal(e.at, "(eCourt page)");
  assert.doesNotMatch(JSON.stringify(e), /smith|burger/i);
  assert.equal(e.stepIndex, 3);
  assert.equal(e.ok, false);
});

test("runChanges: a new run, a step, a status, a chat's conversation replaced, an error", () => {
  const n0 = DL.runChanges(null, RUN);
  assert.equal(n0[0].kind, "run.new");
  const prev = Object.assign({}, RUN, { status: "running", stepIndex: 1, error: null, chats: { A: { url: "https://claude.ai/chat/99999999-2222-3333-4444-555555555555" } } });
  const kinds = DL.runChanges(prev, RUN).map((c) => c.kind);
  assert.deepEqual(kinds, ["run.status", "run.step", "run.chat", "run.error"]);
  const chat = DL.runChanges(prev, RUN).find((c) => c.kind === "run.chat").fields;
  assert.equal(chat.replaced, true);
  assert.equal(chat.url, "/chat/11111111-2222-3333-4444-555555555555");
  assert.equal(DL.runChanges(RUN, null)[0].kind, "run.removed");
});

test("memberChanges: a wave member sent and landed", () => {
  const c = DL.memberChanges("cum_wf_wave_abc_3", { sent: false }, { sent: true, url: "https://claude.ai/chat/11111111-2222-3333-4444-555555555555" });
  assert.equal(c[0].kind, "wave.member");
  assert.equal(c[0].fields.stepIndex, 3);
  assert.equal(c[0].fields.run, "abc");
});

test("toExport: nothing from the key or the case survives, even what the write-time scrub missed", () => {
  const salt = "0123456789abcdef";
  // Written before the key was loaded: the write-time scrub knew nothing.
  const raw = [
    DL.makeEntry("run.error", { run: RUN.id, error: RUN.error, caseTag: DL.caseTag(RUN.pdfplusOrigin.folderName, salt) }, [], 1),
    DL.makeEntry("step.sent", { run: RUN.id, notes: ["attached Jane Smith declaration"], caseTag: DL.caseTag(RUN.pdfplusOrigin.folderName, salt) }, [], 2),
    DL.makeEntry("step.sent", { run: "other", caseTag: DL.caseTag("Other folder", salt) }, [], 3),
  ];
  const out = DL.toExport(raw, { secrets: SECRETS, runs: [RUN], salt: salt, extensionVersion: "1.0", now: 0 });
  const json = JSON.stringify(out);
  for (const bad of ["Burger", "King", "Smith", "23STCV00001", "pseudonym_key", salt, RUN.id])
    assert.ok(json.toLowerCase().indexOf(bad.toLowerCase()) === -1, bad + " leaked");
  assert.equal(out.entries[0].caseTag, "case 1");
  assert.equal(out.entries[2].caseTag, "case 2");
  assert.equal(out.runs[0].caseTag, "case 1");
  assert.equal(out.runs[0].run, "abcdef12");
  assert.equal(out.runs[0].runNumber, 2);
  assert.equal(out.runs[0].chats.A.url, "/chat/11111111-2222-3333-4444-555555555555");
  assert.equal(out.entries[0].kind, "run.error");
  assert.equal(out.entries[0].t, 1);
});

test("secretsFrom: the master key's cases, and nothing under three characters", () => {
  const s = DL.secretsFrom({}, [], { cases: [{ caseNo: "24STCV09999", real: "Acme v. Globex", pairs: [{ real: "Globex LLC" }, { real: "Al" }] }] });
  assert.ok(s.indexOf("Acme v. Globex") !== -1);
  assert.ok(s.indexOf("Globex LLC") !== -1);
  assert.ok(s.indexOf("24STCV09999") !== -1);
  assert.ok(s.indexOf("Al") === -1);
});

test("urlShape: claude.ai paths kept, everything else reduced", () => {
  assert.equal(DL.urlShape("https://claude.ai/new?x#y"), "/new");
  assert.equal(DL.urlShape("chrome-extension://abc/src/options.html#workflows"), "(extension page)");
  assert.equal(DL.urlShape("https://example.com/a"), "(example.com)");
  assert.equal(DL.urlShape(""), "");
});

test("scrub: a key's word is taken out where it is written as a name, not from the log's own prose", () => {
  // Words a master key's values had made secrets in the owner's Dec 9 export.
  const secrets = DL.secretsFrom({ k: { pairs: [{ real: "Running Springs Tool Co." }, { real: "Claude Opened" }] } }, []);
  const s = DL.scrub("status running; opened fresh; the turn's tool prompts on claude.ai", secrets);
  assert.equal(s, "status running; opened fresh; the turn's tool prompts on claude.ai");
  const t = DL.scrub("attached the Running declaration and TOOL exhibit", secrets);
  assert.doesNotMatch(t, /Running|TOOL/);
  // A phrase is still matched whatever its case.
  assert.doesNotMatch(DL.scrub("for running springs tool co.", secrets), /springs/i);
});

test("the log is kept in parts: only the newest is written, the oldest go", () => {
  const D = require("../src/diaglog.js");
  const mk = (a, b) => Array.from({ length: b - a }, (_, i) => ({ t: a + i, kind: "k" }));
  const store = { [D.KEY]: mk(0, 250) }; // the old single array
  const add = (entries, max) => {
    const index = store[D.PARTS_KEY] || [];
    const tail = index.length ? store[D.partKey(index[index.length - 1])] : [];
    const plan = D.appendParts(index, tail, entries, store[D.KEY], max);
    Object.assign(store, plan.set);
    for (const k of plan.remove) delete store[k];
    return plan;
  };
  assert.equal(D.readParts(store).length, 250);
  add(mk(250, 251));
  assert.equal(store[D.KEY], undefined);
  assert.deepEqual(D.readParts(store).map((e) => e.t), mk(0, 251).map((e) => e.t));
  // One more line touches one part.
  assert.deepEqual(Object.keys(add(mk(251, 252)).set), [D.partKey(2)]);
  // Past the cap the oldest parts go, and never below the cap.
  for (let i = 252; i < 900; i += 7) add(mk(i, Math.min(900, i + 7)), 400);
  const got = D.readParts(store).map((e) => e.t);
  assert.equal(got[got.length - 1], 899);
  assert.ok(got.length >= 400 && got.length < 500, String(got.length));
  assert.deepEqual(got, mk(900 - got.length, 900).map((e) => e.t));
  assert.equal(Object.keys(store).filter((k) => k.indexOf(D.PART_PREFIX) === 0).length, store[D.PARTS_KEY].length);
});
