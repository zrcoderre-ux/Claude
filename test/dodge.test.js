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
