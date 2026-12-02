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

  // What moves, and which ways. The tray first slides further left along the
  // header (past Share, the chat's menu), and drops below the header only when
  // that would take it past the middle of the window. The corners move toward
  // the middle of the window, upward first.
  const TARGETS = [
    {
      sel: "#cum-tray",
      box: trayBox,
      prefs: (b, vw) => [
        { dir: "left", limit: Math.max(0, b.left - vw * 0.3) },
        { dir: "down", limit: 140 },
      ],
    },
    { sel: "#cum-root", skip: (el) => el.classList.contains("cum-dragging"), prefs: () => [{ dir: "up", limit: 260 }] },
    { sel: "#cum-wfpill", prefs: (b, vw) => [{ dir: "up", limit: 90 }, { dir: "right", limit: vw * 0.5 }] },
    // The loose fallbacks, for when the tray or a row did not take them.
    {
      sel: "#cum-key-btn, #cum-save-chat, #cum-toc-btn, #cum-run-btn, #cum-run-ecourt, #cum-folder, #cum-runmargin-tab",
      loose: true,
      prefs: corner,
    },
  ];

  /** Away from the nearest edges: vertically first, then toward the middle. */
  function corner(b, vw, vh) {
    const top = (b.top + b.bottom) / 2 < vh / 2;
    const left = (b.left + b.right) / 2 < vw / 2;
    return [
      { dir: top ? "down" : "up", limit: 160 },
      { dir: left ? "right" : "left", limit: vw * 0.4 },
    ];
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

  const moved = new WeakMap(); // element -> { dx, dy }

  function apply(el, dx, dy) {
    const was = moved.get(el) || { dx: 0, dy: 0 };
    if (was.dx === dx && was.dy === dy) return;
    moved.set(el, { dx, dy });
    el.style.translate = dx || dy ? `${dx}px ${dy}px` : "";
  }

  function shift(r, dx, dy) {
    return { left: r.left + dx, right: r.right + dx, top: r.top + dy, bottom: r.bottom + dy };
  }

  function handle(el, t) {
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
    if ((was.dx || was.dy) && !at.controls.length) return; // the spot found still is
    const prefs = t.prefs(base, vw, vh);
    const around = survey(D.sweep(base, prefs, { w: vw, h: vh }));
    const p = D.plan(base, around.controls, prefs);
    apply(el, Math.round(p.dx), Math.round(p.dy));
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
