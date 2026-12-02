/**
 * Keeping our floating controls off claude.ai's own (src/dodge.js).
 * Run with: node --test test/dodge.test.js
 */
const test = require("node:test");
const assert = require("node:assert");
const D = require("../src/dodge.js");

const R = (left, top, right, bottom) => ({ left, top, right, bottom });

test("clear where it is: no move", () => {
  assert.strictEqual(D.clearOffset(R(100, 8, 200, 40), [R(210, 8, 240, 40)], "left", 300), 0);
  assert.deepStrictEqual(D.plan(R(100, 8, 200, 40), [R(200, 8, 240, 40)], [{ dir: "left", limit: 300 }]), { dx: 0, dy: 0, dir: null }, "touching is not covering");
});

test("the tray moves left past a native cluster, gap kept", () => {
  // Share and the chat menu where the tray sits, the sidebar toggle to its right.
  const tray = R(700, 8, 900, 40);
  const share = R(860, 10, 920, 38);
  const menu = R(820, 10, 856, 38);
  const p = D.plan(tray, [share, menu], [{ dir: "left", limit: 400 }, { dir: "down", limit: 140 }]);
  assert.strictEqual(p.dir, "left");
  assert.strictEqual(p.dy, 0);
  assert.strictEqual(700 + p.dx + 200, 820 - D.GAP, "its right edge GAP short of the leftmost of them");
});

test("a move that would run into more controls keeps going until clear", () => {
  const box = R(300, 0, 400, 30);
  const a = R(380, 0, 420, 30);
  const b = R(260, 0, 290, 30); // in the way once past a
  const d = D.clearOffset(box, [a, b], "left", 500);
  const at = R(box.left - d, 0, box.right - d, 30);
  assert.ok(!D.overlaps(at, a) && !D.overlaps(at, b));
  assert.strictEqual(at.right, 260 - D.GAP);
});

test("too far one way: the next direction; none: stays put", () => {
  const tray = R(500, 8, 900, 40);
  const title = R(200, 8, 880, 40); // a wide control the whole way along
  const p = D.plan(tray, [title], [{ dir: "left", limit: 300 }, { dir: "down", limit: 140 }]);
  assert.deepStrictEqual([p.dir, p.dx, p.dy], ["down", 0, 40 - 8 + D.GAP]);
  const q = D.plan(tray, [title], [{ dir: "left", limit: 300 }, { dir: "down", limit: 10 }]);
  assert.deepStrictEqual(q, { dx: 0, dy: 0, dir: null, blocked: true });
});

test("the meter goes up over the composer's send row", () => {
  const meter = R(1100, 740, 1260, 780);
  const send = R(1200, 730, 1240, 770);
  const p = D.plan(meter, [send], [{ dir: "up", limit: 260 }]);
  assert.deepStrictEqual([p.dir, p.dx, 780 + p.dy], ["up", 0, 730 - D.GAP]);
});

test("the region swept, kept to the window; sample points cover it", () => {
  assert.deepStrictEqual(
    D.sweep(R(700, 8, 900, 40), [{ dir: "left", limit: 800 }, { dir: "down", limit: 100 }], { w: 1280, h: 800 }),
    R(0, 8, 900, 140)
  );
  const pts = D.samplePoints(R(0, 0, 30, 20), 12);
  assert.ok(pts.some((p) => p.x >= 27) && pts.some((p) => p.y >= 17), "edges included");
  assert.ok(pts.every((p) => p.x >= 0 && p.x < 30 && p.y >= 0 && p.y < 20));
  assert.deepStrictEqual(D.samplePoints(R(0, 0, 1, 1), 12), []);
  assert.deepStrictEqual(D.union([R(10, 10, 20, 20), R(0, 15, 12, 30), R(5, 5, 5, 5)]), R(0, 10, 20, 30));
  assert.strictEqual(D.union([]), null);
});

test("a bad direction or nothing in the way", () => {
  assert.strictEqual(D.clearOffset(R(0, 0, 10, 10), [R(0, 0, 10, 10)], "sideways", 100), null);
  assert.deepStrictEqual(D.plan(R(0, 0, 10, 10), [], [{ dir: "up", limit: 0 }]), { dx: 0, dy: 0, dir: null });
});

test("the tray squeezes rather than leaving its row", () => {
  // Built, icons only, folded: all pinned at the same right edge (900).
  const boxes = [R(600, 8, 900, 40), R(760, 8, 900, 40), R(860, 8, 900, 40)];
  const opts = { near: 320, edge: 8 };
  // Clear where it is: as built, unmoved.
  assert.deepStrictEqual(D.squeeze(boxes, [], opts), { level: 0, dx: 0, dy: 0, dir: null });
  // Share under its right end: a short slide left, as built.
  const a = D.squeeze(boxes, [R(870, 10, 920, 38)], opts);
  assert.deepStrictEqual([a.level, a.dy, a.dir], [0, 0, "left"]);
  assert.strictEqual(900 + a.dx, 870 - D.GAP);
  // A wide title to the left leaves no room as built within reach: icons only.
  const title = R(300, 8, 590, 40);
  const share = R(800, 10, 900, 38);
  const b = D.squeeze(boxes, [title, share], opts);
  assert.deepStrictEqual([b.level, b.dy], [1, 0]);
  assert.strictEqual(900 + b.dx, 800 - D.GAP);
  // Nothing fits anywhere: folded, unmoved, never down.
  const wall = R(0, 8, 1000, 40);
  assert.deepStrictEqual(D.squeeze(boxes, [wall], opts), { level: 2, dx: 0, dy: 0, dir: null, blocked: true });
  // Only far away is clear for the built tray, but icons fit close by: icons.
  const c = D.squeeze(boxes, [R(500, 8, 760, 40), R(840, 10, 900, 38)], opts);
  assert.strictEqual(c.level, 2, "the folded button fits between them, nearer");
});
