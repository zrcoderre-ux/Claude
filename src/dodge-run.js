/**
 * Claude Usage Meter — keeping our floating controls off claude.ai's own
 * (ISOLATED world content script). The decisions are src/dodge.js's.
 *
 * Every tick, each of our floating elements is measured where it would sit
 * unmoved, and the page is asked what is under it (elementsFromPoint, the
 * topmost thing that is not ours at each sample point). One of claude.ai's
 * controls there: the element is moved, with the CSS `translate` property so
 * nothing else that positions it (its own right/top, a drag, a transform) is
 * touched, along the first direction that clears all of them. A native menu,
 * listbox, tooltip or modal over it: hidden until that closes, so the menu can
 * be used. A spot that was found stays while it is still clear, so a page
 * scrolling under a moved element does not make it jump about.
 */
(function () {
  "use strict";

  const D = window.CUMDodge;
  const C = window.CUMComposer;
  if (!D || !C) return;

  const TICK_MS = 1200;
  const STEP = 12; // px between sample points
  const HIDDEN = "cum-dodge-hidden";

  const INTERACTIVE =
    'button, a[href], [role="button"], [role="menuitem"], [role="tab"], [role="switch"], ' +
    '[role="checkbox"], [role="combobox"], input:not([type="hidden"]), select, textarea, ' +
    '[contenteditable="true"], [contenteditable=""]';
  const POPOVER =
    '[role="menu"], [role="listbox"], [role="tooltip"], [data-radix-popper-content-wrapper], ' +
    '[role="dialog"][aria-modal="true"], [role="alertdialog"]';

  // What moves, and which ways. The tray NEVER leaves its row (the owner,
  // December 2026: "the extension buttons drift down when they should drift
  // left", then "floating down and obstructing the text in the claude chat.
  // They should shrink or collapse or something but stay at their intended
  // height"): it slides left, and where that is not enough it squeezes —
  // icons only, then folded to one "⋯" button (handleTray, CUMDodge.squeeze).
  // The bottom corners move up first; a loose button at the top moves only
  // sideways, as the tray does.
  const TARGETS = [
    { sel: "#cum-tray", tray: true },
    { sel: "#cum-root", skip: (el) => el.classList.contains("cum-dragging"), prefs: () => [{ dir: "up", limit: 260 }] },
    { sel: "#cum-wfpill", prefs: (b, vw) => [{ dir: "up", limit: 90 }, { dir: "right", limit: vw * 0.5 }] },
    // The loose fallbacks, for when the tray or a row did not take them.
    {
      sel: "#cum-key-btn, #cum-save-chat, #cum-toc-btn, #cum-run-btn, #cum-run-ecourt, #cum-run-again, #cum-folder, #cum-runmargin-tab",
      loose: true,
      prefs: corner,
    },
  ];

  /** Away from the nearest edges: vertically first, then toward the middle. */
  function corner(b, vw, vh) {
    const top = (b.top + b.bottom) / 2 < vh / 2;
    const left = (b.left + b.right) / 2 < vw / 2;
    const sideways = { dir: left ? "right" : "left", limit: top ? Math.max(0, left ? vw - b.right - 8 : b.left - 8) : vw * 0.4 };
    // One at the top stays on its row, over the header rather than the chat.
    if (top) return [sideways];
    return [{ dir: "up", limit: 160 }, sideways];
  }

  // The tray's buttons, not its panels: a panel opened in line is meant to sit
  // where the native side panel does.
  function trayBox(tray) {
    const rects = [];
    // Measured by size, not by C.isVisible: a tray hidden under a menu
    // (HIDDEN) must still measure, or it would never be shown again.
    for (const b of tray.querySelectorAll(".cum-tray-slot > button")) {
      if (b.hidden) continue;
      const r = b.getBoundingClientRect();
      if (r.width >= 1 && r.height >= 1) rects.push(r);
    }
    return D.union(rects);
  }

  function ours(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (C.isOurs(n)) return true;
      if (n === document.body) return false;
    }
    return false;
  }

  // Shown on the screen: some size, and not faded out by itself or the
  // wrappers just above it (claude.ai's hover-revealed action bars).
  function shows(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    let n = el;
    for (let i = 0; i < 4 && n && n.nodeType === 1; i++, n = n.parentElement) {
      const cs = window.getComputedStyle(n);
      if (!cs || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
    }
    return true;
  }

  /**
   * What of claude.ai's is in a region: { controls: [rect], popover: bool }.
   * The topmost element that is not ours at each point decides it.
   */
  function survey(region) {
    const seen = new Set();
    const controls = [];
    let popover = false;
    for (const p of D.samplePoints(region, STEP)) {
      let stack;
      try {
        stack = document.elementsFromPoint(p.x, p.y);
      } catch (e) {
        continue;
      }
      const top = stack.find((el) => !ours(el));
      if (!top || top === document.documentElement || top === document.body) continue;
      if (!popover) {
        const pop = top.closest && top.closest(POPOVER);
        if (pop && !ours(pop)) popover = true;
      }
      const ctl = top.closest && top.closest(INTERACTIVE);
      if (!ctl || seen.has(ctl) || ours(ctl)) continue;
      seen.add(ctl);
      if (shows(ctl)) controls.push(ctl.getBoundingClientRect());
    }
    return { controls, popover };
  }

  const moved = new WeakMap(); // element -> { dx, dy, dir }

  function apply(el, dx, dy, dir) {
    const was = moved.get(el) || { dx: 0, dy: 0 };
    if (was.dx === dx && was.dy === dy) return;
    moved.set(el, { dx, dy, dir: dx || dy ? dir || null : null });
    el.style.translate = dx || dy ? `${dx}px ${dy}px` : "";
  }

  function shift(r, dx, dy) {
    return { left: r.left + dx, right: r.right + dx, top: r.top + dy, bottom: r.bottom + dy };
  }

  // How far left the tray looks first, before squeezing (then to the edge).
  const TRAY_NEAR = 320;

  function handleTray(el) {
    const T = window.CUMTray;
    if (!el.isConnected || el.hidden) return;
    const cs = window.getComputedStyle(el);
    if (!cs || cs.position !== "fixed" || cs.display === "none") {
      apply(el, 0, 0);
      el.classList.remove(HIDDEN);
      return;
    }
    // Its list open: the operator is using it; it stays as it is.
    if (T && T.isOpen && T.isOpen()) return;
    const now = trayBox(el);
    if (!now || now.right - now.left < 2 || now.bottom - now.top < 2) {
      el.classList.remove(HIDDEN);
      return;
    }
    const at = survey(now);
    el.classList.toggle(HIDDEN, at.popover);
    if (at.popover) return;

    const was = moved.get(el) || { dx: 0, dy: 0 };
    const levels = (T && T.levels) || 1;
    const cur = T && T.level ? T.level() : 0;
    const setLevel = (n) => T && T.squeeze && T.squeeze(n);
    // Each level's box where it would sit unmoved. Measured in one go, no
    // paint between, and the level put back.
    const boxes = [];
    for (let n = 0; n < levels; n++) {
      setLevel(n);
      const b = trayBox(el);
      boxes.push(b ? shift(b, -was.dx, -was.dy) : null);
    }
    setLevel(cur);
    if (!boxes[0]) return;
    // As built and clear where it belongs: back to that.
    if (!survey(boxes[0]).controls.length) {
      setLevel(0);
      return apply(el, 0, 0);
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const all = D.union(boxes.filter(Boolean));
    const around = survey(D.sweep(all, [{ dir: "left", limit: Math.max(0, all.left - 8) }], { w: vw, h: vh }));
    const p = D.squeeze(boxes, around.controls, { near: TRAY_NEAR, edge: 8 });
    setLevel(p.level);
    apply(el, Math.round(p.dx), 0, p.dir);
  }

  function handle(el, t) {
    if (t.tray) return handleTray(el);
    if (!el.isConnected || el.hidden || (t.skip && t.skip(el))) return;
    const cs = window.getComputedStyle(el);
    // Fixed only: one docked into a row or into the tray is placed by that.
    if (!cs || cs.position !== "fixed" || cs.display === "none") {
      apply(el, 0, 0);
      el.classList.remove(HIDDEN);
      return;
    }
    const now = t.box ? t.box(el) : el.getBoundingClientRect();
    if (!now || now.right - now.left < 2 || now.bottom - now.top < 2) {
      el.classList.remove(HIDDEN);
      return;
    }
    const was = moved.get(el) || { dx: 0, dy: 0 };
    const here = { left: now.left, right: now.right, top: now.top, bottom: now.bottom };
    const base = shift(here, -was.dx, -was.dy);
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // A menu or a modal over it: out of the way until that closes.
    const at = survey(here);
    el.classList.toggle(HIDDEN, at.popover);
    if (at.popover) return;

    const home = was.dx || was.dy ? survey(base) : at;
    if (!home.controls.length) return apply(el, 0, 0); // its own place is clear
    const prefs = t.prefs(base, vw, vh);
    // The spot found still is clear, and it was the first choice: it stays, so
    // a page scrolling under it does not make it jump. A fallback spot (the
    // tray dropped below the header) is looked at again every tick, so it
    // goes back the first way the moment that way has room.
    const first = prefs[0] && prefs[0].dir;
    if ((was.dx || was.dy) && !at.controls.length && was.dir === first) return;
    const around = survey(D.sweep(base, prefs, { w: vw, h: vh }));
    const p = D.plan(base, around.controls, prefs);
    // Nothing better than a fallback spot that is still clear: stay on it
    // (the same way again, or no way at all).
    if ((p.blocked || p.dir === was.dir) && (was.dx || was.dy) && !at.controls.length) return;
    apply(el, Math.round(p.dx), Math.round(p.dy), p.dir);
  }

  function tick() {
    for (const t of TARGETS) {
      let els;
      try {
        els = document.querySelectorAll(t.sel);
      } catch (e) {
        continue;
      }
      for (const el of els) {
        // A loose fallback that has since gone into the tray is the tray's.
        if (t.loose && el.closest("#cum-tray")) continue;
        try {
          handle(el, t);
        } catch (e) {
          /* the next tick tries again */
        }
      }
    }
  }

  setInterval(tick, TICK_MS);
  window.addEventListener("resize", () => setTimeout(tick, 50));
  setTimeout(tick, 400);

  window.CUMDodgeRun = { tick: tick };
})();
