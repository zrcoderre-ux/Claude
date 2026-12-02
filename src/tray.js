/**
 * Claude Usage Meter — the button tray beside claude.ai's own sidebar toggle
 * (ISOLATED world content script).
 *
 * The owner's spec, verbatim in spirit: the extension's Save, Bookmark and Run
 * buttons sit NEXT TO the native top-right sidebar control, in both sidebar
 * states; the Bookmark and Run panels open IN LINE with the buttons — panel
 * tops level with the button row, the way the native sidebar panel opens —
 * and an open panel shifts the rest of the row over.
 *
 * The tray therefore cannot be absolutely fixed: Cowork's sidebar toggle
 * moves left by the sidebar's own width when the sidebar opens, and a fixed
 * button sat on top of the toggle in one state and inside the sidebar in the
 * other. The tray re-anchors to wherever the toggle is on a timer, falling
 * back to the header cluster's left edge (Chat has no sidebar toggle), and to
 * the top-right corner when the page offers neither.
 *
 * Layout does the shifting for free: the tray is one flex row pinned by its
 * RIGHT edge, each feature is a slot holding [button][panel], and a panel
 * appearing widens the tray leftward — the buttons to its left move over,
 * the edge beside the native control never does. The geometry decisions live
 * in src/panelbar.js, pure and tested.
 */
(function () {
  "use strict";

  const C = window.CUMComposer;
  const H = window.CUMHeaderSlot;
  const P = window.CUMPanelBar;
  if (!C || !P) return;

  const ID = "cum-tray";
  // Left to right. The key leads: it is the control you check BEFORE you read
  // or copy anything on a translated page, and Save is the one you reach for
  // after.
  // "more" is the overflow button the tray folds up to (squeeze level 2).
  const ORDER = ["key", "save", "files", "toc", "ecourt", "again", "run", "folder", "more"];
  const TICK_MS = 1000;

  // Squeezing, so the tray stays on its row rather than dropping over the
  // conversation (the owner, December 2026: "the claude extension buttons are
  // floating down and obstructing the text in the claude chat. They should
  // shrink or collapse or something but stay at their intended height").
  // 0: as built; 1: icons only; 2: one "⋯" button that opens the rest as a
  // list under it. src/dodge-run.js picks the level (CUMDodge.squeeze).
  const LEVELS = ["", "cum-tray-compact", "cum-tray-collapsed"];
  const OPEN = "cum-tray-open";
  let level = 0;

  let tray = null;
  const slots = {};
  let more = null;

  function build() {
    if (tray && tray.isConnected) return tray;
    tray = document.getElementById(ID);
    if (!tray) {
      tray = document.createElement("div");
      tray.id = ID;
      for (const name of ORDER) {
        const s = document.createElement("div");
        s.className = "cum-tray-slot";
        s.dataset.slot = name;
        tray.appendChild(s);
        slots[name] = s;
      }
    } else {
      for (const s of tray.querySelectorAll(".cum-tray-slot")) slots[s.dataset.slot] = s;
    }
    if (!slots.more) {
      const s = document.createElement("div");
      s.className = "cum-tray-slot";
      s.dataset.slot = "more";
      tray.appendChild(s);
      slots.more = s;
    }
    if (!more || !more.isConnected) {
      more = slots.more.querySelector("#cum-tray-more");
      if (!more) {
        more = document.createElement("button");
        more.id = "cum-tray-more";
        more.type = "button";
        more.title = "This extension's buttons (folded up to keep clear of claude.ai's own)";
        more.setAttribute("aria-haspopup", "true");
        more.setAttribute("aria-expanded", "false");
        more.textContent = "\u22ef";
        slots.more.appendChild(more);
      }
      more.addEventListener("click", (e) => {
        e.stopPropagation();
        setOpen(!tray.classList.contains(OPEN));
      });
    }
    (document.body || document.documentElement).appendChild(tray);
    return tray;
  }

  // ---- the folded-up tray's list ---------------------------------------------
  function setOpen(on) {
    if (!tray) return;
    on = !!on && level === 2;
    tray.classList.toggle(OPEN, on);
    if (more) more.setAttribute("aria-expanded", on ? "true" : "false");
  }
  function isOpen() {
    return !!(tray && tray.classList.contains(OPEN));
  }
  // A slot holding an open panel (anything shown beside its button) stays
  // out when the tray is folded: the panel is in use.
  function markBusy() {
    for (const name of ORDER) {
      const s = slots[name];
      if (!s || name === "more") continue;
      let busy = false;
      for (let i = 0; i < s.children.length; i++) {
        const c = s.children[i];
        if (c.tagName !== "BUTTON" && !c.hidden && c.getBoundingClientRect().width > 0) busy = true;
      }
      s.classList.toggle("cum-tray-busy", busy);
    }
  }
  /** Set the squeeze level (0 as built, 1 icons only, 2 folded to "⋯"). */
  function squeeze(n) {
    build();
    n = Math.max(0, Math.min(LEVELS.length - 1, Number(n) || 0));
    if (n === level) return;
    level = n;
    LEVELS.forEach((cls, i) => cls && tray.classList.toggle(cls, i === n));
    if (n !== 2) setOpen(false);
    else markBusy();
  }
  document.addEventListener(
    "click",
    (e) => {
      if (!isOpen()) return;
      // A click away closes the list; so does a click on one of its buttons,
      // once that button has done its work, unless it opened a panel.
      if (!tray.contains(e.target)) return setOpen(false);
      if (more && more.contains(e.target)) return;
      setTimeout(() => {
        markBusy();
        const s = e.target.closest && e.target.closest(".cum-tray-slot");
        if (!s || !s.classList.contains("cum-tray-busy")) setOpen(false);
      }, 150);
    },
    true
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && isOpen()) setOpen(false);
    },
    true
  );

  // The control the tray anchors to: the right sidebar's toggle where there
  // is one (Cowork), else the leftmost control of the header's own cluster
  // (Chat), else nothing — panelbar's fallback corner takes it from there.
  function anchorRect() {
    try {
      const side = H && H.sidebarToggle();
      if (side) {
        const r = side.getBoundingClientRect();
        return { left: r.left, top: r.top };
      }
    } catch (e) {
      /* the cluster below is the fallback */
    }
    try {
      const cl = H && H.cluster();
      if (cl && cl.length) return { left: cl[0].left, top: cl[0].top };
    } catch (e) {
      /* the corner is the last resort */
    }
    return null;
  }

  // How far LEFT of its anchor the tray is displaced — claimed by name, one
  // claim per panel that occupies the right column (the bookmark panel
  // standing in for the closed sidebar; the run console dragged up in line
  // with the buttons). The largest single claim applies — the panels sit at
  // the same right edge, so the tray clears the widest one and has cleared
  // them all.
  let extraRight = 0;
  const extras = {};
  function offset(name, px) {
    extras[name] = Math.max(0, Number(px) || 0);
    let want = 0;
    for (const k of Object.keys(extras)) want = Math.max(want, extras[k]);
    extraRight = want;
    position();
  }

  function position() {
    if (!tray) return;
    if (level === 2) markBusy();
    const at = P.trayPlace(window.innerWidth, anchorRect());
    tray.style.top = at.top + "px";
    tray.style.right = at.right + extraRight + "px";
  }

  // ---- pushing the CHAT over, the way the native panel does ----------------
  // Panels register how much room they need; the chat is shifted by the
  // largest single claim (never a sum — see CUMPanelBar.chatReserve, which
  // computes each claim). Applied as a margin on claude.ai's own app root,
  // and taken back off the same element it was put on, even when the SPA has
  // rebuilt and the root has changed since.
  const reserves = {};
  let reservedOn = null;
  function reserve(name, px) {
    reserves[name] = Math.max(0, Number(px) || 0);
    let want = 0;
    for (const k of Object.keys(reserves)) want = Math.max(want, reserves[k]);
    let root = null;
    try {
      root = H && H.appRoot ? H.appRoot() : null;
    } catch (e) {
      root = null;
    }
    if (reservedOn && reservedOn !== root) {
      try {
        reservedOn.style.removeProperty("margin-right");
      } catch (e) {
        /* the old root is gone with the page it belonged to */
      }
      reservedOn = null;
    }
    if (!root) return;
    try {
      if (want > 0) {
        root.style.setProperty("margin-right", want + "px");
        reservedOn = root;
      } else {
        root.style.removeProperty("margin-right");
        reservedOn = null;
      }
    } catch (e) {
      /* ignore */
    }
  }

  /**
   * Put a feature's pieces in its slot, in the order given — the button, and
   * (for the panel features) the panel beside it. Idempotent per tick; nodes
   * already in place are left alone, so focus and scroll inside an open panel
   * survive the re-assertion. Visibility stays each module's own business —
   * a hidden button or panel takes no space in the row.
   */
  function put(name) {
    build();
    const s = slots[name];
    if (!s) return;
    const nodes = Array.prototype.slice.call(arguments, 1).filter(Boolean);
    nodes.forEach((node, i) => {
      if (node.parentElement !== s || s.children[i] !== node) {
        const before = s.children[i] || null;
        s.insertBefore(node, before);
      }
    });
    position();
  }

  setInterval(position, TICK_MS);
  window.addEventListener("resize", position);

  window.CUMTray = {
    put: put,
    position: position,
    reserve: reserve,
    offset: offset,
    squeeze: squeeze,
    level: () => level,
    levels: LEVELS.length,
    isOpen: isOpen,
  };
})();
