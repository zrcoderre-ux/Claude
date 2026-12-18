/**
 * Claude Usage Meter — a run set up from PDF+'s Home (pure).
 *
 * The owner (November 2026): "Let's add integration with my Claude extension
 * too. I should be able to press a button to open the options tab and have it
 * automatically bring the hearing date and files up for me while I select the
 * workflow run." … "make sure that I can continue using the options page
 * normally too. Also make sure that this new method respects all existing
 * safeguards against accidental uploads."
 *
 * PDF+ knows where a hearing's case folder is on disk; Chrome will not let an
 * extension open a folder by its path. So PDF+ writes a REQUEST (case,
 * hearing date, the folder's path) into Downloads and opens claude.ai with a
 * bare marker (never the case's name, which claude.ai's own page would see);
 * the E-Court Suite's native host reads the request and serves that one
 * folder, read-only, to this extension (src/pdfplus-run.js); and Create run
 * on any workflow hands the folder to the run editor through THE SAME DOOR a
 * picked folder goes through (CUMWorkflowForm's takeFromPdfPlus → takePicked):
 * the LEAKS gate, the case-folder split (only Text Files go up, the key is
 * attached), the PDF question, the spreadsheet diversion and the caps all
 * apply as they do to Choose folder….
 *
 * Only the files that door could take are read across: what is under the
 * folder's Text Files, and every spreadsheet (a key candidate). The rest of
 * the folder — the originals — comes as empty STAND-INS carrying their paths,
 * so the gate and the split see the whole folder as a pick would, and a
 * stand-in that ever reached the documents is refused (standIns). The route
 * takes only a folder whose name carries a case number (a case folder), so
 * the ordinary walk, which would take everything, never runs on it.
 */
(function (root) {
  "use strict";

  const DD = root.CUMDropDir || (typeof require === "function" ? require("./dropdir.js") : null);

  // A request is for the moment it was made: an old one would hand a matter's
  // papers to whichever run is created next.
  const MAX_AGE_MS = 2 * 3600 * 1000;
  // What the native host sends of a file at a time (base64 under its 1 MB cap).
  const CHUNK = 700 * 1024;
  // The marker PDF+ opens claude.ai with.
  const MARKER = "#cum-pdfplus-run";
  const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  const str = (v) => (v == null ? "" : String(v));

  /**
   * The request as the host read it, checked: { ok, why, request }.
   * `why`: "none", "old", "bad". A request carries { version: 1, id, at,
   * caseNumber, caseName, motion, hearingDate (YYYY-MM-DD), folderName,
   * folderPath }.
   */
  function checkRequest(req, now) {
    if (!req || typeof req !== "object") return { ok: false, why: "none", request: null };
    const r = req;
    if (r.version !== 1 || !str(r.id) || !str(r.folderName) || !str(r.folderPath) || typeof r.at !== "number")
      return { ok: false, why: "bad", request: null };
    if (str(r.folderName).indexOf("/") !== -1 || str(r.folderName).indexOf("\\") !== -1)
      return { ok: false, why: "bad", request: null };
    if ((now == null ? Date.now() : now) - r.at > MAX_AGE_MS) return { ok: false, why: "old", request: null };
    const clean = {
      id: str(r.id),
      at: r.at,
      caseNumber: str(r.caseNumber).trim(),
      caseName: str(r.caseName).replace(/\s+/g, " ").trim(),
      motion: str(r.motion).replace(/\s+/g, " ").trim(),
      hearingDate: ISO_RE.test(str(r.hearingDate)) ? str(r.hearingDate) : "",
      folderName: str(r.folderName),
      folderPath: str(r.folderPath),
      // The workflow chosen from PDF+'s Claude menu, if one was: Options
      // presses its Create run itself (pdfplus-run.js, autoCreate).
      workflowId: /^[A-Za-z0-9_-]{1,80}$/.test(str(r.workflowId)) ? str(r.workflowId) : "",
      workflowName: str(r.workflowName).replace(/\s+/g, " ").trim().slice(0, 120),
      // The case's eCourt page (PDF+ 2026-11-25 on): the run's chats open in
      // the window it is open in, else a window of their own.
      ecourtUrl: /^https:\/\/civil\.lacourt\.org\/ecourt\//i.test(str(r.ecourtUrl)) ? str(r.ecourtUrl).slice(0, 2000) : "",
    };
    return { ok: true, why: "", request: clean };
  }

  /**
   * Whether a path the host listed is safe to take: inside the folder named
   * (`folderName/…`), with no "..", no empty segment, no backslash.
   */
  function safeRel(rel, folderName) {
    const p = str(rel);
    if (!p || p.indexOf("\\") !== -1) return false;
    const segs = p.split("/");
    if (segs.length < 2 || segs[0] !== str(folderName)) return false;
    return segs.every((s) => s && s !== "." && s !== "..");
  }

  /**
   * Whether a file's bytes are read across: one the run editor's door could
   * take from a case folder — under its Text Files (DD.isTextFilesDir), or a
   * spreadsheet anywhere (a key candidate, DD.isSpreadsheetName).
   */
  function needsBytes(rel) {
    const segs = str(rel).split("/");
    const name = segs[segs.length - 1];
    if (DD && DD.isSpreadsheetName(name)) return true;
    return segs.slice(1, -1).some((s) => (DD ? DD.isTextFilesDir(s) : /^text ?files$/i.test(s)));
  }

  /**
   * The text files a case folder's run would upload, for the owner to pick
   * from (the owner, 2026-12-18: "an option in claude run that lets me
   * manually select which text files get included in the upload. By default
   * it still sends them all"). `entries` are the host's listing ({ rel });
   * answers the rels under the folder's Text Files that would become
   * documents (no spreadsheet, which is a key candidate and never uploads,
   * and no junk), in path order, shown by their path below Text Files.
   */
  function textFileChoices(entries, folderName) {
    const out = [];
    for (const e of entries || []) {
      const rel = str(e && e.rel);
      if (!safeRel(rel, folderName) || !needsBytes(rel)) continue;
      const segs = rel.split("/");
      const name = segs[segs.length - 1];
      if (DD && (DD.isSpreadsheetName(name) || segs.some(DD.isJunkName))) continue;
      const at = segs.findIndex((s, i) => i > 0 && (DD ? DD.isTextFilesDir(s) : /^text ?files$/i.test(s)));
      out.push({ rel, label: segs.slice(at + 1).join("/") });
    }
    return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  }

  /**
   * The listing with the text files the owner unticked taken out: `chosen`
   * is the set of rels kept, or null for "all of them" (no pick was made).
   * Only a text file can be left out this way; the rest of the folder (its
   * key, its originals' stand-ins) still goes to the door whole, so the
   * LEAKS gate and the split see the folder as they always did.
   */
  function keepChosen(entries, folderName, chosen) {
    if (!chosen) return (entries || []).slice();
    const choices = new Set(textFileChoices(entries, folderName).map((c) => c.rel));
    return (entries || []).filter((e) => !choices.has(str(e && e.rel)) || chosen.has(str(e && e.rel)));
  }

  /** The stand-ins among a list of files (anything marked __cumStandIn). */
  function standIns(files) {
    return (files || []).filter((f) => f && f.__cumStandIn === true);
  }

  /** The offsets a file of `size` bytes is read at. */
  function chunkOffsets(size, chunk) {
    const c = chunk || CHUNK;
    const out = [];
    for (let o = 0; o < Math.max(1, size); o += c) out.push(o);
    return out;
  }

  /** "Fri, Nov 20" for a YYYY-MM-DD, or "". */
  function dayText(iso) {
    const m = str(iso).match(ISO_RE);
    if (!m) return "";
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  }

  /** The banner's words for a request. */
  function bannerText(req) {
    if (!req) return "";
    const who = req.caseName || req.folderName;
    const num = req.caseNumber && who.indexOf(req.caseNumber) === -1 ? " (" + req.caseNumber + ")" : "";
    const when = req.hearingDate ? ", hearing " + dayText(req.hearingDate) : "";
    const what = req.motion ? " · " + req.motion : "";
    if (req.again)
      return "Next run for " + who + num + when + what + ": setting up " + (req.workflowName || "the workflow chosen") +
        " — its papers come from " + req.folderName + " again, read afresh (anything added since included), through the same checks as Choose folder…." +
        (req.pasteText
          ? " The chat's ruling, as Claude wrote it (the fakes), is pasted in once the pseudonym key is attached."
          : req.paste
          ? " The chat had no ruling, so nothing is pasted."
          : "");
    if (req.workflowId)
      return "From PDF+: " + who + num + when + what + ". Setting up a run of " + (req.workflowName || "the workflow chosen") +
        " — its papers come from " + req.folderName + ", through the same checks as Choose folder….";
    return "From PDF+: " + who + num + when + what + ". Press Create run on the workflow to use — its papers come from " +
      req.folderName + ", through the same checks as Choose folder….";
  }

  // ---- a successive run of the same case, started from its chat -------------
  //
  // The owner (2026-12-02): "add a button in claude where the case
  // corresponds with a PDF+ case. Much like the ecourt button … a claude run
  // button. This way, I can do a successive claude run of the same case
  // without having to go back to PDF+" … "it is important that the source of
  // the documents uploaded are still from the PDF+ identified Text folder,
  // just as they are from a PDF+ run. That way, any additional documents I
  // have added to the folder will be included on the successive run."
  //
  // A run made from a PDF+ request keeps where it came from (its ORIGIN: the
  // request's id and the case's particulars, never the folder's path). Its
  // chat's Next run button makes an AGAIN request from that origin, kept in
  // storage (AGAIN_KEY) for the Options page the worker opens; that page
  // treats it as PDF+'s own request, reading the folder through the native
  // host by the ORIGINAL request's id (the host keeps the folders PDF+ named,
  // by id), so the folder is read afresh and anything added since comes too.

  const AGAIN_KEY = "cum_pdfplus_again";
  const AGAIN_MAX_AGE_MS = 10 * 60 * 1000;
  const ID_RE = /^[A-Za-z0-9_.:-]{1,120}$/;

  /** A run's PDF+ origin, checked, from a request or a stored origin; or null. */
  function originOf(src) {
    if (!src || typeof src !== "object") return null;
    const reqId = str(src.hostId || src.reqId || src.id);
    const folderName = str(src.folderName);
    if (!ID_RE.test(reqId) || !folderName || /[\\/]/.test(folderName)) return null;
    return {
      reqId,
      folderName,
      caseNumber: str(src.caseNumber).trim().slice(0, 60),
      caseName: str(src.caseName).replace(/\s+/g, " ").trim().slice(0, 200),
      motion: str(src.motion).replace(/\s+/g, " ").trim().slice(0, 200),
      hearingDate: ISO_RE.test(str(src.hearingDate)) ? str(src.hearingDate) : "",
      ecourtUrl: /^https:\/\/civil\.lacourt\.org\/ecourt\//i.test(str(src.ecourtUrl)) ? str(src.ecourtUrl).slice(0, 2000) : "",
    };
  }

  /**
   * The request the Next run button leaves for Options: the origin's case,
   * the workflow picked, whether to paste what was copied, and the chat's
   * window (where the run's chats should go). null without an origin or a
   * workflow.
   */
  function againRequest(origin, wf, opts) {
    const o = originOf(origin);
    const o2 = opts || {};
    const wfId = str(wf && wf.id);
    if (!o || !/^[A-Za-z0-9_-]{1,80}$/.test(wfId) || !ID_RE.test(str(o2.id))) return null;
    return Object.assign({}, o, {
      version: 1,
      again: true,
      id: str(o2.id),
      hostId: o.reqId,
      at: typeof o2.now === "number" ? o2.now : Date.now(),
      workflowId: wfId,
      workflowName: str(wf.name).replace(/\s+/g, " ").trim().slice(0, 120),
      paste: !!o2.paste,
      // The chat's ruling as Claude wrote it (the fakes), when Next run found
      // one; none, and nothing is pasted.
      pasteText: typeof o2.pasteText === "string" ? o2.pasteText.slice(0, PASTE_MAX) : "",
      windowId: typeof o2.windowId === "number" ? o2.windowId : null,
    });
  }
  const PASTE_MAX = 500000;

  /** The stored AGAIN request, checked: { ok, why, request } (why: none, old, bad). */
  function checkAgain(req, now) {
    if (!req || typeof req !== "object") return { ok: false, why: "none", request: null };
    if (req.version !== 1 || req.again !== true || typeof req.at !== "number" || !ID_RE.test(str(req.id)))
      return { ok: false, why: "bad", request: null };
    if ((now == null ? Date.now() : now) - req.at > AGAIN_MAX_AGE_MS) return { ok: false, why: "old", request: null };
    const o = originOf({ hostId: req.hostId, folderName: req.folderName, caseNumber: req.caseNumber, caseName: req.caseName,
      motion: req.motion, hearingDate: req.hearingDate, ecourtUrl: req.ecourtUrl });
    if (!o || !/^[A-Za-z0-9_-]{1,80}$/.test(str(req.workflowId))) return { ok: false, why: "bad", request: null };
    return {
      ok: true,
      why: "",
      request: Object.assign({}, o, {
        again: true,
        id: str(req.id),
        hostId: o.reqId,
        at: req.at,
        folderPath: "",
        workflowId: str(req.workflowId),
        workflowName: str(req.workflowName).replace(/\s+/g, " ").trim().slice(0, 120),
        paste: !!req.paste,
        pasteText: typeof req.pasteText === "string" ? req.pasteText.slice(0, PASTE_MAX) : "",
        windowId: typeof req.windowId === "number" ? req.windowId : null,
      }),
    };
  }

  /** What to say where the papers could not be brought over. */
  function failText(why, req) {
    const where = (req && req.folderName) || "the case folder";
    switch (why) {
      case "host":
        return "PDF+'s papers could not be brought over: the native host did not answer. Re-run the E-Court host's install.ps1 with this extension's id (see the README), then press the Claude button in PDF+ again. Nothing was added; Choose folder… still works.";
      case "gone":
        return where + " is not where PDF+ said it was (moved or renamed since?). Nothing was added; press the Claude button in PDF+ again, or use Choose folder….";
      case "nocase":
        return where + "'s name carries no case number, so it cannot be taken apart as a case folder — nothing was added. Use Choose folder… and pick its Text Files yourself.";
      case "standin":
        return "Nothing was added from " + where + ": one of its originals was about to go into the documents, which this route never allows. Use Choose folder….";
      case "norun":
        return "Open a run first: PDF+'s papers go into a run as it is created.";
      case "taken":
        return "PDF+'s request for " + where + " is no longer waiting: another Options tab took it, or PDF+ sent a newer one. Nothing was added to this run; look in the runs list for the one that has the papers, or press the Claude button in PDF+ again.";
      case "forgotten":
        return "The E-Court host does not know " + where + " any more (a host from before Next run, or its record was cleared). Nothing was added; press the Claude button in PDF+ for this case once, and Next run works from its chats after that.";
      case "noorigin":
        return "This run was not set up from PDF+ (or was set up before Next run existed), so there is no case folder to read again. Start it from PDF+'s Claude button.";
      case "noworkflow":
        return "The workflow chosen in PDF+" + (req && req.workflowName ? " (" + req.workflowName + ")" : "") +
          " is not here any more. Press Create run on the workflow to use — " + where + "'s papers still come with it.";
      default:
        return "PDF+'s papers could not be brought over (" + str(why) + "). Nothing was added; Choose folder… still works.";
    }
  }

  const api = { MAX_AGE_MS, CHUNK, MARKER, AGAIN_KEY, AGAIN_MAX_AGE_MS, originOf, againRequest, checkAgain, checkRequest, safeRel, needsBytes, textFileChoices, keepChosen, standIns, chunkOffsets, dayText, bannerText, failText };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CUMPdfPlusRun = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
