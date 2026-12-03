"use strict";

const test = require("node:test");
const assert = require("node:assert");

const P = require("../src/pseudo.js");

// The seven-column layout the current PDF-Linker writes. Column order must not
// matter — DeAnonymize locates columns by header name, and so must we.
const HEADERS = ["Category", "Real Value", "Replacement", "Context", "Status", "Source", "Occurrences"];

function sheet(name, rows) {
  return { name: name, rows: rows };
}

function keyOf(rows, extraSheets) {
  const sheets = [sheet("Key", [HEADERS].concat(rows))].concat(extraSheets || []);
  return P.parseKey(sheets, "pseudonym_key.xlsx");
}

test("isKeyFileName matches the macro's pattern plus dedup copies", () => {
  assert.ok(P.isKeyFileName("pseudonym_key.xlsx"));
  assert.ok(P.isKeyFileName("pseudonym_key (1).xlsx"));
  assert.ok(P.isKeyFileName("Pseudonym_Key.XLSX"));
  assert.ok(P.isKeyFileName("pseudonym key.xlsx"));
  assert.ok(P.isKeyFileName("C:\\Cases\\Rasho\\pseudonym_key.xlsx"));
  assert.ok(!P.isKeyFileName("Order 2024.xlsx"));
  assert.ok(!P.isKeyFileName("pseudonym_key.txt"));
  assert.ok(!P.isKeyFileName(""));
});

test("sheetsLookLikeKey fingerprints the shared headers, any column order", () => {
  assert.ok(P.sheetsLookLikeKey([sheet("S", [["Real Value", "Replacement"]])]));
  assert.ok(P.sheetsLookLikeKey([sheet("S", [["title row"], ["replacement", "REAL VALUE"]])]));
  assert.ok(!P.sheetsLookLikeKey([sheet("S", [["Date", "Qty", "Rate($)"]])]));
  assert.ok(!P.sheetsLookLikeKey([]));
});

test("parseKey reads by header name and builds both directions", () => {
  const key = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "…", "", "spreadsheet", 12],
    ["person-token", "Rasho", "Strangeways", "…", "", "spreadsheet", 30],
  ]);
  assert.strictEqual(key.rows, 2);
  assert.deepStrictEqual(
    key.pairs.map((p) => p.fake + ">" + p.real).sort(),
    ["Ingrid Strangeways>Helen Rasho", "Strangeways>Rasho"]
  );
  assert.deepStrictEqual(key.warn.map((w) => w.real), ["Helen Rasho", "Rasho"]);
});

test("keep decisions in the Replacement cell are instructions, not pseudonyms", () => {
  const key = keyOf([
    ["entity", "Cal", "no", "", "", "", 0],
    ["entity", "Labor", "never", "", "", "", 0],
    ["entity", "Alder Law, P.C.", "[Law]", "", "", "", 0],
    ["entity", "Alder Law", "{Law}", "", "", "", 0],
    ["person", "Rasho", "Strangeways", "", "", "", 3],
  ]);
  assert.strictEqual(key.dropped.keeps, 4);
  assert.strictEqual(key.pairs.length, 1);
  // A kept value is present because the operator said so — never warned about.
  assert.deepStrictEqual(key.warn.map((w) => w.real), ["Rasho"]);
});

test("an alt-spelling row is forward-only: warned about, never reversed", () => {
  const key = keyOf([
    ["person", "Sedgwick-Linford", "Ardley-Marsh", "", "", "", 5],
    ["person", "Sedgwick- Linford", "Ardley-Marsh", "", "alt spelling", "", 2],
  ]);
  assert.strictEqual(key.pairs.length, 1);
  assert.strictEqual(key.pairs[0].real, "Sedgwick-Linford");
  // Both spellings are the party; typing either is a leak.
  assert.deepStrictEqual(key.warn.map((w) => w.real), ["Sedgwick-Linford", "Sedgwick- Linford"]);
});

test("a fake claimed by two canonical reals is retired, not guessed", () => {
  const key = keyOf([
    ["person", "Ann Doe", "Marlow", "", "", "", 1],
    ["person", "Bea Roe", "Marlow", "", "", "", 1],
    ["person", "Cy Poe", "Quill", "", "", "", 1],
  ]);
  assert.strictEqual(key.dropped.ambiguous, 1);
  assert.deepStrictEqual(key.pairs.map((p) => p.fake), ["Quill"]);
  // The reals still warn — ambiguity is a reversal problem, not a leak amnesty.
  assert.strictEqual(key.warn.length, 3);
});

test("a group that is all synthetic promotes one row", () => {
  const key = keyOf([["person", "Sarra", "Keswick", "", "alt spelling", "", 2]]);
  assert.strictEqual(key.pairs.length, 1);
  assert.strictEqual(key.pairs[0].real, "Sarra");
});

test("the pinned sheet's reals ride along", () => {
  const pinned = sheet("Pinned (never in text)", [
    HEADERS,
    ["person", "Gregory Walton", "Lowther Rolleston", "", "no match", "spreadsheet", 0],
  ]);
  const key = keyOf([["person", "Rasho", "Strangeways", "", "", "", 3]], [pinned]);
  assert.deepStrictEqual(key.warn.map((w) => w.real), ["Rasho", "Gregory Walton"]);
});

test("a pinned row is never reversed — its fake is in no export", () => {
  const pinned = sheet("Pinned (never in text)", [
    HEADERS,
    ["person", "Gregory Walton", "Lowther Rolleston", "", "no match", "spreadsheet", 0],
  ]);
  const key = keyOf([["person", "Rasho", "Strangeways", "", "", "", 3]], [pinned]);
  assert.deepStrictEqual(key.pairs.map((p) => p.fake), ["Strangeways"]);
  assert.strictEqual(key.dropped.pinned, 1);
  // ...and it is not what the case is named after either.
  assert.strictEqual(key.hint, "Rasho");
});

test("a pinned row on an applied fake no longer retires it", () => {
  // DeAnonymize.bas's own reason for never reading the pinned tab, and the
  // shape that actually broke: two rows claim one pseudonym, the ambiguity
  // guard retires BOTH, and the applied party then reverses nowhere at all.
  const pinned = sheet("Pinned (never in text)", [
    HEADERS,
    ["person", "Gregory Walton", "Marlow", "", "no match", "spreadsheet", 0],
  ]);
  const key = keyOf([["person", "Helen Rasho", "Marlow", "", "", "", 12]], [pinned]);
  assert.strictEqual(key.dropped.ambiguous, 0);
  assert.deepStrictEqual(key.pairs, [{ fake: "Marlow", real: "Helen Rasho" }]);
  assert.strictEqual(P.translate(P.compile(key), "Marlow v. County").text, "Helen Rasho v. County");
});

test("a pinned row on the same real does not supply the title's fake", () => {
  // Retires nothing — the grouping is by fake — but first-seen let workbook
  // order pick the stand-in, and a title minted from the pinned tab names the
  // case by something no export ever carried.
  const pinned = sheet("Pinned (never in text)", [
    HEADERS,
    ["person", "Helen Rasho", "Lowther Rolleston", "", "no match", "spreadsheet", 0],
  ]);
  const key = P.parseKey(
    [pinned, sheet("Pseudonym Key", [HEADERS, ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 12]])],
    "pseudonym_key.xlsx"
  );
  assert.strictEqual(P.nameCleaner(key)("Helen Rasho v. County"), "Ingrid Strangeways v. County");
  assert.deepStrictEqual(key.pairs, [{ fake: "Ingrid Strangeways", real: "Helen Rasho" }]);
});

test("a real bound on both tabs is cleaned to the APPLIED fake", () => {
  // The pinned tab first in workbook order, which is what first-seen lost to:
  // the title went out wearing a fake the reversal map could not undo.
  const pinned = sheet("Pinned (never in text)", [
    HEADERS,
    ["person", "Rasho", "Rolleston", "", "no match", "spreadsheet", 0],
  ]);
  const sheets = [
    pinned,
    sheet("Pseudonym Key", [
      HEADERS,
      ["person", "Rasho", "Strangeways", "", "", "spreadsheet", 30],
      ["case-number", "23STCV12345", "24STCV99999", "", "", "spreadsheet", 5],
    ]),
  ];
  const key = P.parseKey(sheets, "pseudonym_key.xlsx");
  const folder = "23STCV12345 Rasho v. County";
  const fake = P.nameCleaner(key)(folder);
  assert.strictEqual(fake, "24STCV99999 Strangeways v. County");
  // The whole point: what the cleaner mints, the reader can put back.
  assert.strictEqual(P.translate(P.compile(key), fake).text, folder);
});

test("appliedSheet follows FindKeySheet: one sheet, by name, never the pinned tab", () => {
  const named = sheet("Pseudonym Key", [HEADERS, ["person", "A", "B", "", "", "", 1]]);
  const pinned = sheet("Pinned (never in text)", [HEADERS, ["person", "C", "D", "", "", "", 0]]);
  const other = sheet("Scratch", [HEADERS, ["person", "E", "F", "", "", "", 1]]);
  const second = sheet("Reserved", [HEADERS, ["person", "G", "H", "", "", "", 0]]);
  const noHeader = sheet("Notes", [["just", "a", "note"]]);
  // The titled tab wins wherever it sits, and nothing else is applied beside it.
  assert.strictEqual(P.appliedSheet([pinned, other, named]), named);
  // No titled tab (an older PDF-Linker): the FIRST non-pinned one, and only it.
  assert.strictEqual(P.appliedSheet([pinned, other, noHeader]), other);
  // The case that made this one sheet rather than all of them: a second tab
  // whose name is not the exact pinned string is still not the applied sheet.
  assert.strictEqual(P.appliedSheet([other, second]), other);
  // Nothing but the pinned tab: nothing is applied — not even as a fallback.
  assert.strictEqual(P.appliedSheet([pinned]), null);
  assert.strictEqual(P.appliedSheet([]), null);
  assert.ok(P.isPinnedSheet(pinned));
  assert.ok(!P.isPinnedSheet(named));
});

test("a second tab under any name cannot retire the applied rows", () => {
  // The shape #296 still got wrong: PDF-Linker's reserved tab, named something
  // this module had never heard of, read as applied and colliding on a fake.
  const key = P.parseKey(
    [
      sheet("Pseudonym Key", [HEADERS, ["person", "Helen Rasho", "Marlow", "", "", "", 12]]),
      sheet("Reserved names", [HEADERS, ["person", "Gregory Walton", "Marlow", "", "", "", 0]]),
    ],
    "pseudonym_key.xlsx"
  );
  assert.strictEqual(key.dropped.ambiguous, 0);
  assert.deepStrictEqual(key.pairs, [{ fake: "Marlow", real: "Helen Rasho" }]);
  assert.strictEqual(key.sheet, "Pseudonym Key");
  // The reserved party still warns — it is a real name that must not be typed.
  assert.deepStrictEqual(key.warn.map((w) => w.real), ["Helen Rasho", "Gregory Walton"]);
});

test("a casing pair on one fake restores, and is not ambiguous", () => {
  // The caption shouts the party and the body does not, so PDF-Linker writes
  // both spellings against one fake. The macro compares the REALS
  // case-insensitively and keeps them; a row count retired the caption's own
  // parties, which is exactly what a case folder's name is made of.
  const key = keyOf([
    ["person", "GARDELLA", "Marlow", "", "", "", 4],
    ["person", "Gardella", "Marlow", "", "", "", 19],
  ]);
  assert.strictEqual(key.dropped.ambiguous, 0);
  assert.deepStrictEqual(key.pairs, [{ fake: "Marlow", real: "GARDELLA" }]);
  // Recased from the matched text, so both spellings still read back right.
  const c = P.compile(key);
  assert.strictEqual(P.translate(c, "MARLOW v. County").text, "GARDELLA v. County");
  assert.strictEqual(P.translate(c, "Marlow v. County").text, "Gardella v. County");
});

test("a stored key says which reader made it", () => {
  const key = keyOf([["person", "Rasho", "Strangeways", "", "", "", 3]]);
  assert.strictEqual(key.parsed, P.PARSE_VERSION);
  assert.ok(!P.keyNeedsReparse(key));
  // What the library actually holds after an older build wrote it.
  assert.ok(P.keyNeedsReparse(Object.assign({}, key, { parsed: undefined })));
  assert.ok(P.keyNeedsReparse(Object.assign({}, key, { parsed: 1 })));
  assert.ok(P.keyNeedsReparse(null));
});

test("matchNothingNote tells an attached key that matched nothing from a working one", () => {
  const working = { attached: true, names: 4, titles: 1, pairs: 40, sample: ["Marlow"] };
  assert.strictEqual(P.matchNothingNote(working), "");
  // Titles alone count: a sidebar reading back IS the key working.
  assert.strictEqual(P.matchNothingNote(Object.assign({}, working, { names: 0 })), "");
  // Nothing attached is not this note's business — the panel says that itself.
  assert.strictEqual(P.matchNothingNote({ attached: false, names: 0, titles: 0, pairs: 40 }), "");
  const quiet = P.matchNothingNote(Object.assign({}, working, { names: 0, titles: 0 }));
  assert.match(quiet, /nothing on this page matched it/);
  assert.match(quiet, /Marlow/); // the sample is what shows the wrong case at a glance
  // A key with no reversible rows is a different fault and gets its own words.
  const dead = P.matchNothingNote({ attached: true, names: 0, titles: 0, pairs: 0 });
  assert.match(dead, /no reversible rows/);
  assert.ok(dead.indexOf("wrong key") === -1);
  // Which TAB it read is the thing that could not be asked for three rounds.
  assert.match(
    P.matchNothingNote({ attached: true, names: 0, titles: 0, pairs: 0, sheet: "Sheet1" }),
    /read off the "Sheet1" sheet/
  );
  assert.match(
    P.matchNothingNote(Object.assign({}, working, { names: 0, titles: 0, sheet: "Pseudonym Key" })),
    /read off the "Pseudonym Key" sheet/
  );
});

test("sampleFakes shows the longest fakes, and only fakes", () => {
  const key = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 12],
    ["person", "Rasho", "Strangeways", "", "", "", 30],
    ["case-number", "23STCV12345", "24STCV99999", "", "", "", 5],
  ]);
  // Longest first, so a full name leads; ties keep the key's own order.
  assert.deepStrictEqual(P.sampleFakes(key, 2), ["Ingrid Strangeways", "Strangeways"]);
  assert.deepStrictEqual(P.sampleFakes(key, 1), ["Ingrid Strangeways"]);
  // No real value ever rides along in it.
  for (const f of P.sampleFakes(key, 9)) assert.ok(!/Rasho|23STCV12345/.test(f));
  assert.deepStrictEqual(P.sampleFakes(null), []);
});

test("a row mapping a value onto itself is dropped", () => {
  const key = keyOf([["entity", "M & M", "M & M", "", "", "", 1]]);
  assert.strictEqual(key.pairs.length, 0);
});

test("translate swaps fakes for reals: longest first, whole words, wraps", () => {
  const c = P.compile(
    keyOf([
      ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 9],
      ["person-token", "Rasho", "Strangeways", "", "", "", 20],
      ["person-token", "Helen", "Ingrid", "", "", "", 20],
    ])
  );
  const r = P.translate(c, "Plaintiff Ingrid Strangeways (“Strangeways”) appeared.");
  assert.strictEqual(r.text, "Plaintiff Helen Rasho (“Rasho”) appeared.");
  assert.strictEqual(r.count, 2);
  // A line wrap inside the full name still reads as the full name.
  assert.strictEqual(
    P.translate(c, "served Ingrid\nStrangeways there").text,
    "served Helen Rasho there"
  );
  // Whole words only: no firing inside a longer token.
  assert.strictEqual(P.translate(c, "the Strangewayses met").text, "the Strangewayses met");
});

test("an ALL-CAPS match is mirrored — a caption shouts its parties", () => {
  const c = P.compile(keyOf([["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 9]]));
  assert.strictEqual(
    P.translate(c, "INGRID STRANGEWAYS, an individual,").text,
    "HELEN RASHO, an individual,"
  );
});

test("fakes with digits and at-signs keep their edges", () => {
  const c = P.compile(
    keyOf([
      ["email", "barry@law.com", "quenby3@postbox9.org", "", "", "", 2],
      ["person-token", "Walton", "Deverell5", "", "", "", 2],
    ])
  );
  assert.strictEqual(
    P.translate(c, "mail quenby3@postbox9.org re Deverell5 today").text,
    "mail barry@law.com re Walton today"
  );
  // Boundary holds: a longer token containing the fake is not rewritten.
  assert.strictEqual(P.translate(c, "xDeverell5 Deverell56").count, 0);
});

test("translation is idempotent for a sane key", () => {
  const c = P.compile(
    keyOf([
      ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 9],
      ["person-token", "Rasho", "Strangeways", "", "", "", 20],
    ])
  );
  const once = P.translate(c, "Strangeways moved; STRANGEWAYS again.").text;
  assert.strictEqual(P.translate(c, once).text, once);
});

test("findReals reports each real once, with the fake to use instead", () => {
  const key = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 9],
    ["person-token", "Rasho", "Strangeways", "", "", "", 20],
    ["case_number", "24STCV01234", "87NNCV55555", "", "", "", 4],
  ]);
  const c = P.compileReals(key);
  const hits = P.findReals(c, "Rasho said RASHO; case 24STCV01234. Nothing else.");
  assert.deepStrictEqual(hits.map((h) => h.real), ["Rasho", "24STCV01234"]);
  assert.strictEqual(hits[0].fake, "Strangeways");
  // The full name standing whole reports once — not once more per token.
  const whole = P.findReals(c, "Helen Rasho appeared.");
  assert.deepStrictEqual(whole.map((h) => h.real), ["Helen Rasho"]);
  // Text with no reals is silent.
  assert.deepStrictEqual(P.findReals(c, "Strangeways appeared."), []);
});

test("conversationKeyFromUrl: uuid where there is one, path otherwise", () => {
  assert.strictEqual(
    P.conversationKeyFromUrl(
      "https://claude.ai/chat/0a1b2c3d-4e5f-6789-abcd-ef0123456789?x=1"
    ),
    "0a1b2c3d-4e5f-6789-abcd-ef0123456789"
  );
  assert.strictEqual(P.conversationKeyFromUrl("https://claude.ai/new"), "/new");
  assert.strictEqual(P.conversationKeyFromUrl(""), null);
});

test("an empty or headerless workbook parses to an empty key", () => {
  const key = P.parseKey([sheet("S", [["Date", "Qty"], ["1", "2"]])], "x.xlsx");
  assert.strictEqual(key.rows, 0);
  assert.strictEqual(key.pairs.length, 0);
  const c = P.compile(key);
  assert.strictEqual(P.translate(c, "anything").text, "anything");
  assert.deepStrictEqual(P.findReals(P.compileReals(key), "anything"), []);
});

// The first lines of the four reports the Workup Citation Cross-Opener
// extension copies, as its content.js writes them.
const LEXIS_SRC = "Source: Lexis+ — https://plus.lexis.com/document/?pddocfullpath=x";
const WEST_SRC = "Source: Westlaw — https://1.next.westlaw.com/Document/I1?transitionType=Default";

test("a Lexis or Westlaw report declares itself and stands the warning down", () => {
  const pincite = [
    "PINCITE CHECK — OFFICIAL REPORTER PAGE BREAKS",
    "Opinions: 1 — 3 page breaks",
    "",
    "Each entry below is one page break…",
    "",
    "Opinion: Rasho v. Smith",
    "Reporter: 47 Cal.2d 469",
    WEST_SRC,
  ].join("\n");
  assert.equal(P.lawReportKind(pincite), "pincite");
  const opinion = ["OPINION — FULL TEXT", "Rasho v. Smith", "Reporter: 47 Cal.2d 469", LEXIS_SRC, "Length: ~4,210 words"].join("\n");
  assert.equal(P.lawReportKind(opinion), "opinion");
  // A collection names its sources under each opinion's divider, below the preamble.
  const opinions = [
    "OPINIONS — FULL TEXT",
    "Opinions: 2 — ~9,000 words in all",
    "",
    "The courts' opinions as published on Lexis+ and Westlaw…",
    "",
    "════════ OPINION 1 of 2 ════════",
    "Rasho v. Smith",
    WEST_SRC,
  ].join("\n");
  assert.equal(P.lawReportKind(opinions), "opinion");
  assert.equal(P.lawReportKind("CODE SECTION — FULL TEXT\nCal Code Civ Proc § 437c — Motion\n" + LEXIS_SRC), "code");
  assert.equal(P.lawReportKind("CITE CHECK — SHEPARD'S REPORT\nRasho v. Smith\n" + LEXIS_SRC), "citecheck");
  assert.ok(P.isLawReport("CITE CHECK — SHEPARD’S REPORT\n" + LEXIS_SRC));
  // Tolerant of the dash and spacing a copy-paste mangles…
  assert.ok(P.isLawReport("  pincite check - official reporter page breaks\n…\nSource: Lexis+ - https://x"));
  assert.ok(P.isLawReport("PINCITE CHECK -- OFFICIAL REPORTER PAGE BREAKS\r\n" + WEST_SRC));
  assert.ok(P.isLawReport("Opinion – Full Text\n" + WEST_SRC));
});

test("a report header is only a report at the start, in these words, with its service's source", () => {
  // Only at the START…
  assert.ok(!P.isLawReport("Re: PINCITE CHECK — OFFICIAL REPORTER PAGE BREAKS\n" + LEXIS_SRC));
  assert.ok(!P.isLawReport("Check these for Rasho:\nOPINION — FULL TEXT\n" + LEXIS_SRC));
  // …only these words, and the header is the whole first line…
  assert.ok(!P.isLawReport("PINCITE CHECK for Rasho\n" + LEXIS_SRC));
  assert.ok(!P.isLawReport("OPINION — FULL TEXT of Rasho's deposition\n" + LEXIS_SRC));
  // …and a header someone typed, with no Lexis+ or Westlaw source, is not one.
  assert.ok(!P.isLawReport("PINCITE CHECK — OFFICIAL REPORTER PAGE BREAKS\nRasho v. Smith, 47 Cal.2d 469, 471"));
  assert.ok(!P.isLawReport("OPINION — FULL TEXT\nHelen Rasho\nSource: my notes — https://example.com"));
  assert.ok(!P.isLawReport("OPINION — FULL TEXT\nSource: Westlaw"));
  assert.equal(P.lawReportKind(""), "");
  assert.equal(P.lawReportKind(null), "");
});

test("compileForward pseudonymizes typed text: longest real first, keeps verbatim", () => {
  const key = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 9],
    ["person-token", "Rasho", "Strangeways", "", "", "", 20],
    ["entity", "Cal", "no", "", "", "", 0], // a keep is left alone in both directions
    ["case_number", "24STCV01234", "87NNCV55555", "", "", "", 4],
  ]);
  const f = P.compileForward(key);
  const r = P.translate(f, "Helen Rasho (Cal case 24STCV01234): Rasho appeared.");
  assert.strictEqual(r.text, "Ingrid Strangeways (Cal case 87NNCV55555): Strangeways appeared.");
  assert.strictEqual(r.count, 3);
  // ALL-CAPS mirrors forward too.
  assert.strictEqual(P.translate(f, "HELEN RASHO").text, "INGRID STRANGEWAYS");
});

test("an alt spelling is forward-usable: typing the OCR spelling still cleans", () => {
  const key = keyOf([
    ["person", "Sara", "Keswick", "", "", "", 5],
    ["person", "Sarra", "Keswick", "", "alt spelling", "", 2],
  ]);
  const f = P.compileForward(key);
  assert.strictEqual(P.translate(f, "Sarra met Sara").text, "Keswick met Keswick");
});

test("common English is never flagged and never rewritten", () => {
  // A key that (wrongly or not) binds ordinary words alongside a real party.
  const key = keyOf([
    ["person-token", "As", "Quill", "", "", "", 1],
    ["person-token", "Was", "Marlow", "", "", "", 1],
    ["person-token", "And", "Fenmore", "", "", "", 1],
    ["person", "Rasho", "Strangeways", "", "", "", 9],
  ]);
  assert.ok(P.isCommonReal("as") && P.isCommonReal("The") && P.isCommonReal("v"));
  assert.ok(!P.isCommonReal("Rasho") && !P.isCommonReal("Cross River Bank"));
  const hits = P.findReals(P.compileReals(key), "As it was, Rasho and I left.");
  assert.deepStrictEqual(hits.map((h) => h.real), ["Rasho"]);
  const cleaned = P.translate(P.compileForward(key), "As it was, Rasho and I left.");
  assert.strictEqual(cleaned.text, "As it was, Strangeways and I left.");
});

// ---- multiple cases in the library at once ----------------------------------

test("the library id comes from content, never the filename", () => {
  // Two different cases, both named pseudonym_key.xlsx — as they always are.
  const caseA = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 12],
    ["person-token", "Rasho", "Strangeways", "", "", "", 30],
    ["person-token", "Helen", "Ingrid", "", "", "", 20],
    ["case_number", "24STCV01234", "87NNCV55555", "", "", "", 4],
  ]);
  const caseB = keyOf([
    ["person", "Deng Xiaoxia", "Marta Ingersoll", "", "", "", 8],
    ["person-token", "Deng", "Ingersoll", "", "", "", 40],
    ["person-token", "Xiaoxia", "Marta", "", "", "", 22],
    ["case_number", "25STCV99887", "61NNCV12121", "", "", "", 2],
  ]);
  const lib = {};
  const a = P.libraryIdFor(lib, caseA);
  assert.strictEqual(a.refreshed, false);
  lib[a.id] = caseA;
  // Loading case B must NOT land on case A's entry.
  const b = P.libraryIdFor(lib, caseB);
  assert.strictEqual(b.refreshed, false);
  assert.notStrictEqual(b.id, a.id);
  lib[b.id] = caseB;
  assert.strictEqual(Object.keys(lib).length, 2);
});

test("the same case's refreshed key lands on its own entry", () => {
  const original = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 12],
    ["person-token", "Rasho", "Strangeways", "", "", "", 30],
    ["person-token", "Helen", "Ingrid", "", "", "", 20],
    ["case_number", "24STCV01234", "87NNCV55555", "", "", "", 4],
  ]);
  // The re-run's key: everything the old one had, plus the forgotten filing's
  // new declarant — a key only ever grows.
  const refreshed = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 14],
    ["person-token", "Rasho", "Strangeways", "", "", "", 41],
    ["person-token", "Helen", "Ingrid", "", "", "", 22],
    ["case_number", "24STCV01234", "87NNCV55555", "", "", "", 5],
    ["person", "Justin Carpenter", "Rafe Ellery", "", "", "", 6],
  ]);
  const lib = {};
  const a = P.libraryIdFor(lib, original);
  lib[a.id] = original;
  const again = P.libraryIdFor(lib, refreshed);
  assert.strictEqual(again.refreshed, true);
  assert.strictEqual(again.id, a.id); // attachments follow onto the new rows
  assert.ok(P.sameCaseKey(original, refreshed));
});

test("two tiny keys cannot coincide their way into one case", () => {
  const a = keyOf([["person", "Ann Doe", "Marlow", "", "", "", 1]]);
  const b = keyOf([["person", "Ann Doe", "Marlow", "", "", "", 1]]);
  // Identical single binding — under the shared floor of 3, still two entries.
  assert.ok(!P.sameCaseKey(a, b));
});

test("keySignature: same pairs same signature, any row order; different pairs differ", () => {
  const a = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 12],
    ["person-token", "Rasho", "Strangeways", "", "", "", 30],
  ]);
  const b = keyOf([
    ["person-token", "Rasho", "Strangeways", "", "", "", 99],
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 1],
  ]);
  assert.strictEqual(P.keySignature(a), P.keySignature(b));
  const c = keyOf([["person", "Deng Xiaoxia", "Marta Ingersoll", "", "", "", 8]]);
  assert.notStrictEqual(P.keySignature(a), P.keySignature(c));
});

test("the case hint is the real name the exports used most", () => {
  const key = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 12],
    ["person-token", "Rasho", "Strangeways", "", "", "", 30],
    ["person", "Sarra", "Keswick", "", "alt spelling", "", 99], // never a hint
  ]);
  assert.strictEqual(key.hint, "Rasho");
});

// ---- the as-you-type prompt ---------------------------------------------------

test("endingReal fires only when the caret sits at the end of a just-typed real", () => {
  const key = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 9],
    ["person-token", "Rasho", "Strangeways", "", "", "", 20],
    ["person-token", "As", "Quill", "", "", "", 1], // common — never prompted
  ]);
  const ahead = P.compileTypeahead(key);
  // The word just finished.
  const hit = P.endingReal(ahead, "Defendant served Rasho");
  assert.strictEqual(hit.real, "Rasho");
  assert.strictEqual(hit.fake, "Strangeways");
  // Longest first: the full name is offered whole, not its surname token.
  assert.strictEqual(P.endingReal(ahead, "Plaintiff Helen Rasho").real, "Helen Rasho");
  // Mid-word, wrong edges, and text past the word: no prompt.
  assert.strictEqual(P.endingReal(ahead, "Defendant served Rash"), null);
  assert.strictEqual(P.endingReal(ahead, "xRasho"), null);
  assert.strictEqual(P.endingReal(ahead, "Rasho appeared"), null);
  // Common English never prompts.
  assert.strictEqual(P.endingReal(ahead, "such as"), null);
  // The matched text keeps the typed casing — the swap mirrors it.
  const caps = P.endingReal(ahead, "V. HELEN RASHO");
  assert.strictEqual(caps.matched, "HELEN RASHO");
  assert.strictEqual(P.mirrorCase(caps.matched, caps.fake), "INGRID STRANGEWAYS");
  assert.strictEqual(P.mirrorCase("Rasho", "Strangeways"), "Strangeways");
  // Empty input is silent.
  assert.strictEqual(P.endingReal(ahead, ""), null);
});

test("the space bar swaps a whole name, never one that may open a longer name", () => {
  const key = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 9],
    ["person-token", "Helen", "Ingrid", "", "", "", 3],
    ["person-token", "Rasho", "Strangeways", "", "", "", 20],
    ["person", "Helena Voss", "Mira Quill", "", "", "", 2],
    ["org", "Cross River Bank", "Zenith Holdings", "", "", "", 4],
    ["org", "Cross River Bank, LLC", "Zenith Holdings, LLC", "", "", "", 6],
  ]);
  const ahead = P.compileTypeahead(key);
  // "Helen" opens "Helen Rasho": the arrow is offered, the space types on.
  const first = P.endingReal(ahead, "Plaintiff Helen");
  assert.strictEqual(first.real, "Helen");
  assert.strictEqual(first.partial, true);
  assert.strictEqual(P.swapsOnSpace(first), false);
  // The finished phrase is offered whole, and the space takes it.
  const whole = P.endingReal(ahead, "Plaintiff Helen Rasho");
  assert.strictEqual(whole.real, "Helen Rasho");
  assert.strictEqual(whole.partial, false);
  assert.strictEqual(P.swapsOnSpace(whole), true);
  // A surname that ENDS the phrase opens nothing: space swaps it alone.
  const last = P.endingReal(ahead, "served Rasho");
  assert.strictEqual(last.partial, false);
  assert.strictEqual(P.swapsOnSpace(last), true);
  // "Helena Voss" does not make "Helen" partial by itself — a word edge is
  // required — but a comma is one: the bare bank name opens the LLC.
  assert.strictEqual(P.endingReal(ahead, "at Cross River Bank").partial, true);
  assert.strictEqual(P.endingReal(ahead, "at Cross River Bank, LLC").partial, false);
  const only = P.compileTypeahead(keyOf([
    ["person", "Helen", "Ingrid", "", "", "", 3],
    ["person", "Helena Voss", "Mira Quill", "", "", "", 2],
  ]));
  assert.strictEqual(P.endingReal(only, "Plaintiff Helen").partial, false);
  // The possessive rides the space swap like the arrow's.
  assert.strictEqual(P.endingReal(ahead, "It was Rasho's").fake, "Strangeways's");
  // Nothing under the caret: nothing to swap.
  assert.strictEqual(P.swapsOnSpace(null), false);
});

// ---- possessives are the same party -------------------------------------------

test("a bare row covers the possessive: Zachary is John, so Zachary's is John's", () => {
  const key = keyOf([["person", "Zachary", "John", "", "", "", 8]]);
  // Forward (the cleaner and the swap): the 's rides across, as typed.
  const f = P.compileForward(key);
  assert.strictEqual(P.translate(f, "Zachary's motion").text, "John's motion");
  assert.strictEqual(P.translate(f, "Zachary’s motion").text, "John’s motion");
  assert.strictEqual(P.translate(f, "ZACHARY'S MOTION").text, "JOHN'S MOTION");
  // Display (fake → real): John's shows as Zachary's.
  const c = P.compile(key);
  assert.strictEqual(P.translate(c, "John's reply; John agreed.").text, "Zachary's reply; Zachary agreed.");
  // The warning sees the possessive too…
  assert.deepStrictEqual(P.findReals(P.compileReals(key), "Zachary's fault").map((h) => h.real), ["Zachary"]);
  // …and the typeahead offers the fake WITH the 's.
  const hit = P.endingReal(P.compileTypeahead(key), "It was Zachary's");
  assert.strictEqual(hit.matched, "Zachary's");
  assert.strictEqual(hit.fake, "John's");
  // No loose edges: a name that merely starts the same is untouched.
  assert.strictEqual(P.translate(f, "Zacharyson stayed").count, 0);
});

test("a possessive row covers the bare name: Zachary's is John's, so Zachary is John", () => {
  const key = keyOf([["person", "Zachary's", "John's", "", "", "", 8]]);
  const f = P.compileForward(key);
  assert.strictEqual(P.translate(f, "Zachary's car; Zachary drove.").text, "John's car; John drove.");
  const c = P.compile(key);
  assert.strictEqual(P.translate(c, "John's car; John drove.").text, "Zachary's car; Zachary drove.");
  // Both spellings warn.
  const hits = P.findReals(P.compileReals(key), "Zachary met Zachary's counsel");
  assert.deepStrictEqual(hits.map((h) => h.real).sort(), ["Zachary", "Zachary's"]);
  // A key that ALREADY has its own bare row keeps it — nothing derived over it.
  const both = keyOf([
    ["person", "Zachary's", "John's", "", "", "", 8],
    ["person", "Zachary", "John", "", "", "", 9],
  ]);
  assert.strictEqual(both.rows, 2);
  assert.strictEqual(P.translate(P.compileForward(both), "Zachary went").text, "John went");
});

// ---- Case matching --------------------------------------------------------

const CASE_KEY = {
  name: "case.xlsx",
  pairs: [
    // The key stores its real values the way a caption does — shouted. What
    // reads correctly in a sentence is NOT that, and this is the whole point.
    { real: "ZACHARY CODERRE", fake: "John Doe" },
    { real: "HELEN RASHO", fake: "Ingrid Strangeways" },
    { real: "McDonald", fake: "Quenby" },
    { real: "Cross River Bank, LLC", fake: "Zenith Holdings, LLC" },
    { real: "IBM", fake: "Onyx" },
  ],
  warn: [
    { real: "ZACHARY CODERRE", fake: "John Doe" },
    { real: "McDonald", fake: "Quenby" },
  ],
};

test("caseShape reads text with capitals of its own as ordinary text", () => {
  assert.equal(P.caseShape("HELEN RASHO"), "upper");
  assert.equal(P.caseShape("helen rasho"), "lower");
  assert.equal(P.caseShape("Helen Rasho"), "title");
  assert.equal(P.caseShape("McDonald"), "title");
  assert.equal(P.caseShape("Cross River Bank, LLC"), "title");
  assert.equal(P.caseShape("Bank of Zenith"), "title");
  // A caption's Mc keeps its small c; the capitals after it are the shout.
  assert.equal(P.caseShape("McALLISTER"), "upper");
  assert.equal(P.caseShape("JOHN MacDONALD"), "upper");
  assert.equal(P.caseShape("24STCV01234"), "upper"); // its letters are shouted
  assert.equal(P.caseShape("(213) 555-0134"), "none"); // no letters to read
});

test("titling a SHOUTED value genuinely re-cases it — the reported bug", () => {
  // A key that stores "ZACHARY CODERRE" must not put a caption in the middle
  // of a sentence.
  assert.equal(P.applyCase("title", "ZACHARY CODERRE"), "Zachary Coderre");
  assert.equal(P.applyCase("title", "JOHN DOE"), "John Doe");
  assert.equal(P.applyCase("title", "zachary coderre"), "Zachary Coderre");
});

test("titling leaves alone what was written deliberately", () => {
  // Internal capitals are authored.
  assert.equal(P.applyCase("title", "McDonald"), "McDonald");
  assert.equal(P.applyCase("title", "OneWest Bank"), "OneWest Bank");
  // A capital standing in a value that is otherwise ordinary text was chosen
  // against that backdrop — there is nothing to guess about.
  assert.equal(P.applyCase("title", "Cross River Bank, LLC"), "Cross River Bank, LLC");
  assert.equal(P.applyCase("title", "IBM Credit Corp"), "IBM Credit Corp");
  // Only inside an all-caps value is the guess made, and there only the listed
  // abbreviations keep their capitals (an initial is a capital anyway).
  assert.equal(P.applyCase("title", "JOHN A DOE"), "John A Doe");
  assert.equal(P.applyCase("title", "CROSS RIVER BANK, LLC"), "Cross River Bank, LLC");
  assert.equal(P.applyCase("title", "SMITH DDS"), "Smith DDS");
  assert.equal(P.applyCase("title", "IBM"), "IBM");
});

test("shouting and quieting are the whole string, and an apostrophe isn't a word", () => {
  assert.equal(P.applyCase("upper", "Zachary Coderre"), "ZACHARY CODERRE");
  assert.equal(P.applyCase("lower", "ZACHARY CODERRE"), "zachary coderre");
  assert.equal(P.applyCase("title", "john's"), "John's");
  assert.equal(P.applyCase("title", "john\u2019s"), "John\u2019s");
});

test("titling keeps the small words small and leaves a value in both cases alone", () => {
  assert.equal(P.applyCase("title", "BANK OF AMERICA"), "Bank of America");
  assert.equal(P.applyCase("title", "THE BANK OF NEW YORK"), "The Bank of New York");
  assert.equal(P.applyCase("title", "smith and jones"), "Smith and Jones");
  assert.equal(P.applyCase("title", "MCCARTHY"), "McCarthy");
  assert.equal(P.applyCase("title", "MACK"), "Mack");
  // Already written the way prose writes it — nothing to re-case.
  assert.equal(P.applyCase("title", "Bank of America"), "Bank of America");
  assert.equal(P.applyCase("title", "Ludwig van Beethoven"), "Ludwig van Beethoven");
});

test("a short NAME is titled; only a listed abbreviation keeps its capitals", () => {
  // The old guess (any word of one or two letters, any short word with no
  // vowel) kept these shouted in the middle of a sentence.
  assert.equal(P.applyCase("title", "ED SMITH"), "Ed Smith");
  assert.equal(P.applyCase("title", "LY NG"), "Ly Ng");
  assert.equal(P.applyCase("title", "ADA LOVELACE"), "Ada Lovelace");
  assert.equal(P.applyCase("title", "JOHN SMITH JR"), "John Smith Jr");
  // The list.
  assert.equal(P.applyCase("title", "PNC BANK"), "PNC Bank");
  assert.equal(P.applyCase("title", "CROSS RIVER BANK, LLC"), "Cross River Bank, LLC");
  assert.equal(P.applyCase("title", "SMITH & JONES, LLP"), "Smith & Jones, LLP");
  assert.equal(P.applyCase("title", "JOHN SMITH, MD, PC"), "John Smith, MD, PC");
  assert.equal(P.applyCase("title", "JOHN SMITH III"), "John Smith III");
  // A miss is one titled abbreviation, nothing worse.
  assert.equal(P.applyCase("title", "XYZ CORP"), "Xyz Corp");
  // The same name in a caption still shouts, whole.
  const c = P.compile({ pairs: [{ real: "ED NG", fake: "Cardington Claverhouse" }] });
  assert.equal(P.translate(c, "Cardington Claverhouse moved.").text, "Ed Ng moved.");
  assert.equal(P.translate(c, "CARDINGTON CLAVERHOUSE, Plaintiff").text, "ED NG, Plaintiff");
});

test("a caption's spelling with a small letter in it is still a shout", () => {
  // One lowercase letter used to read the whole value as prose, and the
  // shouted name went into the sentence as the key stores it.
  assert.equal(P.applyCase("title", "CHRISTOPHER McALLISTER"), "Christopher McAllister");
  assert.equal(P.applyCase("title", "JOHN MacDONALD"), "John MacDonald");
  assert.equal(P.applyCase("title", "JANE DeMARCO"), "Jane DeMarco");
  assert.equal(P.applyCase("title", "JOHN SMITH, Jr."), "John Smith, Jr.");
  assert.equal(P.applyCase("title", "JOHN SMITH, an individual"), "John Smith, an individual");
  assert.equal(P.applyCase("title", "ACME HOLDINGS OF CALIFORNIA, Inc."), "Acme Holdings of California, Inc.");
  // Prose with an acronym in it is not outvoted by the acronym.
  assert.equal(P.applyCase("title", "IBM Credit Corp"), "IBM Credit Corp");
  assert.equal(P.applyCase("title", "NASA Ames"), "NASA Ames");
  // The whole sentence, the way the report read.
  const c = P.compile({
    pairs: [
      { real: "CHRISTOPHER McALLISTER", fake: "Cardington Claverhouse" },
      { real: "JANE DeMARCO, an individual", fake: "Brimley Claverhouse" },
    ],
  });
  assert.equal(
    P.translate(c, "Plaintiffs Cardington Claverhouse and Brimley Claverhouse (Plaintiffs) filed this action.").text,
    "Plaintiffs Christopher McAllister and Jane DeMarco, an individual (Plaintiffs) filed this action."
  );
  // A caption still shouts.
  assert.equal(P.translate(c, "CARDINGTON CLAVERHOUSE, Plaintiff").text, "CHRISTOPHER MCALLISTER, Plaintiff");
});

test("titling a shout knows suffixes, O' names and accented letters", () => {
  assert.equal(P.applyCase("title", "JOHN SMITH III"), "John Smith III");
  assert.equal(P.applyCase("title", "HENRY FORD VIII"), "Henry Ford VIII");
  assert.equal(P.applyCase("title", "MARY O'BRIEN"), "Mary O'Brien");
  assert.equal(P.applyCase("title", "MARY O’BRIEN"), "Mary O’Brien");
  assert.equal(P.applyCase("title", "D'ANGELO SMITH'S"), "D'Angelo Smith's");
  assert.equal(P.applyCase("title", "JOSÉ GARCÍA"), "José García");
  assert.equal(P.applyCase("title", "ÉMILE ZOLA"), "Émile Zola");
  assert.equal(P.caseShape("ÉMILE"), "upper");
  assert.equal(P.caseShape("Émile"), "title");
});

test("a fake with capitals of its own still says the real name reads as prose", () => {
  const c = P.compile({
    pairs: [
      { real: "ZACHARY CODERRE", fake: "Quenby McAllister" },
      { real: "CROSS RIVER BANK, LLC", fake: "Zenith Holdings, LLC" },
      { real: "BANK OF AMERICA", fake: "Bank of Calderon" },
      { real: "MCDONALD", fake: "DeVane" },
    ],
  });
  // The key's caption spelling never lands in a sentence.
  assert.equal(P.translate(c, "Quenby McAllister moved.").text, "Zachary Coderre moved.");
  assert.equal(P.translate(c, "Zenith Holdings, LLC answered.").text, "Cross River Bank, LLC answered.");
  assert.equal(P.translate(c, "Bank of Calderon paid.").text, "Bank of America paid.");
  assert.equal(P.translate(c, "DeVane's motion").text, "McDonald's motion");
  // The fake's shout and its quiet still carry across.
  assert.equal(P.translate(c, "QUENBY McALLISTER, Plaintiff,").text, "ZACHARY CODERRE, Plaintiff,");
  assert.equal(P.translate(c, "bank of calderon").text, "bank of america");
});

test("the real name appears in the case the fake was written in", () => {
  const c = P.compile(CASE_KEY);
  assert.equal(P.translate(c, "John Doe filed a motion.").text, "Zachary Coderre filed a motion.");
  assert.equal(P.translate(c, "JOHN DOE, Plaintiff,").text, "ZACHARY CODERRE, Plaintiff,");
  assert.equal(P.translate(c, "john doe").text, "zachary coderre");
  assert.equal(P.translate(c, "Ingrid Strangeways moved.").text, "Helen Rasho moved.");
  assert.equal(P.translate(c, "INGRID STRANGEWAYS moved.").text, "HELEN RASHO moved.");
  assert.equal(P.translate(c, "ingrid strangeways moved.").text, "helen rasho moved.");
});

test("a value with case of its own keeps it, in every direction", () => {
  const c = P.compile(CASE_KEY);
  assert.equal(P.translate(c, "Quenby signed.").text, "McDonald signed.");
  assert.equal(P.translate(c, "QUENBY signed.").text, "MCDONALD signed.");
  assert.equal(P.translate(c, "quenby signed.").text, "mcdonald signed.");
  assert.equal(P.translate(c, "Onyx filed it.").text, "IBM filed it.");
  assert.equal(P.translate(c, "ONYX filed it.").text, "IBM filed it.");
  assert.equal(
    P.translate(c, "Zenith Holdings, LLC answered.").text,
    "Cross River Bank, LLC answered."
  );
  assert.equal(
    P.translate(c, "ZENITH HOLDINGS, LLC answered.").text,
    "CROSS RIVER BANK, LLC answered."
  );
});

test("the possessive carries the case without being read as part of it", () => {
  const c = P.compile(CASE_KEY);
  assert.equal(P.translate(c, "John Doe's motion").text, "Zachary Coderre's motion");
  assert.equal(P.translate(c, "JOHN DOE'S MOTION").text, "ZACHARY CODERRE'S MOTION");
  assert.equal(P.translate(c, "john doe's motion").text, "zachary coderre's motion");
  // The 's is cased with the sentence, never titled into its own word.
  assert.ok(P.translate(c, "John Doe's motion").text.indexOf("'S") === -1);
});

test("a word the fake shares with the real is spelled the way the fake spells it", () => {
  const c = P.compile({
    pairs: [
      { real: "U.S.A., INC.", fake: "SILVERGATE., INC." },
      { real: "CROSS RIVER BANK, LLC", fake: "Zenith Bank, Llc" },
    ],
  });
  // The shape alone keeps INC an abbreviation; the text says it writes "Inc".
  assert.equal(P.translate(c, "SILVERGATE., Inc. moved.").text, "U.S.A., Inc. moved.");
  assert.equal(P.translate(c, "Silvergate., Inc.'s motion").text, "U.S.A., Inc.'s motion");
  assert.equal(P.translate(c, "SILVERGATE., INC.").text, "U.S.A., INC.");
  assert.equal(P.translate(c, "silvergate., inc.").text, "u.s.a., inc.");
  assert.equal(P.translate(c, "Zenith Bank, Llc").text, "Cross River Bank, Llc");
  // The typeahead and Accept read the same rule the other way.
  assert.equal(P.mirrorCase("U.S.A., Inc.", "SILVERGATE., INC."), "Silvergate., Inc.");
  const w = P.compileReals({ warn: [{ real: "U.S.A., INC.", fake: "SILVERGATE., INC." }] });
  assert.deepStrictEqual(P.draftSpans(w, "U.S.A., Inc. paid").map((x) => x.replacement), ["Silvergate., Inc."]);
});

test("a possessive row is cased from the fake, not kept in the key's caps", () => {
  // A key can carry the possessive itself — PDF-Linker writes the row the
  // papers used, "ZACHARY CODERRE's". Its lowercase 's is not prose of its own.
  const c = P.compile({
    pairs: [
      { real: "ZACHARY CODERRE's", fake: "John Doe's" },
      { real: "ZACHARY CODERRE", fake: "John Doe" },
    ],
  });
  assert.equal(P.translate(c, "John Doe's motion").text, "Zachary Coderre's motion");
  assert.equal(P.translate(c, "John Doe\u2019s motion").text, "Zachary Coderre\u2019s motion");
  assert.equal(P.translate(c, "JOHN DOE'S MOTION").text, "ZACHARY CODERRE'S MOTION");
  assert.equal(P.translate(c, "JOHN DOE's motion").text, "ZACHARY CODERRE'S motion");
  assert.equal(P.translate(c, "john doe's").text, "zachary coderre's");
  // The same row read straight through the casing functions.
  assert.equal(P.caseShape("JOHN DOE's"), "upper");
  assert.equal(P.applyCase("title", "ZACHARY CODERRE's"), "Zachary Coderre's");
  // And the other direction: Accept on a typed possessive real.
  const w = P.compileReals({ warn: [{ real: "ZACHARY CODERRE's", fake: "JOHN DOE's" }] });
  assert.deepStrictEqual(
    P.draftSpans(w, "Zachary Coderre's motion").map((x) => x.replacement),
    ["John Doe's"]
  );
});

test("an acronym's 's stays as typed: its capitals are its spelling, not a shout", () => {
  // PDF-Linker writes an acronym's fake in capitals too, so "TRUENORTH's" in
  // a sentence is prose, and came back "ABC'S".
  const c = P.compile({ pairs: [{ real: "ABC", fake: "TRUENORTH" }] });
  assert.equal(P.translate(c, "TRUENORTH's motion").text, "ABC's motion");
  assert.equal(P.translate(c, "TRUENORTH\u2019s motion").text, "ABC\u2019s motion");
  // A caption that shouts the 's keeps it shouted.
  assert.equal(P.translate(c, "TRUENORTH'S MOTION").text, "ABC'S MOTION");
  // And the other direction: the real typed with a lowercase 's.
  const w = P.compileReals({ warn: [{ real: "ABC", fake: "TRUENORTH" }] });
  assert.deepStrictEqual(P.draftSpans(w, "ABC's motion").map((x) => x.replacement), ["TRUENORTH's"]);
  assert.deepStrictEqual(P.draftSpans(w, "ABC'S MOTION").map((x) => x.replacement), ["TRUENORTH'S"]);
  // A name the key spells in prose case is still read as shouted.
  const n = P.compile({ pairs: [{ real: "Zachary Coderre", fake: "John Doe" }] });
  assert.equal(P.translate(n, "JOHN DOE's motion").text, "ZACHARY CODERRE'S motion");
});

test("the caption's shout survives a line wrap in the middle of a name", () => {
  const c = P.compile(CASE_KEY);
  assert.equal(P.translate(c, "JOHN\n  DOE").text, "ZACHARY CODERRE");
  assert.equal(P.translate(c, "John\n  Doe").text, "Zachary Coderre");
});

test("the cleaner runs the same rule in the other direction", () => {
  const f = P.compileForward(CASE_KEY);
  // Typed the way the key stores it, and the way a sentence would.
  assert.equal(P.translate(f, "ZACHARY CODERRE moved.").text, "JOHN DOE moved.");
  assert.equal(P.translate(f, "Zachary Coderre moved.").text, "John Doe moved.");
  assert.equal(P.translate(f, "zachary coderre moved.").text, "john doe moved.");
  assert.equal(P.translate(f, "McDonald signed.").text, "Quenby signed.");
  assert.equal(P.translate(f, "MCDONALD signed.").text, "QUENBY signed.");
});

test("the typeahead swap offers the fake in the case the name was typed in", () => {
  const ahead = P.compileTypeahead(CASE_KEY);
  const lower = P.endingReal(ahead, "signed by zachary coderre");
  assert.equal(P.mirrorCase(lower.matched, lower.fake), "john doe");
  const caps = P.endingReal(ahead, "SIGNED BY ZACHARY CODERRE");
  assert.equal(P.mirrorCase(caps.matched, caps.fake), "JOHN DOE");
  const plain = P.endingReal(ahead, "signed by Zachary Coderre");
  assert.equal(P.mirrorCase(plain.matched, plain.fake), "John Doe");
});

// ---- a run in flight holds the display translation -------------------------
//
// The run's hand-off can fall back to the RENDERED message, and the rendered
// message is what the translation rewrites — so while a run is moving, the
// chats it can reach show the fakes. Everything else about the rule follows
// from that one sentence: it holds only while the run moves, it reaches the
// run's own chats and its matter's, and it can't outlive a driver that stopped.

const CONV_A = "11111111-2222-3333-4444-555555555555";
const CONV_B = "99999999-8888-7777-6666-555555555555";
const NOW = 1700000000000;

function run(over) {
  return Object.assign(
    {
      id: "r1",
      name: "Rasho — tentative",
      status: "running",
      lastProgressAt: NOW - 5000,
      pseudoKeyId: "key-rasho",
      chats: { c1: { url: "https://claude.ai/chat/" + CONV_A } },
    },
    over || {}
  );
}

function held(runs, opts) {
  return P.runTranslationHold(runs, Object.assign({ now: NOW }, opts || {}));
}

test("a moving run holds the translation in the chat it is driving", () => {
  const h = held([run()], { conv: CONV_A, keyId: "key-rasho" });
  assert.ok(h);
  assert.equal(h.runId, "r1");
  assert.equal(h.via, "chat");
  assert.equal(h.name, "Rasho — tentative");
});

test("a run holds only the chats it recorded — never the rest of its matter", () => {
  // There used to be a key arm: every chat on the run's key, for the chat it
  // opened a beat ago and hadn't recorded yet. That chat has no key until a run
  // records it, so the arm protected nothing — and it held your own chats on
  // the case, and a finished run's, for as long as any run on it was moving.
  assert.equal(held([run()], { conv: CONV_B, keyId: "key-rasho" }), null);
});

test("a finished run's chats are not held by another run on the same matter", () => {
  // The owner's report: the run was over and its chats kept showing the fakes.
  // A second run on the same case was still moving, and the key arm held every
  // chat on that key — the finished run's included.
  const finished = run({ id: "r0", status: "done", chats: { c9: { url: "https://claude.ai/chat/" + CONV_B } } });
  const moving = run({ id: "r1" });
  assert.equal(held([finished, moving], { conv: CONV_B, keyId: "key-rasho" }), null);
  // ...in either order, and through a group's key the same.
  assert.equal(held([moving, finished], { conv: CONV_B, keyId: "key-rasho" }), null);
  const mate = run({ id: "r2", pseudoKeyId: null, chats: {} });
  assert.equal(
    held([finished, mate], { conv: CONV_B, keyId: "key-rasho", keyIdFor: () => "key-rasho" }),
    null
  );
  // The moving run's own chat is still held.
  assert.equal(held([finished, moving], { conv: CONV_A, keyId: "key-rasho" }).via, "chat");
});

test("a chat two runs recorded is held while either of them moves", () => {
  // A related run that carried on in an earlier run's conversation recorded
  // it too, and it is that run's to hold while it works there.
  const first = run({ id: "r0", status: "done" });
  const carryOn = run({ id: "r1", chats: { c1: { url: "https://claude.ai/chat/" + CONV_A } } });
  const h = held([first, carryOn], { conv: CONV_A, keyId: "key-rasho" });
  assert.ok(h);
  assert.equal(h.runId, "r1");
  assert.equal(h.via, "chat");
});

test("another matter's chat is left alone", () => {
  assert.equal(held([run()], { conv: CONV_B, keyId: "key-other" }), null);
  assert.equal(held([run()], { conv: CONV_B, keyId: null }), null);
});

test("a group-mate on the same key holds nothing it didn't record", () => {
  const r = run({ pseudoKeyId: null, chats: {} });
  assert.equal(held([r], { conv: CONV_B, keyId: "key-rasho", keyIdFor: () => "key-rasho" }), null);
});

test("a pause, a hold, a failure or an ending puts the real names back", () => {
  for (const status of ["paused", "waiting", "error", "canceled", "done", "pending", "draft"]) {
    assert.equal(
      held([run({ status: status })], { conv: CONV_A, keyId: "key-rasho" }),
      null,
      status + " must not hold the translation"
    );
  }
});

test("a run whose driver has gone quiet holds nothing", () => {
  const dead = run({ lastProgressAt: NOW - 6 * 60 * 1000 });
  assert.equal(held([dead], { conv: CONV_A, keyId: "key-rasho" }), null);
  // Its heartbeat is the other half of the signal: a step waiting an hour for a
  // long answer is alive, and says so every 20 seconds.
  const beating = held([dead], {
    conv: CONV_A,
    keyId: "key-rasho",
    beats: { r1: NOW - 10000 },
  });
  assert.ok(beating);
  assert.equal(beating.via, "chat");
});

test("a run that has never said anything at all holds nothing", () => {
  const mute = run({ lastProgressAt: null });
  assert.equal(held([mute], { conv: CONV_A, keyId: "key-rasho" }), null);
});

test("the ceiling is the caller's to set", () => {
  const r = run({ lastProgressAt: NOW - 90 * 1000 });
  assert.ok(held([r], { conv: CONV_A, keyId: "key-rasho" }));
  assert.equal(held([r], { conv: CONV_A, keyId: "key-rasho", staleMs: 60 * 1000 }), null);
});

test("one moving run among many is enough", () => {
  const runs = [
    run({ id: "old", status: "done" }),
    run({ id: "other", status: "running", pseudoKeyId: "key-other", chats: {} }),
    run({ id: "live" }),
  ];
  const h = held(runs, { conv: CONV_A, keyId: "key-rasho" });
  assert.ok(h);
  assert.equal(h.runId, "live");
});

test("no runs, no chat, no key: nothing held", () => {
  assert.equal(held([], { conv: CONV_A, keyId: "key-rasho" }), null);
  assert.equal(held(null, { conv: CONV_A, keyId: "key-rasho" }), null);
  assert.equal(held([run()], {}), null);
});

test("a run naming this chat holds it even with no key of its own", () => {
  // The key can be attached to the CHAT through the popup while the run carries
  // none — the danger is the run driving this conversation, not where the key
  // came from.
  const h = held([run({ pseudoKeyId: null })], { conv: CONV_A, keyId: "key-rasho" });
  assert.ok(h);
  assert.equal(h.via, "chat");
});

// ---- names that leave this browser -----------------------------------------
//
// A chat's title is not display: claude.ai stores it, shows it in the sidebar
// and syncs it. A run is named for its matter, so the title is where the real
// case name would walk into Claude past every scrubbed paper.

const TITLE_KEY = {
  name: "pseudonym_key.xlsx",
  warn: [
    { real: "RASHO", fake: "STRANGEWAYS" },
    { real: "Helen Rasho", fake: "Ingrid Strangeways" },
    { real: "Cross River Bank, LLC", fake: "Zenith Holdings, LLC" },
  ],
};

test("nameCleaner swaps the matter's real name for the key's fake", () => {
  const clean = P.nameCleaner(TITLE_KEY);
  assert.equal(clean("8.11.26 Rasho MSJ"), "8.11.26 Strangeways MSJ");
  assert.equal(clean("Helen Rasho — tentative"), "Ingrid Strangeways — tentative");
  assert.equal(
    clean("Cross River Bank, LLC demurrer"),
    "Zenith Holdings, LLC demurrer"
  );
});

test("nameCleaner writes the fake in the case the name was typed in", () => {
  // A matter typed the way a caption reads must not put a caption in a title,
  // and one typed in a sentence must not shout.
  const clean = P.nameCleaner(TITLE_KEY);
  assert.equal(clean("8.11.26 RASHO MSJ"), "8.11.26 STRANGEWAYS MSJ");
  assert.equal(clean("8.11.26 rasho msj"), "8.11.26 strangeways msj");
  assert.equal(clean("Rasho's motion"), "Strangeways's motion");
});

test("nameCleaner leaves alone what the key never heard of", () => {
  // The promise is the key's own reach, and no more: a party the key doesn't
  // carry passes through, which is why the wiring says so out loud.
  const clean = P.nameCleaner(TITLE_KEY);
  assert.equal(clean("8.11.26 Fairbanks MSJ"), "8.11.26 Fairbanks MSJ");
  assert.equal(clean("Motion to Compel Arbitration"), "Motion to Compel Arbitration");
});

test("no key, no swap — and nothing thrown", () => {
  assert.equal(P.nameCleaner(null)("8.11.26 Rasho MSJ"), "8.11.26 Rasho MSJ");
  assert.equal(P.nameCleaner({ warn: [] })("8.11.26 Rasho MSJ"), "8.11.26 Rasho MSJ");
  assert.equal(P.nameCleaner(null)(null), "");
  assert.equal(P.nameCleaner(TITLE_KEY)(undefined), "");
});

test("titlePlan: no key on the matter, and the name goes as typed", () => {
  const p = P.titlePlan({ looked: true, keyId: null, key: false });
  assert.equal(p.mode, "plain");
});

test("titlePlan: the key is here, so the title is cleaned", () => {
  const p = P.titlePlan({ looked: true, keyId: "k1", key: true });
  assert.equal(p.mode, "clean");
});

test("titlePlan: a keyed matter whose key has gone sends NO title", () => {
  // Never the real name as a fallback. The chat is left unnamed and the run
  // says which way it failed.
  const p = P.titlePlan({ looked: true, keyId: "k1", key: false });
  assert.equal(p.mode, "hold");
  assert.match(p.why, /not in the key library/);
});

test("titlePlan: 'couldn't tell' is not 'no key'", () => {
  // A library that wouldn't read says nothing about whether this matter has a
  // key — so the title waits rather than guessing the safe-looking way.
  for (const state of [
    { looked: false, keyId: null, key: false },
    { looked: false, keyId: "k1", key: false },
    {},
    null,
  ]) {
    const p = P.titlePlan(state);
    assert.equal(p.mode, "hold", JSON.stringify(state));
    assert.match(p.why, /would not read/);
  }
});

// ---- the case number: the one value that stops a run ------------------------
//
// A party's name reaching claude.ai is a leak. A case number is the whole case:
// unique, public and searchable, so one of them turns a pseudonymized draft
// back into the matter it came from whatever the names were changed to.

const CASE_NO_KEY = {
  name: "pseudonym_key.xlsx",
  warn: [
    { real: "23STCV12345", fake: "26ABCD00000" },
    { real: "RASHO", fake: "STRANGEWAYS" },
  ],
};

test("caseNumbers reads the modern LASC shape", () => {
  // Two digits of filing year, the location and case-type codes, five digits.
  assert.deepEqual(P.caseNumbers("8.11.26 Rasho MSJ 23STCV12345"), ["23STCV12345"]);
  assert.deepEqual(P.caseNumbers("22SMCV01234 demurrer"), ["22SMCV01234"]);
  assert.deepEqual(P.caseNumbers("24STLC00987, 21GDCV00042"), ["24STLC00987", "21GDCV00042"]);
  assert.deepEqual(P.caseNumbers("23stcv12345"), ["23stcv12345"], "typed in lower case, still one");
});

test("caseNumbers reads the pre-2018 shape too", () => {
  // The court still carries them, and they are as real as the modern ones.
  assert.deepEqual(P.caseNumbers("BC123456 tentative"), ["BC123456"]);
  assert.deepEqual(P.caseNumbers("8.11.26 MSJ (EC098765)"), ["EC098765"]);
});

test("caseNumbers is quiet about everything else a matter name is made of", () => {
  for (const name of [
    "8.11.26 Motion to Compel Arbitration",
    "Rasho v. Strangeways — MSJ",
    "no numbers here 2023 STCV 12345",
    "Tentative ruling — 3× devil's advocate",
    "8.18.26 3:42 PM",
  ]) {
    assert.deepEqual(P.caseNumbers(name), [], name);
  }
  // Not a case number as written: the token is longer than one.
  assert.deepEqual(P.caseNumbers("123STCV123456"), []);
  assert.deepEqual(P.caseNumbers("A23STCV12345"), []);
});

test("the same number twice is one number", () => {
  assert.deepEqual(P.caseNumbers("23STCV12345 and again 23stcv12345"), ["23STCV12345"]);
});

test("covered means the key would actually SWAP it", () => {
  // Not "the rows mention it somewhere": a row reading "Case No. 23STCV12345"
  // doesn't replace the bare number, and the title cleaner wouldn't either.
  assert.deepEqual(P.uncoveredCaseNumbers(CASE_NO_KEY, ["8.11.26 MSJ 23STCV12345"]), []);
  assert.deepEqual(P.uncoveredCaseNumbers(CASE_NO_KEY, ["8.11.26 MSJ 23stcv12345"]), []);
  assert.deepEqual(P.uncoveredCaseNumbers(CASE_NO_KEY, ["8.11.26 MSJ 24STCV99999"]), [
    "24STCV99999",
  ]);
  assert.deepEqual(P.uncoveredCaseNumbers(null, ["8.11.26 MSJ 23STCV12345"]), ["23STCV12345"]);
  const wrapped = { warn: [{ real: "Case No. 23STCV12345", fake: "Case No. 26ABCD00000" }] };
  assert.deepEqual(P.uncoveredCaseNumbers(wrapped, ["8.11.26 MSJ 23STCV12345"]), [
    "23STCV12345",
  ]);
});

test("a name with no case number in it goes out", () => {
  const g = P.caseNumberGate({ names: ["8.11.26 Rasho MSJ", "Drafting"], key: null, looked: true });
  assert.equal(g.ok, true);
  assert.deepEqual(g.numbers, []);
});

test("a case number the key replaces goes out", () => {
  const g = P.caseNumberGate({
    names: ["8.11.26 Rasho MSJ 23STCV12345"],
    key: CASE_NO_KEY,
    looked: true,
  });
  assert.equal(g.ok, true);
});

test("a case number with no key, or a key that doesn't carry it, stops the run", () => {
  const none = P.caseNumberGate({ names: ["23STCV12345 MSJ"], key: null, looked: true });
  assert.equal(none.ok, false);
  assert.deepEqual(none.numbers, ["23STCV12345"]);
  assert.match(none.why, /no pseudonym key is attached/);
  assert.match(none.why, /23STCV12345/);
  // Both remedies are in the message: the run says what to do about it.
  assert.match(none.why, /Load a key that carries that number, or take it out/);

  const wrong = P.caseNumberGate({ names: ["24STCV99999 MSJ"], key: CASE_NO_KEY, looked: true });
  assert.equal(wrong.ok, false);
  assert.match(wrong.why, /does not replace it/);
});

test("only the numbers the key MISSES are named", () => {
  const g = P.caseNumberGate({
    names: ["23STCV12345 and 24STCV99999"],
    key: CASE_NO_KEY,
    looked: true,
  });
  assert.equal(g.ok, false);
  assert.deepEqual(g.numbers, ["24STCV99999"], "the covered one isn't the problem");
  assert.ok(!/23STCV12345/.test(g.why), g.why);
});

test("two missing numbers read as a sentence", () => {
  const g = P.caseNumberGate({ names: ["23STCV11111 / 23STCV22222"], key: null, looked: true });
  assert.match(g.why, /23STCV11111 and 23STCV22222/);
});

test("a key library that wouldn't read stops the run too", () => {
  // "Couldn't tell" is not "the key carries it" — the whole point of the gate
  // is that nothing goes out on an assumption.
  const g = P.caseNumberGate({ names: ["23STCV12345 MSJ"], key: null, looked: false });
  assert.equal(g.ok, false);
  assert.match(g.why, /would not read/);
  // And with no case number to protect, an unreadable library stops nothing.
  assert.equal(P.caseNumberGate({ names: ["8.11.26 MSJ"], key: null, looked: false }).ok, true);
});

test("the gate reads every name that can reach a title, not just the run's", () => {
  const g = P.caseNumberGate({
    names: ["8.11.26 MSJ", "Tentative ruling", "23STCV12345 depo (B)"],
    key: null,
    looked: true,
  });
  assert.equal(g.ok, false);
  assert.deepEqual(g.numbers, ["23STCV12345"]);
});

test("no names at all is not a reason to stop", () => {
  assert.equal(P.caseNumberGate({ names: [], key: null, looked: true }).ok, true);
  assert.equal(P.caseNumberGate({}).ok, true);
  assert.equal(P.caseNumberGate(null).ok, true);
});

// ---- what a key is called --------------------------------------------------
//
// Every case's key file is named pseudonym_key.xlsx, so the filename can never
// be the label. The case FOLDER it was picked from is the best answer — it is
// the matter's own name in the operator's own filing, and it is what the run is
// named after too — and the case hint is the answer where no folder named it.

test("keyTitle leads with the case folder where there is one", () => {
  assert.equal(
    P.keyTitle({ folder: "23STCV12345 Smith v. Jones", hint: "SMITH", name: "pseudonym_key.xlsx" }),
    "23STCV12345 Smith v. Jones",
    "the folder is the matter's own name — it beats both"
  );
});

test("keyTitle falls back the way the popup always did", () => {
  assert.equal(
    P.keyTitle({ hint: "ZACHARY CODERRE", name: "pseudonym_key.xlsx" }),
    "ZACHARY CODERRE — pseudonym_key.xlsx"
  );
  assert.equal(P.keyTitle({ hint: "ZACHARY CODERRE" }), "ZACHARY CODERRE");
  assert.equal(P.keyTitle({ name: "pseudonym_key.xlsx" }), "pseudonym_key.xlsx");
  assert.equal(P.keyTitle({}), "pseudonym key");
  assert.equal(P.keyTitle(null), "pseudonym key");
  assert.equal(P.keyTitle({ folder: "   " }), "pseudonym key", "blank is not a name");
});

test("keyLabel adds the size, and counts one row as one", () => {
  assert.equal(P.keyLabel({ folder: "23STCV12345 Smith", rows: 214 }), "23STCV12345 Smith · 214 rows");
  assert.equal(P.keyLabel({ folder: "A", rows: 1 }), "A · 1 row");
  assert.equal(P.keyLabel({ folder: "A" }), "A · 0 rows");
});

test("a refreshed key keeps the folder that named it", () => {
  // A key only ever grows, and it is re-loaded from the popup all the time —
  // where the file cannot say which case folder it came out of.
  const prev = { folder: "23STCV12345 Smith v. Jones", rows: 200 };
  const next = { rows: 214 };
  const merged = P.keepKeyFacts(prev, next);
  assert.equal(merged.folder, "23STCV12345 Smith v. Jones");
  assert.equal(merged.rows, 214, "the rows are the new file's");
  assert.notEqual(merged, next, "and the caller's object isn't mutated");
});

test("the same key picked from a different folder takes the new one", () => {
  const merged = P.keepKeyFacts({ folder: "old name" }, { folder: "23STCV12345 Smith", rows: 3 });
  assert.equal(merged.folder, "23STCV12345 Smith");
});

test("with no folder anywhere, nothing is invented", () => {
  const next = { rows: 5, hint: "SMITH" };
  assert.equal(P.keepKeyFacts(null, next), next);
  assert.equal(P.keepKeyFacts({ hint: "SMITH" }, next), next);
  assert.equal(P.keepKeyFacts({}, null), null);
});

// ---- the title, coming back the other way ----------------------------------
//
// The stored title stays the fake. What the OPERATOR reads is translated, and
// a page shows many chats' titles at once — so the question each one asks is
// "whose case is this title", and the wrong answer is worse than no answer.

const RASHO = P.parseKey(
  [
    sheet("Key", [
      HEADERS,
      ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "", 12],
      ["person-token", "Rasho", "Strangeways", "", "", "", 30],
      ["case-number", "23STCV12345", "19ABCD98765", "", "", "", 4],
    ]),
  ],
  "pseudonym_key.xlsx"
);

const FAIRBANKS = P.parseKey(
  [
    sheet("Key", [
      HEADERS,
      ["person", "Dana Fairbanks", "Petra Quenby", "", "", "", 9],
      ["entity", "Bay", "Park", "", "", "", 2],
    ]),
  ],
  "pseudonym_key.xlsx"
);

const TITLE_ENTRIES = [
  { id: "key-rasho", compiled: P.compile(RASHO) },
  { id: "key-fairbanks", compiled: P.compile(FAIRBANKS) },
];

test("docTitleParts splits the chat's name from claude.ai's own tail", () => {
  assert.deepStrictEqual(P.docTitleParts("8.11.26 Strangeways MSJ - Claude"), {
    name: "8.11.26 Strangeways MSJ",
    tail: " - Claude",
  });
  assert.deepStrictEqual(P.docTitleParts("Strangeways — Claude"), {
    name: "Strangeways",
    tail: " — Claude",
  });
  assert.deepStrictEqual(P.docTitleParts("Claude"), { name: "Claude", tail: "" });
  assert.deepStrictEqual(P.docTitleParts(""), { name: "", tail: "" });
  assert.deepStrictEqual(P.docTitleParts(null), { name: "", tail: "" });
});

test("docTitleParts leaves a dash inside the chat's own name alone", () => {
  assert.deepStrictEqual(P.docTitleParts("MSJ - reply due - Claude"), {
    name: "MSJ - reply due",
    tail: " - Claude",
  });
});

test("matchedValues reports what a matcher actually caught, in order", () => {
  const c = P.compile(RASHO);
  assert.deepStrictEqual(P.matchedValues(c, "8.11.26 Strangeways MSJ — 19ABCD98765"), [
    "Strangeways",
    "19ABCD98765",
  ]);
  assert.deepStrictEqual(P.matchedValues(c, "Motion to compel"), []);
  assert.deepStrictEqual(P.matchedValues(null, "Strangeways"), []);
});

test("a distinctive fake is a name or a number, not an ordinary short word", () => {
  assert.ok(P.isDistinctiveFake("Strangeways"));
  assert.ok(P.isDistinctiveFake("Ingrid Strangeways"), "a full name");
  assert.ok(P.isDistinctiveFake("19ABCD98765"), "a case number");
  assert.ok(P.isDistinctiveFake("Deverell5"));
  assert.ok(P.isDistinctiveFake("Quenby"));
  assert.ok(!P.isDistinctiveFake("Park"), "a short ordinary word proves nothing");
  assert.ok(!P.isDistinctiveFake("Alder"), "nor a five-letter one");
  assert.ok(!P.isDistinctiveFake("and"));
  assert.ok(!P.isDistinctiveFake(""));
});

test("several of one key's fakes claim a title the short ones couldn't alone", () => {
  assert.ok(P.claimsTitle(["Park", "Bay"]), "two of the same key's names is a caption");
  assert.ok(!P.claimsTitle(["Park", "park"]), "the same word twice is still one word");
  assert.ok(!P.claimsTitle(["Park"]));
  assert.ok(!P.claimsTitle([]));
});

test("pickTitleKey answers the one key that claims an unattached title", () => {
  const hit = P.pickTitleKey(TITLE_ENTRIES, "8.11.26 Strangeways MSJ");
  assert.ok(hit);
  assert.equal(hit.id, "key-rasho");
  assert.equal(hit.text, "8.11.26 Rasho MSJ");
  assert.equal(hit.count, 1);
});

test("pickTitleKey brings the case NUMBER back with the name", () => {
  const hit = P.pickTitleKey(TITLE_ENTRIES, "19ABCD98765 Ingrid Strangeways MSJ");
  assert.ok(hit);
  assert.equal(hit.text, "23STCV12345 Helen Rasho MSJ");
});

test("a title no key claims keeps the fake", () => {
  assert.equal(P.pickTitleKey(TITLE_ENTRIES, "Motion to compel arbitration"), null);
  assert.equal(P.pickTitleKey(TITLE_ENTRIES, "   "), null);
  assert.equal(P.pickTitleKey([], "8.11.26 Strangeways MSJ"), null);
  assert.equal(P.pickTitleKey(null, "8.11.26 Strangeways MSJ"), null);
});

test("a coincidence on an ordinary word is not a claim", () => {
  // "Park" is a real key row in the Fairbanks matter, and also a word another
  // case's chat can be called. A wrong case name over a chat is worse than the
  // fake, so the short ordinary word does not claim the title.
  assert.equal(P.pickTitleKey(TITLE_ENTRIES, "Park frontage dispute"), null);
});

test("two keys with two answers is an ambiguity, and neither gets it", () => {
  const twin = P.parseKey(
    [sheet("Key", [HEADERS, ["person", "Marta Quill", "Strangeways", "", "", "", 3]])],
    "pseudonym_key.xlsx"
  );
  const entries = TITLE_ENTRIES.concat([{ id: "key-twin", compiled: P.compile(twin) }]);
  assert.equal(P.pickTitleKey(entries, "8.11.26 Strangeways MSJ"), null);
});

test("two keys agreeing on the answer is not an ambiguity", () => {
  // The same case's key loaded twice under two library ids says the same thing
  // both times, and a title that reads the same either way is not a coin flip.
  const entries = TITLE_ENTRIES.concat([{ id: "key-copy", compiled: P.compile(RASHO) }]);
  const hit = P.pickTitleKey(entries, "8.11.26 Strangeways MSJ");
  assert.ok(hit);
  assert.equal(hit.text, "8.11.26 Rasho MSJ");
});

test("an ATTACHED chat's title uses that chat's key, whatever the library says", () => {
  const got = P.titleKeyFor({
    attachedId: "key-fairbanks",
    entries: TITLE_ENTRIES,
    text: "8.11.26 Strangeways MSJ",
  });
  assert.deepStrictEqual(got, { id: "key-fairbanks", via: "attached" });
});

test("with nothing attached, the library's one claimant answers", () => {
  assert.deepStrictEqual(
    P.titleKeyFor({ entries: TITLE_ENTRIES, text: "Ingrid Strangeways — tentative" }),
    { id: "key-rasho", via: "match" }
  );
  assert.equal(P.titleKeyFor({ entries: TITLE_ENTRIES, text: "Weekly calendar" }), null);
  assert.equal(P.titleKeyFor(), null);
});

// ---- a copy that carries the real names ------------------------------------

test("a copy carrying real values says which, and says not to paste it back", () => {
  const got = P.copyWarning(
    [
      { real: "Zachary Coderre", fake: "John Doe" },
      { real: "Helen Rasho", fake: "Ingrid Strangeways" },
    ],
    { caseName: "23STCV12345 Coderre v. Rasho" }
  );
  assert.match(got.head, /REAL names/);
  assert.deepEqual(got.names.map((n) => n.real), ["Zachary Coderre", "Helen Rasho"]);
  assert.equal(got.more, 0);
  // The case, so two tabs on two matters are not one warning.
  assert.match(got.body, /23STCV12345 Coderre v\. Rasho/);
  // The whole point: which direction this is safe in.
  assert.match(got.body, /minute order/);
  assert.match(got.body, /do not\s+paste this back into Claude/i);
});

test("a copy carrying nothing of the key's says nothing at all", () => {
  assert.equal(P.copyWarning([], {}), null);
  assert.equal(P.copyWarning(null, {}), null);
  // A row with no real value is not a real value.
  assert.equal(P.copyWarning([{ real: "  ", fake: "Doe" }], {}), null);
});

test("the same name twice is one name, and the rest are counted", () => {
  const many = [];
  for (let i = 0; i < 9; i++) many.push({ real: "Real " + i, fake: "Fake " + i });
  many.push({ real: "REAL 0", fake: "Fake 0" }); // the same party, shouted
  const got = P.copyWarning(many, {});
  assert.equal(got.names.length, P.COPY_WARN_MAX);
  assert.equal(got.more, 9 - P.COPY_WARN_MAX);
  // No case name known: the sentence still reads.
  assert.match(got.body, /^The clipboard holds what this tab was showing you —/);
});

// ---- which keys a picker offers --------------------------------------------

const libOf = (...rows) => {
  const out = {};
  for (const [id, folder, savedAt] of rows)
    out[id] = { name: "pseudonym_key.xlsx", folder: folder, rows: 1, pairs: [], warn: [], savedAt: savedAt };
  return out;
};

test("a picker offers the three most recent keys, newest first", () => {
  const lib = libOf(
    ["a", "20STCV00001 A v. Z", 1],
    ["b", "21STCV00002 B v. Z", 2],
    ["c", "22STCV00003 C v. Z", 3],
    ["d", "23STCV00004 D v. Z", 4],
    ["e", "24STCV00005 E v. Z", 5]
  );
  assert.equal(P.RECENT_KEYS, 3);
  assert.deepEqual(P.recentKeys(lib), ["e", "d", "c"]);
  assert.equal(P.hiddenKeyCount(lib, P.recentKeys(lib)), 2);
  // A library smaller than the cap is offered whole, and nothing is hidden.
  const small = libOf(["a", "A", 1], ["b", "B", 2]);
  assert.deepEqual(P.recentKeys(small), ["b", "a"]);
  assert.equal(P.hiddenKeyCount(small, P.recentKeys(small)), 0);
});

test("the key already chosen is always offered, however old", () => {
  const lib = libOf(
    ["a", "A", 1],
    ["b", "B", 2],
    ["c", "C", 3],
    ["d", "D", 4],
    ["e", "E", 5]
  );
  // A select that cannot represent its own current value does not look wrong,
  // it silently reports a different one the moment anything reads it back.
  const got = P.recentKeys(lib, { keep: "a" });
  assert.ok(got.includes("a"));
  assert.equal(got.length, P.RECENT_KEYS, "and the list stays the length it promises");
  assert.deepEqual(got, ["e", "d", "a"]);
  // One that is already recent is not added twice.
  assert.deepEqual(P.recentKeys(lib, { keep: "e" }), ["e", "d", "c"]);
  // One that is not in the library at all claims nothing.
  assert.deepEqual(P.recentKeys(lib, { keep: "gone" }), ["e", "d", "c"]);
});

test("keys stored before savedAt existed sort last, in a stable order", () => {
  const lib = libOf(["z", "Zeta", 0], ["m", "Mu", 0], ["new", "Nu", 99]);
  const got = P.recentKeys(lib);
  assert.equal(got[0], "new");
  // Alphabetical among themselves, so the list does not shuffle between
  // renders — a picker whose order moves under the cursor is its own bug.
  assert.deepEqual(got.slice(1), ["m", "z"]);
  assert.deepEqual(P.recentKeys(lib), got);
});

test("an empty library offers nothing and hides nothing", () => {
  assert.deepEqual(P.recentKeys({}), []);
  assert.deepEqual(P.recentKeys(null), []);
  assert.equal(P.hiddenKeyCount({}, []), 0);
  assert.equal(P.hiddenKeyCount(null, null), 0);
});

// ---- which addresses can hold a key ----------------------------------------

const AT = (path) => "https://claude.ai" + path;

test("only a conversation's address can hold a key", () => {
  assert.equal(
    P.conversationFromUrl(AT("/chat/11111111-2222-3333-4444-555555555555")),
    "11111111-2222-3333-4444-555555555555"
  );
  assert.equal(
    P.conversationFromUrl(AT("/cowork/cse_011f5HCzaWWJ2hm19v6NuQmN")),
    "/cowork/cse_011f5HCzaWWJ2hm19v6NuQmN"
  );
  // The whole of the bug: a key attached to one of these is a key attached to
  // every page of that shape, so the next matter's blank composer comes up
  // wearing the last one's names.
  for (const path of ["/new", "/", "/cowork", "/recents", "/projects", "/chats", "/code/abc"])
    assert.equal(P.conversationFromUrl(AT(path)), "", path);
  // A PROJECT page carries a uuid that makes it look exactly like a chat's.
  // The path is what tells them apart, and only this function can see it.
  assert.equal(P.conversationFromUrl(AT("/project/11111111-2222-3333-4444-555555555555")), "");
  // And it answers in conversationKeyFromUrl's spelling, so what comes back is
  // a key into the same maps.
  const chat = AT("/chat/11111111-2222-3333-4444-555555555555");
  assert.equal(P.conversationFromUrl(chat), P.conversationKeyFromUrl(chat));
});

test("a stored key that is plainly a PAGE is not a conversation", () => {
  assert.equal(P.isConversationKey("11111111-2222-3333-4444-555555555555"), true);
  assert.equal(P.isConversationKey("/cowork/cse_011f5HCzaWWJ2hm19v6NuQmN"), true);
  assert.equal(P.isConversationKey("cse_011f5HCzaWWJ2hm19v6NuQmN"), true);
  for (const bad of ["/new", "/", "/cowork", "/recents", "/projects", "", null])
    assert.equal(P.isConversationKey(bad), false, String(bad));
});

// ---- what lights the key button and the fakes toggle ------------------------

test("a key merely AVAILABLE lights nothing", () => {
  // The bug: on a blank composer — a page with no conversation to attach a key
  // to — both buttons were lit and naming a case, because the master key
  // stands by on every page in the browser. The panel one click away said
  // "this page is not a conversation." Both were true; together they were a
  // contradiction, and the button is the half people read.
  assert.equal(P.keyInPlay({ attached: false, names: 0, titles: 0 }), false);
  assert.equal(P.keyInPlay({}), false);
  assert.equal(P.keyInPlay(null), false);
});

test("an attachment lights it, matched or not", () => {
  // A key attached to this conversation is a fact about the CHAT, not about
  // what happens to be rendered in it.
  assert.equal(P.keyInPlay({ attached: true, names: 0, titles: 0 }), true);
});

test("real names on screen light it, attached or not", () => {
  assert.equal(P.keyInPlay({ attached: false, names: 4, titles: 0 }), true);
  assert.equal(P.keyInPlay({ attached: false, names: 0, titles: 2 }), true, "the chat names in a list count");
});

test("a peek and a run's hold keep the switch on screen", () => {
  // Both are states you get OUT of with that button; a switch that vanishes
  // while the thing it switches is still on is worse than one that stays.
  assert.equal(P.keyInPlay({ attached: false, names: 0, titles: 0, paused: true }), true);
  assert.equal(P.keyInPlay({ attached: false, names: 0, titles: 0, held: true }), true);
});

// ---- what a hand-off can read off the page ---------------------------------
//
// The page-wide title pass (pseudo-view.js, sweepLoose) keeps translating
// through a run's hold, because a chat's name in Recents or a project's page
// is drawn in a shape the targeted pass cannot prove and would otherwise sit
// in the fake for the length of the run. The only thing making that safe is
// the prune: the pass must never walk into a RENDERED TURN, because a turn is
// what a run's hand-off falls back to reading. So the two lists have to be one
// list, and this is where they are held together.

// The quoted strings out of one literal — an array of selectors, or a string
// built by concatenation. Selectors carry brackets and quotes of their own, so
// they are read as STRING LITERALS rather than split on punctuation.
function quotedStrings(literal) {
  const out = [];
  const rx = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g;
  let m;
  while ((m = rx.exec(literal))) {
    for (const part of String(m[1] != null ? m[1] : m[2]).split(",")) {
      const s = part.trim();
      if (s) out.push(s);
    }
  }
  return out;
}

function literalAfter(source, decl, open, close, where) {
  const at = source.indexOf(decl);
  assert.ok(at !== -1, decl + " is not there any more in " + where);
  const from = source.indexOf(open, at);
  assert.ok(from !== -1, decl + " is not a literal any more in " + where);
  const to = source.indexOf(close, from);
  assert.ok(to !== -1, decl + " is not a literal any more in " + where);
  return source.slice(from, to);
}

function turnSelectorsIn(source, name) {
  return quotedStrings(
    literalAfter(source, "const " + name + " = [", "[", "];", "workflow-run.js")
  );
}

test("the turn prune covers every shape a run reads a turn out of", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "workflow-run.js"), "utf8");
  const run = turnSelectorsIn(src, "ASSISTANT_SELECTORS").concat(
    turnSelectorsIn(src, "HUMAN_SELECTORS")
  );
  assert.ok(run.length >= 6, "read the cascades, not an empty match");
  const covered = P.turnSelector().split(",");
  for (const sel of run)
    assert.ok(
      covered.indexOf(sel) !== -1,
      "workflow-run.js can find a turn by " +
        sel +
        " and the display translation would not prune it — add it to " +
        "ASSISTANT_TURN_SELECTORS / HUMAN_TURN_SELECTORS in src/pseudo.js"
    );
});

test("the turn prune is a selector the page can be asked for", () => {
  // Joined, not concatenated: a prune built by gluing two lists together
  // without the comma matches nothing at all, and matching nothing is exactly
  // the failure that has no symptom until a real name has already travelled.
  const sel = P.turnSelector();
  assert.equal(
    sel.split(",").length,
    P.ASSISTANT_TURN_SELECTORS.length + P.HUMAN_TURN_SELECTORS.length
  );
  for (const s of sel.split(",")) assert.ok(s.trim().length > 1);
});

test("the message sweep's own shapes are all pruned", () => {
  // MSG_SEL in pseudo-view.js is what the MESSAGE sweep translates. Every one
  // of those has to be in here too, or the page-wide pass would translate a
  // turn the message sweep had just stood down for the run.
  const fs = require("node:fs");
  const path = require("node:path");
  const view = fs.readFileSync(path.join(__dirname, "..", "src", "pseudo-view.js"), "utf8");
  const msg = quotedStrings(literalAfter(view, "const MSG_SEL =", "=", ";", "pseudo-view.js"));
  assert.ok(msg.length >= 5, "read MSG_SEL, not an empty match");
  const covered = P.turnSelector().split(",");
  for (const sel of msg) assert.ok(covered.indexOf(sel) !== -1, sel + " is not pruned");
});

// ---- the key-upload guard's release ------------------------------------------
//
// "Upload anyway" used to be one re-dispatched change event on claude.ai's
// file input, unconfirmed — and claude.ai ignored it, so the override the
// operator pressed uploaded nothing and said nothing. The release now goes
// through the composer's attach ladder; these are the two decisions in it.

test("releaseNext: a dead input drops, a confirmed one is done", () => {
  assert.equal(P.releaseNext({ ok: true, uploads: 1, chips: 1 }), "done");
  assert.equal(P.releaseNext({ ok: true }), "done");
  // Nothing took at all — no confirmation, no chip: the other door.
  assert.equal(P.releaseNext({ ok: false, uploads: 0, chips: 0 }), "drop");
  assert.equal(P.releaseNext({ ok: false }), "drop");
  assert.equal(P.releaseNext(null), "drop");
});

test("releaseNext: a partial landing stops rather than doubling up", () => {
  // The input took SOMETHING. A drop on top would attach those files twice,
  // so the ladder stops and the note says what was seen.
  assert.equal(P.releaseNext({ ok: false, uploads: 1, chips: 0 }), "stop");
  assert.equal(P.releaseNext({ ok: false, uploads: 0, chips: 2 }), "stop");
  assert.equal(P.releaseNext({ ok: false, uploads: "1", chips: -3 }), "stop");
});

test("releaseNote: silent when it landed, loud and specific when it did not", () => {
  assert.equal(P.releaseNote(["pseudonym_key.xlsx"], "the file input", { ok: true }, 1, ""), "");
  const dead = P.releaseNote(
    ["pseudonym_key.xlsx"],
    "the file input, then a drop",
    { ok: false, uploads: 0, chips: 0 },
    1,
    ""
  );
  assert.match(dead, /Upload anyway was pressed for pseudonym_key\.xlsx/);
  assert.match(dead, /never confirmed 1 file landing/);
  assert.match(dead, /tried the file input, then a drop/);
  assert.match(dead, /0 upload confirmations and 0 new attachment chips/);
  assert.match(dead, /Drag the file onto the composer to try again/);
  assert.ok(!/Some of it may be attached/.test(dead));
});

test("releaseNoticeShown: no on-screen notice for a batch carrying a PDF", () => {
  assert.equal(P.releaseNoticeShown(["pseudonym_key.xlsx"]), true);
  assert.equal(P.releaseNoticeShown(["Motion.PDF"]), false);
  assert.equal(P.releaseNoticeShown(["key.xlsx", "a.pdf"]), false);
  assert.equal(P.releaseNoticeShown([]), true);
});

test("releaseNote: a partial landing says to look before sending", () => {
  const part = P.releaseNote(["a.xlsx", "b.pdf"], "the file input", { ok: false, uploads: 1, chips: 1 }, 2, "");
  assert.match(part, /a\.xlsx, b\.pdf/);
  assert.match(part, /2 files landing/);
  assert.match(part, /1 upload confirmation and 1 new attachment chip seen/);
  assert.match(part, /Some of it may be attached and the rest not/);
});

test("releaseNote: a driver's own evidence is said as it worded it, and a caveat rides along", () => {
  // Cowork's driver words what it saw; the counts must not be invented for it.
  const cw = P.releaseNote(["pseudonym_key.xlsx"], "file input, then drop", { ok: false, why: "expected 1 attachment(s); saw 0 upload confirmation(s), 0 chip(s), 0 filename(s)" }, 1, "");
  assert.match(cw, /saw 0 upload confirmation\(s\), 0 chip\(s\), 0 filename\(s\)/);
  assert.ok(!/new attachment chip/.test(cw));
  const caveat = P.releaseNote([], "", { ok: false }, 0, "This is Chat's evidence.");
  assert.match(caveat, /pressed for the file, but/);
  assert.match(caveat, /1 file landing/);
  assert.ok(/This is Chat's evidence\.$/.test(caveat), caveat);
});

test("releaseNote: a file handed back to the input it was picked on is not sent to the composer", () => {
  // A project's own upload is not the chat composer. Telling somebody to drag
  // that file onto the composer would attach a project's paper to a chat.
  const there = P.releaseNote(
    ["brief.pdf"],
    "",
    { ok: false, uploads: 0, chips: 0 },
    1,
    "",
    "the file input it was picked on"
  );
  assert.match(there, /never confirmed 1 file landing through the file input it was picked on \(0 upload confirmations/);
  assert.match(there, /Look where you picked it from/);
  assert.ok(!/composer/.test(there), there);
  // And the composer's own wording is untouched without it.
  assert.match(P.releaseNote(["a.pdf"], "the file input", { ok: false }, 1, ""), /landing on the composer/);
  assert.equal(P.releaseNote(["a.pdf"], "x", { ok: true }, 1, "", "the file input it was picked on"), "");
});

test("the release's clocks: a short look at the input, a deadline that scales", () => {
  assert.ok(P.RELEASE_INPUT_WATCH_MS >= 8000 && P.RELEASE_INPUT_WATCH_MS <= 30000);
  assert.equal(P.releaseDeadline(1), 120000);
  assert.equal(P.releaseDeadline(20), 300000);
  assert.equal(P.releaseDeadline(0), 120000);
});

// ---- the draft banner's Accept and close ---------------------------------------

function warnKey() {
  return {
    warn: [
      { real: "Helen Rasho", fake: "Mara Quenby" },
      { real: "Rasho", fake: "Quenby" },
      { real: "Cross River Bank", fake: "Elm Street Bank" },
    ],
  };
}

test("draftSpans: every occurrence, in order, with translate's own replacement", () => {
  const c = P.compileReals(warnKey());
  const spans = P.draftSpans(c, "Rasho said RASHO's case is Helen Rasho's; Cross River Bank agreed.");
  assert.deepStrictEqual(
    spans.map((s) => [s.start, s.end, s.matched, s.replacement]),
    [
      [0, 5, "Rasho", "Quenby"],
      [11, 18, "RASHO's", "QUENBY'S"],
      [27, 40, "Helen Rasho's", "Mara Quenby's"],
      [42, 58, "Cross River Bank", "Elm Street Bank"],
    ]
  );
  // The text the spans index is the text handed in: slicing gives the match.
  const text = "Rasho said RASHO's case is Helen Rasho's; Cross River Bank agreed.";
  for (const s of spans) assert.equal(text.slice(s.start, s.end), s.matched);
});

test("draftSpans: one value's Accept touches only that value", () => {
  const c = P.compileReals(warnKey());
  const text = "Rasho and Helen Rasho and rasho.";
  const only = P.draftSpans(c, text, "RASHO");
  assert.deepStrictEqual(only.map((s) => s.matched), ["Rasho", "rasho"]);
  const whole = P.draftSpans(c, text, "Helen Rasho");
  assert.deepStrictEqual(whole.map((s) => s.matched), ["Helen Rasho"]);
  assert.deepStrictEqual(P.draftSpans(c, text, "Strangeways"), []);
  assert.deepStrictEqual(P.draftSpans(c, "", "Rasho"), []);
  assert.deepStrictEqual(P.draftSpans(null, text, "Rasho"), []);
});

test("draftWarnSig: the same names are the same warning, whatever the order or case", () => {
  const a = P.draftWarnSig([{ real: "Rasho" }, { real: "Cross River Bank" }]);
  const b = P.draftWarnSig([{ real: "cross river bank" }, { real: "RASHO" }]);
  assert.equal(a, b);
  assert.ok(a.length > 0);
  // A different name is a different warning — the closed banner comes back.
  assert.notEqual(a, P.draftWarnSig([{ real: "Rasho" }, { real: "Cross River Bank" }, { real: "Helen Rasho" }]));
  assert.notEqual(a, P.draftWarnSig([{ real: "Rasho" }]));
  assert.equal(P.draftWarnSig([]), "");
  assert.equal(P.draftWarnSig(null), "");
});

// ---- the send gate ---------------------------------------------------------

const HIT = { real: "Helen Rasho", fake: "Ingrid Strangeways" };
const HIT2 = { real: "Cross River Bank", fake: "Pelham Savings" };

test("sendHold: a real value in the draft stops the send, and says which", () => {
  const v = P.sendHold({ hits: [HIT] });
  assert.equal(v.hold, true);
  assert.equal(v.sig, P.draftWarnSig([HIT]));
  assert.deepStrictEqual(v.names, ["Helen Rasho"]);
  assert.ok(/Helen Rasho/.test(v.note));
  assert.ok(v.head.length > 0);
  // The two ways out are both named: an operator whose Enter did nothing must
  // not have to guess which button lets it go.
  assert.ok(/Accept/.test(v.note));
  assert.ok(/✕/.test(v.note));
  assert.ok(/does not send/.test(v.note));
});

test("sendHold: a clean draft, and a Lexis or Westlaw report, send freely", () => {
  assert.equal(P.sendHold({ hits: [] }).hold, false);
  assert.equal(P.sendHold({}).hold, false);
  assert.equal(P.sendHold(null).hold, false);
  // Published law out of Lexis+ or Westlaw is declared safe, and the banner
  // already stands down for it.
  assert.equal(P.sendHold({ hits: [HIT], report: true }).hold, false);
});

test("sendHold: closing the warning for these values releases the send", () => {
  const sig = P.draftWarnSig([HIT, HIT2]);
  assert.equal(P.sendHold({ hits: [HIT, HIT2], dismissed: sig }).hold, false);
  // Order-blind, like the banner's own closing.
  assert.equal(P.sendHold({ hits: [HIT2, HIT], dismissed: sig }).hold, false);
  // A closing for one set is not a closing for another: a name typed after the
  // ✕ holds the send again.
  assert.equal(P.sendHold({ hits: [HIT, HIT2], dismissed: P.draftWarnSig([HIT]) }).hold, true);
  assert.equal(P.sendHold({ hits: [HIT], dismissed: sig }).hold, true);
  // An empty dismissal never frees anything, even for an empty signature.
  assert.equal(P.sendHold({ hits: [HIT], dismissed: "" }).hold, true);
});

test("sendHold: the extension's own sends are not the operator's keystrokes", () => {
  assert.equal(P.sendHold({ hits: [HIT], trusted: false }).hold, false);
  assert.equal(P.sendHold({ hits: [HIT], trusted: true }).hold, true);
  // Absent is the human case: the gate is wired to real events.
  assert.equal(P.sendHold({ hits: [HIT] }).hold, true);
});

test("sendHoldNote: one name is named, several are counted", () => {
  assert.ok(/“Helen Rasho” is a real value/.test(P.sendHoldNote([HIT])));
  const many = P.sendHoldNote([HIT, HIT2]);
  assert.ok(/2 real values/.test(many));
  assert.ok(/the fakes/.test(many));
  // Rows with no real value never make it into the count.
  assert.ok(/“Helen Rasho”/.test(P.sendHoldNote([HIT, { fake: "x" }, null])));
});

// ---- a paste, read before claude.ai takes it --------------------------------
//
// claude.ai turns a long paste into an attachment, and from then on the draft
// warning and the send gate — which read the editor — never see it. So the
// paste itself is read, before claude.ai decides its shape.

test("pasteHold: a person's paste carrying a real value is asked about, whatever its length", () => {
  const v = P.pasteHold({ hits: [HIT], trusted: true });
  assert.equal(v.hold, true);
  assert.deepStrictEqual(v.hits, [HIT]);
  // Absent is the human case, as with the gate.
  assert.equal(P.pasteHold({ hits: [HIT, HIT2] }).hold, true);
});

test("pasteHold: nothing to ask about lets the paste straight through", () => {
  assert.equal(P.pasteHold({ hits: [] }).hold, false);
  assert.equal(P.pasteHold({}).hold, false);
  assert.equal(P.pasteHold(null).hold, false);
  // Rows with no real value are not hits.
  assert.equal(P.pasteHold({ hits: [{ fake: "x" }, null] }).hold, false);
});

test("pasteHold: the extension's own pastes, files, Lexis or Westlaw reports and an answered paste are never held", () => {
  // Its own hand-back is a dispatched paste; holding it would ask forever.
  assert.equal(P.pasteHold({ hits: [HIT], trusted: false }).hold, false);
  // A file paste is the upload guard's to judge.
  assert.equal(P.pasteHold({ hits: [HIT], files: true }).hold, false);
  // Published law out of Lexis+ or Westlaw is declared safe, here as in the draft.
  assert.equal(P.pasteHold({ hits: [HIT], report: true }).hold, false);
  // Paste as is that claude.ai didn't take back: the operator already answered.
  assert.equal(P.pasteHold({ hits: [HIT], allowed: true }).hold, false);
});

test("pasteHold: with the draft showing real names the paste is held but never asked about", () => {
  const v = P.pasteHold({ hits: [HIT], trusted: true, autoSwap: true });
  assert.equal(v.hold, true); // still held: claude.ai could make it an attachment
  assert.equal(v.ask, false); // typed into the draft, marked, faked at the send
  assert.equal(P.pasteHold({ hits: [HIT], trusted: true }).ask, true);
  // The same pastes go straight through either way.
  assert.equal(P.pasteHold({ hits: [], autoSwap: true }).hold, false);
  assert.equal(P.pasteHold({ hits: [HIT], report: true, autoSwap: true }).hold, false);
  assert.equal(P.pasteHold({ hits: [HIT], files: true, autoSwap: true }).hold, false);
});

test("cleanPaste: the key run forward, offered only when nothing real is left", () => {
  const key = warnKey();
  const text = "Helen Rasho banked at Cross River Bank. RASHO's account.";
  const c = P.cleanPaste(P.compileForward(key), P.compileReals(key), text);
  assert.equal(c.text, "Mara Quenby banked at Elm Street Bank. QUENBY'S account.");
  assert.equal(c.ok, true);
  assert.deepStrictEqual(c.left, []);
  assert.equal(c.count, 3);
  // The same translation the key panel's cleaner makes.
  assert.equal(c.text, P.translate(P.compileForward(key), text).text);
});

test("cleanPaste: no forward map, or a real value still standing, is no cleaned version", () => {
  const key = warnKey();
  const none = P.cleanPaste(null, P.compileReals(key), "Helen Rasho");
  assert.equal(none.ok, false);
  assert.equal(none.text, "Helen Rasho");
  assert.deepStrictEqual(none.left.map((h) => h.real), ["Helen Rasho"]);
  // A forward map that knows less than the warning does leaves a real name
  // behind — and a paste half-cleaned is not "with the fakes".
  const partial = P.cleanPaste(
    P.compileForward({ warn: [{ real: "Rasho", fake: "Quenby" }] }),
    P.compileReals(key),
    "Rasho at Cross River Bank"
  );
  assert.equal(partial.ok, false);
  assert.deepStrictEqual(partial.left.map((h) => h.real), ["Cross River Bank"]);
  // Nothing swapped is nothing to offer either.
  assert.equal(P.cleanPaste(P.compileForward(key), P.compileReals(key), "no names here").ok, false);
});

test("pasteNote: names one value, counts several, and says why it is asked at the paste", () => {
  const one = P.pasteNote([HIT], { canClean: true });
  assert.equal(one.head, P.PASTE_HEAD);
  assert.match(one.body, /“Helen Rasho”, a real value/);
  assert.match(one.body, /attachment, where the draft warning cannot see it/);
  assert.match(one.body, /Paste with the fakes swaps it/);
  assert.equal(one.clean, "Paste with the fakes");
  assert.equal(one.asIs, "Paste as is");
  assert.equal(one.cancel, "Don't paste");
  const many = P.pasteNote([HIT, HIT2], { canClean: true });
  assert.match(many.body, /2 real values/);
  assert.match(many.body, /swaps them/);
});

test("pasteNote: says why there is no cleaned version when there isn't one", () => {
  const master = P.pasteNote([HIT], { canClean: false, master: true });
  assert.match(master.body, /master key/);
  assert.ok(!/Paste with the fakes swaps/.test(master.body));
  const left = P.pasteNote([HIT], { canClean: false, left: [HIT] });
  assert.match(left.body, /no cleaned version to offer/);
});

test("pasteMissNote: a hand-back that did not land says the next move", () => {
  assert.match(P.pasteMissNote("clean"), /nothing was pasted/);
  assert.match(P.pasteMissNote("clean"), /Copy the cleaned text/);
  assert.match(P.pasteMissNote("asis"), /nothing was pasted/);
  assert.match(P.pasteMissNote("asis"), /goes straight through this time/);
});

// ---- quote marks are interchangeable ---------------------------------------
//
// The key holds what the PDF or the operator typed, usually a straight mark;
// Word and claude.ai curl them. Compared literally, O'Brien matched nothing in
// either direction — the chat kept the fake, and the draft warning never fired.

const RSQ = "’"; // right single quote — Word's apostrophe
const LSQ = "‘"; // left single quote
const LDQ = "“";
const RDQ = "”";

test("a straight-quoted key reverses a curly fake, and the other way round", () => {
  const straight = P.compile(keyOf([["person", "Sean O'Brien", "Marlow D'Arcy", "", "", "", 3]]));
  assert.equal(P.translate(straight, `Marlow D${RSQ}Arcy signed.`).text, `Sean O${RSQ}Brien signed.`);
  assert.equal(P.translate(straight, `Marlow D${LSQ}Arcy signed.`).count, 1);
  const curly = P.compile(keyOf([["person", `Sean O${RSQ}Brien`, `Marlow D${RSQ}Arcy`, "", "", "", 3]]));
  assert.equal(P.translate(curly, "Marlow D'Arcy signed.").text, "Sean O'Brien signed.");
});

test("the restored name takes the quote style of the text it replaces", () => {
  const c = P.compile(keyOf([["person-token", "O'Brien", "Ashford", "", "", "", 3]]));
  // No mark in the match: the value goes in as the key spells it…
  assert.equal(P.translate(c, "Ashford testified.").text, "O'Brien testified.");
  // …and a curled possessive says which marks this text writes.
  assert.equal(P.translate(c, `Ashford${RSQ}s motion.`).text, `O${RSQ}Brien${RSQ}s motion.`);
});

test("a double quote matches straight or curled", () => {
  const c = P.compile(keyOf([["person", 'Robert "Bobby" Smith', "Ivers Nash", "", "", "", 1]]));
  const warn = P.compileReals(keyOf([["person", 'Robert "Bobby" Smith', "Ivers Nash", "", "", "", 1]]));
  const hits = P.findReals(warn, `Robert ${LDQ}Bobby${RDQ} Smith appeared.`);
  assert.deepStrictEqual(hits.map((h) => h.real), ['Robert "Bobby" Smith']);
  assert.equal(P.translate(c, "Ivers Nash appeared.").text, 'Robert "Bobby" Smith appeared.');
});

test("the draft warning and the typeahead catch a real name in either mark", () => {
  const key = keyOf([["person", "Sean O'Brien", "Marlow Ashford", "", "", "", 3]]);
  const reals = P.compileReals(key);
  assert.equal(P.findReals(reals, `Email Sean O${RSQ}Brien today.`).length, 1);
  const spans = P.draftSpans(reals, `Email Sean O${RSQ}Brien today.`);
  assert.equal(spans.length, 1);
  assert.equal(spans[0].replacement, "Marlow Ashford");
  const hit = P.endingReal(P.compileTypeahead(key), `Email Sean O${LSQ}Brien`);
  assert.ok(hit, "the typeahead sees the name typed with a left-hand mark");
  assert.equal(hit.fake, "Marlow Ashford");
});

test("a possessive in any apostrophe carries across", () => {
  const c = P.compile(keyOf([["person-token", "Rasho", "Strangeways", "", "", "", 3]]));
  for (const apos of ["'", RSQ, LSQ]) {
    assert.equal(P.translate(c, `Strangeways${apos}s motion`).text, `Rasho${apos}s motion`, apos);
  }
});

test("two rows differing only in their apostrophe are one name, not an ambiguous fake", () => {
  const key = keyOf([
    ["person-token", "O'Brien", "D'Arcy", "", "", "", 3],
    ["person-token", `O${RSQ}Brien`, `D${RSQ}Arcy`, "", "", "", 2],
  ]);
  assert.equal(key.dropped.ambiguous, 0);
  assert.equal(P.translate(P.compile(key), "D'Arcy said").text, "O'Brien said");
});

test("a row mapping a name onto itself in another quote style is no mapping", () => {
  const key = keyOf([["person-token", "O'Brien", `O${RSQ}Brien`, "", "", "", 3]]);
  assert.equal(key.pairs.length, 0);
});

test("foldQuotes and mirrorQuotes", () => {
  assert.equal(P.foldQuotes(`${LSQ}a${RSQ} ${LDQ}b${RDQ}`), `'a' "b"`);
  assert.equal(P.fold(`  O${RSQ}BRIEN `), "o'brien");
  assert.equal(P.mirrorQuotes(`D${RSQ}Arcy`, "O'Brien"), `O${RSQ}Brien`);
  assert.equal(P.mirrorQuotes("D'Arcy", `O${RSQ}Brien`), "O'Brien");
  assert.equal(P.mirrorQuotes(`x${RDQ}`, 'Robert "Bobby" Smith'), `Robert ${LDQ}Bobby${RDQ} Smith`);
  assert.equal(P.mirrorQuotes("Ashford", "O'Brien"), "O'Brien");
});

// ---- case names in citations ------------------------------------------------
//
// The display holds nothing (owner, November 2026): every fake reads back as
// its real value wherever it stands, a case name in a citation included.
// PDF-Linker fakes inside case names — a trial-court case's parties, this
// case's own prior appeal, a writ's real party in interest — and a hold on
// anything shaped like a citation left those standing as stand-ins.

const CITE_KEY = {
  pairs: [
    { fake: "Smith", real: "Coderre" },
    { fake: "Jones", real: "Rasho" },
    { fake: "Doe", real: "Walton" },
  ],
};

function cite(text) {
  return P.translate(P.compile(CITE_KEY), text);
}

test("a fake in a citation's case name reads back, like the sentence around it", () => {
  const r = cite("Plaintiff Doe relies on Smith v. Jones (2010) 50 Cal.4th 100, 105.");
  assert.strictEqual(r.text, "Plaintiff Walton relies on Coderre v. Rasho (2010) 50 Cal.4th 100, 105.");
  assert.strictEqual(r.count, 3);
  assert.strictEqual(r.kept, 0);
});

test("every citation shape reads back: trial court, own appeal, short cite, writ", () => {
  const shapes = [
    ["See Smith v. Jones (Super. Ct. Orange County, 2019).", "See Coderre v. Rasho (Super. Ct. Orange County, 2019)."],
    ["Smith v. Jones (Super. Ct. L.A. County, 2015, No. STZV512345)", "Coderre v. Rasho (Super. Ct. L.A. County, 2015, No. STZV512345)"],
    ["In re Marriage of Smith (2005) 30 Cal.4th 100", "In re Marriage of Coderre (2005) 30 Cal.4th 100"],
    ["Smith v. Jones (2023) 90 Cal.App.5th 100", "Coderre v. Rasho (2023) 90 Cal.App.5th 100"],
    ["(Smith, supra, 90 Cal.App.5th at p. 105)", "(Coderre, supra, 90 Cal.App.5th at p. 105)"],
    ["(Jones, 40 Cal.App.5th at pp. 210-211)", "(Rasho, 40 Cal.App.5th at pp. 210-211)"],
    ["Smith v. Superior Court (Jones) (2024) 99 Cal.App.5th 200", "Coderre v. Superior Court (Rasho) (2024) 99 Cal.App.5th 200"],
    ["Ruiz v. Jones (C.D. Cal. 2019) 2019 WL 1234567", "Ruiz v. Rasho (C.D. Cal. 2019) 2019 WL 1234567"],
  ];
  for (const [from, to] of shapes) assert.strictEqual(cite(from).text, to, from);
});

test("a citation no fake stands in is untouched", () => {
  const s = "(Greenspan v. LADT LLC (2010) 191 Cal.App.4th 486, 511.)";
  assert.strictEqual(cite(s).text, s);
  assert.strictEqual(cite(s).count, 0);
});

test("the swaps in a case name are marked like any other", () => {
  const r = cite("Smith v. Jones (2010) 50 Cal.4th 100");
  assert.deepStrictEqual(r.spans.map((sp) => sp[2]), ["Smith", "Jones"]);
});

// The way OUT still reads citations: a real name typed inside a case name is
// a published party and is not faked at the send (sendSwaps).
test("citationSpans covers only the case name", () => {
  const s = "Under Smith v. Jones (2010) 50 Cal.4th 100, it fails.";
  const spans = P.citationSpans(s);
  assert.strictEqual(spans.length, 1);
  assert.strictEqual(s.slice(spans[0][0], spans[0][1]), "Under Smith v. Jones");
});

test("a writ's real party in interest is part of the name it follows", () => {
  const s = "Smith v. Superior Court (Jones) (2010) 50 Cal.4th 100";
  const spans = P.citationSpans(s);
  assert.strictEqual(s.slice(spans[0][0], spans[0][1]), "Smith v. Superior Court (Jones)");
});

test("the key marks its own parties by Source and Category", () => {
  const key = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "spreadsheet", 4],
    ["entity", "Quillmark, Inc.", "Brackwater, Inc.", "", "", "--term", 2],
    ["person", "Gregory Walton", "Lowther Rolleston", "", "", "harvested", 1],
    ["address", "1 Main St", "9 Elm Rd", "", "", "spreadsheet", 1],
  ]);
  assert.deepStrictEqual(key.ownFakes, ["Ingrid Strangeways", "Brackwater, Inc."]);
  assert.strictEqual(key.parsed, P.PARSE_VERSION);
});

test("this case's own caption and a writ naming its party both read back", () => {
  const key = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "", "spreadsheet", 4],
    ["entity", "Quillmark, Inc.", "Brackwater, Inc.", "", "", "spreadsheet", 2],
    ["person", "Rasho", "Strangeways", "", "", "spreadsheet", 3],
  ]);
  const s =
    "In Strangeways v. Brackwater, Inc. (2023) 90 Cal.App.5th 100, the court remanded; " +
    "see Strangeways v. Superior Court (2019) 7 Cal.5th 1.";
  assert.strictEqual(
    P.translate(P.compile(key), s).text,
    "In Rasho v. Quillmark, Inc. (2023) 90 Cal.App.5th 100, the court remanded; " +
      "see Rasho v. Superior Court (2019) 7 Cal.5th 1."
  );
  // The send's own-caption test is still the scrubber's.
  assert.strictEqual(P.ownCaption("Strangeways v. Brackwater", P.compile(CITE_KEY).own), false);
});

// ---- PDF-Linker's never-fake words (owner, October 2026) -------------------

test("a bare token is warned, cleaned and offered only where it is capitalised", () => {
  const key = keyOf([
    ["entity", "Provision Holdings, LLC", "Dawnfield Holdings, LLC", "", "replaced", "spreadsheet", 1],
    ["entity-token", "Provision", "Dawnfield", "", "replaced", "spreadsheet", 2],
  ]);
  const reals = P.compileReals(key);
  const fwd = P.compileForward(key);
  const text = "Provision breached a provision of the lease.";
  assert.deepStrictEqual(P.findReals(reals, "the provision at issue"), []);
  assert.deepStrictEqual(P.findReals(reals, text).map((w) => w.real), ["Provision"]);
  assert.strictEqual(P.translate(fwd, text).text, "Dawnfield breached a provision of the lease.");
  assert.deepStrictEqual(P.draftSpans(reals, text).map((s) => s.replacement), ["Dawnfield"]);
  assert.strictEqual(P.cleanPaste(fwd, reals, "a provision").count, 0);
  const ahead = P.compileTypeahead(key);
  assert.strictEqual(P.endingReal(ahead, "breached a provision"), null);
  assert.strictEqual(P.endingReal(ahead, "said Provision").fake, "Dawnfield");
  // The full name still swaps in any case.
  assert.strictEqual(P.translate(fwd, "provision holdings, llc").text, "dawnfield holdings, llc");
});

test("a one-word real on the never-fake list is capitals-only whatever its category", () => {
  const key = keyOf([["entity", "Provision", "Dawnfield", "", "replaced", "harvested", 2]]);
  const fwd = P.compileForward(key);
  assert.ok(P.isCapOnlyReal({ real: "Provision", cat: "entity" }));
  assert.ok(P.isCapOnlyReal({ real: "Provision's", cat: "" }));
  assert.ok(!P.isCapOnlyReal({ real: "Rasho", cat: "person" }));
  assert.ok(!P.isCapOnlyReal({ real: "Cross River Bank", cat: "entity" }));
  assert.strictEqual(P.translate(fwd, "the provision; PROVISION; Provision's").text,
    "the provision; DAWNFIELD; Dawnfield's");
  assert.deepStrictEqual(P.findReals(P.compileReals(key), "a provision"), []);
  // A stored key from before the Category column was carried still follows the list.
  const old = { warn: [{ real: "Provision", fake: "Dawnfield", pinned: false }] };
  assert.strictEqual(P.translate(P.compileForward(old), "a provision").text, "a provision");
  // A name off the list matches in any case, as before.
  const name = { warn: [{ real: "Rasho", fake: "Strangeways", pinned: false }] };
  assert.strictEqual(P.translate(P.compileForward(name), "rasho").text, "strangeways");
});

test("a key's stray shout is titled where its fake word is in prose case", () => {
  const c = P.compile({ pairs: [{ real: "ACME Cobalt Company", fake: "Meadowgate Cobalt Company" }] });
  assert.strictEqual(P.translate(c, "Meadowgate Cobalt Company sued.").text, "Acme Cobalt Company sued.");
  assert.strictEqual(P.translate(c, "MEADOWGATE COBALT COMPANY").text, "ACME COBALT COMPANY");
  // A real acronym's fake is in capitals too, and the acronym is kept.
  const abc = P.compile({ pairs: [{ real: "ABC Supply Company", fake: "TRUENORTH Hartland Company" }] });
  assert.strictEqual(P.translate(abc, "TRUENORTH Hartland Company").text, "ABC Supply Company");
  assert.strictEqual(P.translate(abc, "Truenorth Hartland Company").text, "ABC Supply Company");
  // A listed abbreviation keeps its capitals even off a prose-case fake.
  // A code under four letters keeps its capitals whatever its fake.
  const lab = P.compile({ pairs: [{ real: "Odalys Pellingrove DOB", fake: "Murchison Dorrington Oxmoor" }] });
  assert.strictEqual(P.translate(lab, "Murchison Dorrington Oxmoor").text, "Odalys Pellingrove DOB");
  const pnc = P.compile({ pairs: [{ real: "PNC Bank", fake: "Meadowgate Bank" }] });
  assert.strictEqual(P.translate(pnc, "Meadowgate Bank").text, "PNC Bank");
});

test("a full-name-only row reverses, and is warned about and swapped in only where capitalised", () => {
  const key = P.parseKey(
    [
      sheet("Pseudonym Key", [
        ["Category", "Real Value", "Replacement", "Status"],
        ["entity", "Provision Holdings, LLC", "Dawnfield Holdings, LLC", "replaced"],
        ["entity-token", "Provision", "Dawnfield", "full name only"],
        ["person", "Paul Green", "Ivo Thornbury", "replaced"],
        ["person", "Green", "Thornbury", "full name only"],
        ["person-token", "Pellew", "Balfour", "no match"],
      ]),
    ],
    "pseudonym_key.xlsx"
  );
  // Reversal still restores a draft's bare "Dawnfield" and "Thornbury".
  assert.strictEqual(P.translate(P.compile(key), "Dawnfield sued Thornbury.").text, "Provision sued Green.");
  // Claude drafts with the bare fake surname, the reversal shows the real
  // one, so a capitalised real surname typed back is warned about and faked,
  // whatever its Category.
  assert.deepStrictEqual(
    P.findReals(P.compileReals(key), "Green argues.").map((r) => r.real),
    ["Green"]
  );
  assert.strictEqual(P.translate(P.compileForward(key), "Green argues.").text, "Thornbury argues.");
  assert.strictEqual(P.translate(P.compileForward(key), "Provision 4 applies.").text, "Dawnfield 4 applies.");
  // The ordinary lowercase word is left alone.
  assert.deepStrictEqual(P.findReals(P.compileReals(key), "the green provision"), []);
  assert.strictEqual(P.translate(P.compileForward(key), "the green provision").text, "the green provision");
  // The full name and a live bare surname still are, the full name whole.
  assert.strictEqual(
    P.translate(P.compileForward(key), "Provision Holdings, LLC, Paul Green and Pellew").text,
    "Dawnfield Holdings, LLC, Ivo Thornbury and Balfour"
  );
});

test("a key stored before full-name-only rows were warned about fakes them without a re-read", () => {
  // The shape PARSE_VERSION 7 stored: the row in `pairs`, marked, and not in `warn`.
  const old = {
    pairs: [
      { fake: "Ivo Thornbury", real: "Paul Green" },
      { fake: "Thornbury", real: "Green", lone: true },
    ],
    warn: [{ real: "Paul Green", fake: "Ivo Thornbury", pinned: false, cat: "person" }],
  };
  assert.strictEqual(P.translate(P.compileForward(old), "Green argues.").text, "Thornbury argues.");
  assert.strictEqual(P.translate(P.compileForward(old), "the green lawn").text, "the green lawn");
  assert.deepStrictEqual(P.findReals(P.compileReals(old), "Green argues.").map((r) => r.real), ["Green"]);
  // A name removed by hand is out of `pairs` too, so it stays removed.
  const gone = P.unfakeKey(old, "Green");
  assert.strictEqual(P.translate(P.compileForward(gone), "Green argues.").text, "Green argues.");
});

test("the draft's real names are faked at the send, less a kept one and a cited party", () => {
  const key = keyOf([
    ["person", "Helen Rasho", "Ingrid Strangeways", "", "replaced", "--term", "1"],
    ["person-token", "Rasho", "Strangeways", "", "replaced", "--term", "1"],
    ["person", "Ann Ode", "Bea Pell", "", "replaced", "--term", "1"],
  ]);
  const c = P.compileReals(key);
  const text = "Ask Helen Rasho about RASHO's claim and Ann Ode.";
  const spans = P.sendSwaps(c, text);
  assert.deepStrictEqual(
    spans.map((s) => [s.start, s.end, s.real, s.replacement]),
    [
      [4, 15, "Helen Rasho", "Ingrid Strangeways"],
      [22, 29, "Rasho", "STRANGEWAYS'S"],
      [40, 47, "Ann Ode", "Bea Pell"],
    ]
  );
  assert.strictEqual(
    P.swappedText(text, spans),
    "Ask Ingrid Strangeways about STRANGEWAYS'S claim and Bea Pell."
  );
  // Kept with Esc: every occurrence of that name stays as typed.
  assert.deepStrictEqual(
    P.sendSwaps(c, text, new Set(["ann ode"])).map((s) => s.real),
    ["Helen Rasho", "Rasho"]
  );
  // A published party inside a citation is never faked.
  assert.deepStrictEqual(P.sendSwaps(c, "See Rasho v. Jones (2010) 50 Cal.4th 100."), []);
  // A Lexis or Westlaw report is published law: nothing in it is faked.
  const report = ["OPINION — FULL TEXT", "Rasho v. Smith", LEXIS_SRC, "Helen Rasho testified."].join("\n");
  assert.deepStrictEqual(P.sendSwaps(c, report), []);
  assert.deepStrictEqual(P.sendSwaps(c, ""), []);
  assert.strictEqual(P.swappedText("as typed", []), "as typed");
});

// ---- a pseudonym marked by hand (owner, December 2026) ----------------------

const HAND_KEY = {
  name: "pseudonym_key.xlsx",
  pairs: [
    { fake: "Whopper Corp", real: "Burger King, Inc." },
    { fake: "John Smith", real: "Zachary Jones" },
    { fake: "Mary Q. Smith", real: "Ann Jones" },
    { fake: "Delta Freight Line", real: "Acme Shipping Co" },
  ],
  warn: [
    { real: "Burger King, Inc.", fake: "Whopper Corp", pinned: false },
    { real: "Zachary Jones", fake: "John Smith", pinned: false },
    { real: "Ann Jones", fake: "Mary Q. Smith", pinned: false },
    { real: "Acme Shipping Co", fake: "Delta Freight Line", pinned: false },
  ],
};

test("a piece of a fake gives the same piece of its real", () => {
  const g = (t) => P.fakePartGuess(HAND_KEY, t).map((x) => x.real);
  // The leading word of an entity whose real has a different count of words.
  assert.deepStrictEqual(g("Whopper"), ["Burger"]);
  // The trailing word, from two fakes that agree; the possessive and the
  // curly apostrophe left off.
  assert.deepStrictEqual(g("Smith’s"), ["Jones"]);
  // As many words on both sides: the same positions, the middle too.
  assert.deepStrictEqual(g("Freight"), ["Shipping"]);
  assert.deepStrictEqual(g("Delta Freight"), ["Acme Shipping"]);
  // A middle piece of a fake whose real is shorter: nothing to read off.
  assert.deepStrictEqual(g("Q."), []);
  // A whole fake is a row already; a word in no fake gives nothing.
  assert.deepStrictEqual(g("Whopper Corp"), []);
  assert.deepStrictEqual(g("Wendy"), []);
  assert.strictEqual(P.fakePartGuess(HAND_KEY, "Whopper")[0].from.fake, "Whopper Corp");
});

test("a marked pseudonym reverses, warns and fakes; the lower-case word is left alone", () => {
  const k = P.addPseudonym(HAND_KEY, "Burger", "Whopper");
  assert.deepStrictEqual(P.addedPseudonyms(k), [{ real: "Burger", fake: "Whopper" }]);
  assert.strictEqual(P.translate(P.compile(k), "Whopper argues.").text, "Burger argues.");
  assert.strictEqual(P.translate(P.compileForward(k), "Burger sold a burger.").text, "Whopper sold a burger.");
  assert.deepStrictEqual(P.findReals(P.compileReals(k), "Burger said so; a burger.").map((h) => h.real), ["Burger"]);
  // The workbook untouched: the input key is the same as before.
  assert.strictEqual(HAND_KEY.pairs.length, 4);
});

test("what cannot be marked: a known fake, a real name, the master key, one value on itself", () => {
  const k = P.addPseudonym(HAND_KEY, "Burger", "Whopper");
  assert.strictEqual(P.markablePseudonym(k, "Whopper").why, "known");
  assert.strictEqual(P.markablePseudonym(k, "Zachary Jones").why, "real");
  assert.strictEqual(P.markablePseudonym(Object.assign({ master: true }, HAND_KEY), "Whopper").why, "master");
  assert.strictEqual(P.markablePseudonym(HAND_KEY, " “Whopper,” ").fake, "Whopper");
  assert.strictEqual(P.addPseudonym(k, "Burger", "Whopper"), k);
  assert.strictEqual(P.addPseudonym(HAND_KEY, "Whopper", "whopper"), HAND_KEY);
});

test("a marked pseudonym survives a re-load and comes out again", () => {
  const k = P.addPseudonym(HAND_KEY, "Burger", "Whopper");
  const fresh = JSON.parse(JSON.stringify(HAND_KEY));
  const again = P.keepKeyFacts(k, fresh);
  assert.deepStrictEqual(P.addedPseudonyms(again), [{ real: "Burger", fake: "Whopper" }]);
  assert.strictEqual(P.translate(P.compile(again), "Whopper").text, "Burger");
  const out = P.unaddPseudonym(again, "Whopper");
  assert.deepStrictEqual(P.addedPseudonyms(out), []);
  assert.strictEqual(out.added, undefined);
  assert.strictEqual(P.translate(P.compile(out), "Whopper").text, "Whopper");
  assert.strictEqual(out.pairs.length, 4);
  assert.strictEqual(out.warn.length, 4);
  // The master key is re-distilled when one is added or taken out.
  assert.strictEqual(P.unfakedChanged({ a: HAND_KEY }, { a: k }), true);
  assert.strictEqual(P.unfakedChanged({ a: k }, { a: out }), true);
  // Added, then removed by hand: removed it stays.
  const both = P.unfakeKey(k, "Burger");
  const reloaded = P.keepKeyFacts(both, JSON.parse(JSON.stringify(HAND_KEY)));
  assert.strictEqual(P.translate(P.compileForward(reloaded), "Burger").text, "Burger");
});
