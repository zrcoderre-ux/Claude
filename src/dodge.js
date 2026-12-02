/**
 * Claude Usage Meter — keeping our floating controls off claude.ai's own
 * (pure).
 *
 * The owner (December 2026): "buttons in claude often end up floating over one
 * another (native and extension) fix that". Everything this extension floats
 * over the page — the tray beside the sidebar toggle, the meter in the
 * bottom-right corner, the workflow pill in the bottom-left, the loose
 * fallbacks — sits at a fixed spot, and claude.ai puts its own controls in
 * those same places at some widths and in some states (Share and the chat's
 * menu beside the sidebar toggle, the account button at the bottom of the left
 * sidebar, the composer's send row in a narrow window). Fixed above the page,
 * ours covered theirs.
 *
 * So each one is moved, as a whole, just far enough to clear every one of
 * claude.ai's controls under it: along the first direction (of the ones it is
 * given, each with a limit) that clears them all within that limit. None
 * clears: it stays where it is. A native MENU, listbox, tooltip or modal over
 * it is different — those come and go and must be usable while they are open
 * — so there the element is hidden until it closes (src/dodge-run.js).
 *
 * Rects are viewport rects { left, top, right, bottom }. Pure: no DOM.
 */
(function (root) {
  "use strict";

  // Space kept between ours and theirs once moved.
  const GAP = 6;
  // A move needs fewer steps than this; more means obstacles that keep
  // appearing ahead of it, and the element stays put.
  const MAX_STEPS = 24;

  const DIRS = ["left", "right", "up", "down"];

  function num(v) {
    const n = Number(v);
    return isFinite(n) ? n : 0;
  }
  function rect(r) {
    return { left: num(r && r.left), top: num(r && r.top), right: num(r && r.right), bottom: num(r && r.bottom) };
  }
  // Overlapping, not merely touching.
  function overlaps(a, b) {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  }
  function shifted(box, dir, d) {
    const dx = dir === "left" ? -d : dir === "right" ? d : 0;
    const dy = dir === "up" ? -d : dir === "down" ? d : 0;
    return { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy };
  }
  // How much further along `dir` the box must go to clear `hit`.
  function clearance(box, hit, dir) {
    if (dir === "left") return box.right - hit.left + GAP;
    if (dir === "right") return hit.right - box.left + GAP;
    if (dir === "up") return box.bottom - hit.top + GAP;
    return hit.bottom - box.top + GAP;
  }

  /**
   * The distance along `dir` that takes `box` clear of every obstacle, or null
   * when that is more than `limit` (or never settles). 0 where it is clear
   * already.
   */
  function clearOffset(box, obstacles, dir, limit) {
    if (DIRS.indexOf(dir) === -1) return null;
    const b = rect(box);
    const obs = (obstacles || []).map(rect).filter((o) => o.right > o.left && o.bottom > o.top);
    const max = Math.max(0, num(limit));
    let d = 0;
    for (let step = 0; step < MAX_STEPS; step++) {
      const at = shifted(b, dir, d);
      const hits = obs.filter((o) => overlaps(at, o));
      if (!hits.length) return d;
      let more = 0;
      for (const h of hits) more = Math.max(more, clearance(at, h, dir));
      d += Math.max(1, Math.ceil(more));
      if (d > max) return null;
    }
    return null;
  }

  /**
   * Where the element goes: { dx, dy } from its own place. `prefs` are
   * [{ dir, limit }] in the order to try. Clear where it is: no move. No
   * direction clears within its limit: no move either — a guess at a
   * half-way spot would cover something else.
   */
  function plan(box, obstacles, prefs) {
    for (const p of prefs || []) {
      const d = clearOffset(box, obstacles, p && p.dir, p && p.limit);
      if (d == null) continue;
      if (d === 0) return { dx: 0, dy: 0, dir: null };
      const s = shifted({ left: 0, right: 0, top: 0, bottom: 0 }, p.dir, d);
      return { dx: s.left, dy: s.top, dir: p.dir };
    }
    return { dx: 0, dy: 0, dir: null, blocked: true };
  }

  /**
   * The tray's choice, which never leaves its row: `boxes` is its box at each
   * squeeze level (0 as built, then smaller ones, all pinned at the same right
   * edge), and it slides LEFT only. First the least-squeezed level that clears
   * within `near` px; then the least-squeezed that clears anywhere up to the
   * window's left edge (less `edge`); none: the most-squeezed level, unmoved.
   * -> { level, dx, dy: 0, dir[, blocked] }.
   */
  function squeeze(boxes, obstacles, opts) {
    const o = opts || {};
    const near = Math.max(0, num(o.near != null ? o.near : 320));
    const edge = Math.max(0, num(o.edge != null ? o.edge : 8));
    const list = (boxes || []).map((b) => (b ? rect(b) : null));
    for (const pass of ["near", "far"]) {
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (!b) continue;
        const room = Math.max(0, b.left - edge);
        const limit = pass === "near" ? Math.min(near, room) : room;
        const d = clearOffset(b, obstacles, "left", limit);
        if (d == null) continue;
        return { level: i, dx: d ? -d : 0, dy: 0, dir: d ? "left" : null };
      }
    }
    return { level: Math.max(0, list.length - 1), dx: 0, dy: 0, dir: null, blocked: true };
  }

  /**
   * The region an element may sweep through, for gathering the obstacles in
   * its way: its own box stretched along every direction it may move, by that
   * direction's limit, and kept to the window.
   */
  function sweep(box, prefs, viewport) {
    const b = rect(box);
    const out = Object.assign({}, b);
    for (const p of prefs || []) {
      const l = Math.max(0, num(p && p.limit));
      if (p.dir === "left") out.left = Math.min(out.left, b.left - l);
      if (p.dir === "right") out.right = Math.max(out.right, b.right + l);
      if (p.dir === "up") out.top = Math.min(out.top, b.top - l);
      if (p.dir === "down") out.bottom = Math.max(out.bottom, b.bottom + l);
    }
    const vw = num(viewport && viewport.w);
    const vh = num(viewport && viewport.h);
    return {
      left: Math.max(0, out.left),
      top: Math.max(0, out.top),
      right: vw ? Math.min(vw, out.right) : out.right,
      bottom: vh ? Math.min(vh, out.bottom) : out.bottom,
    };
  }

  /** Points across a region, `step` apart, edges included (inset 1px). */
  function samplePoints(region, step) {
    const r = rect(region);
    const s = Math.max(4, num(step) || 12);
    const xs = [];
    const ys = [];
    if (r.right - r.left < 2 || r.bottom - r.top < 2) return [];
    for (let x = r.left + 1; x < r.right - 1; x += s) xs.push(Math.round(x));
    xs.push(Math.round(r.right - 2));
    for (let y = r.top + 1; y < r.bottom - 1; y += s) ys.push(Math.round(y));
    ys.push(Math.round(r.bottom - 2));
    const out = [];
    for (const y of ys) for (const x of xs) out.push({ x, y });
    return out;
  }

  /** The union of some rects, or null. */
  function union(rects) {
    let u = null;
    for (const r0 of rects || []) {
      const r = rect(r0);
      if (r.right <= r.left || r.bottom <= r.top) continue;
      u = u
        ? { left: Math.min(u.left, r.left), top: Math.min(u.top, r.top), right: Math.max(u.right, r.right), bottom: Math.max(u.bottom, r.bottom) }
        : r;
    }
    return u;
  }

  const api = { GAP, overlaps, clearOffset, plan, squeeze, sweep, samplePoints, union };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CUMDodge = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
