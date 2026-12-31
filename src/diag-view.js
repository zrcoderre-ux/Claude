/**
 * Claude Usage Meter — the Options page's Diagnostics card (wiring).
 *
 * Shows, copies and saves the diagnostics log (src/diaglog.js). What it shows
 * is exactly what it hands over: every entry is scrubbed again here against
 * the key library and runs as they stand now, then rendered from that, so a
 * name the write-time scrub could not have known never reaches the screen or
 * the file either.
 */
(function () {
  "use strict";
  const DL = window.CUMDiagLog;
  const $ = (id) => document.getElementById(id);
  const list = $("diag-list");
  if (!DL || !list) return;
  const RUN_IDS_KEY = "cum_wf_run_ids";
  const RUN_PREFIX = "cum_wf_run_";

  function get(keys) {
    return new Promise((res) => {
      try {
        chrome.storage.local.get(keys, (o) => res(o || {}));
      } catch (e) {
        res({});
      }
    });
  }

  function runIdsKey() {
    const W = window.CUMWorkflow;
    return (W && W.RUN_IDS_KEY) || RUN_IDS_KEY;
  }
  function runKey(id) {
    const W = window.CUMWorkflow;
    return W && W.runKey ? W.runKey(id) : RUN_PREFIX + id;
  }

  // The export, built fresh: the log, re-scrubbed against every key, the master
  // key and every run as they are now.
  async function build() {
    const idsKey = runIdsKey();
    const base = await get([DL.PARTS_KEY, DL.KEY, DL.SALT_KEY, "cum_pseudo_keys", "cum_pseudo_master", idsKey]);
    const ids = base[idsKey] || [];
    const store = ids.length ? await get(ids.map(runKey)) : {};
    const runs = ids.map((id) => store[runKey(id)]).filter(Boolean);
    const parts = (base[DL.PARTS_KEY] || []).map(DL.partKey);
    const log = DL.readParts(Object.assign({}, base, parts.length ? await get(parts) : {}));
    const secrets = DL.secretsFrom(base.cum_pseudo_keys || {}, runs, base.cum_pseudo_master || null);
    // Only the runs the log mentions, so the file says nothing about the rest.
    const mentioned = new Set(log.map((e) => e && e.run).filter(Boolean));
    const named = runs.filter((r) => mentioned.has(DL.runHandle(r.id)));
    let version = "";
    try {
      version = chrome.runtime.getManifest().version;
    } catch (e) {
      /* left blank */
    }
    return DL.toExport(log, {
      secrets: secrets,
      runs: named,
      salt: base[DL.SALT_KEY] || "",
      extensionVersion: version,
      now: Date.now(),
    });
  }

  function note(text) {
    const n = $("diag-note");
    if (!n) return;
    n.textContent = text || "";
    n.hidden = !text;
  }

  let last = null;
  async function render() {
    last = await build();
    const q = (($("diag-filter") && $("diag-filter").value) || "").trim().toLowerCase();
    const lines = last.entries
      .slice()
      .reverse()
      .map((e) => DL.describe(e))
      .filter((l) => !q || l.toLowerCase().indexOf(q) !== -1);
    list.textContent = lines.slice(0, 600).join("\n");
    $("diag-empty").hidden = last.entries.length > 0;
    list.hidden = !last.entries.length;
    $("diag-count").textContent =
      last.entries.length + " entr" + (last.entries.length === 1 ? "y" : "ies") +
      (q ? " · " + lines.length + " shown" : "") +
      (lines.length > 600 ? " (newest 600 listed; Copy and Download carry all)" : "");
  }

  function fileName() {
    const d = new Date();
    const p = (n) => ("0" + n).slice(-2);
    return (
      "Claude Extension Diagnostics " + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      " " + p(d.getHours()) + p(d.getMinutes()) + ".json"
    );
  }

  $("diag-copy").addEventListener("click", async () => {
    const out = await build();
    const text = JSON.stringify(out, null, 1);
    try {
      await navigator.clipboard.writeText(text);
      note("Copied " + out.entries.length + " entries.");
    } catch (e) {
      note("Could not copy (" + ((e && e.message) || e) + ") — use Download instead.");
    }
  });
  $("diag-save").addEventListener("click", async () => {
    const out = await build();
    const blob = new Blob([JSON.stringify(out, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 5000);
    note("Saved " + out.entries.length + " entries as " + a.download + ".");
  });
  $("diag-clear").addEventListener("click", () => {
    if (!confirm("Clear the diagnostics log? This cannot be undone.")) return;
    try {
      chrome.storage.local.get(DL.PARTS_KEY, (o) => {
        const keys = ((o && o[DL.PARTS_KEY]) || []).map(DL.partKey);
        chrome.storage.local.remove(keys.concat([DL.PARTS_KEY, DL.KEY]), () => {
          note("Cleared.");
          render();
        });
      });
    } catch (e) {
      /* ignore */
    }
  });
  if ($("diag-filter")) $("diag-filter").addEventListener("input", () => render());

  // Kept current while the card is open.
  let soon = null;
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !Object.keys(changes).some((k) => k.indexOf(DL.PART_PREFIX) === 0)) return;
      const panel = document.querySelector('.panel[data-panel="diagnostics"]');
      if (panel && panel.hidden) return;
      clearTimeout(soon);
      soon = setTimeout(render, 500);
    });
  } catch (e) {
    /* refreshed on open instead */
  }
  const tab = $("tab-diagnostics");
  if (tab) tab.addEventListener("click", () => render());
  render();
})();
