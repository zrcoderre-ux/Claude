const test = require("node:test");
const assert = require("node:assert");
const K = require("../src/cowork.js");

// The menu is headed "Permission mode" and has two rows (owner's report,
// October 2026): Manual, "Claude asks before using new tools or opening new
// sites", and Auto, "Claude runs on its own and pauses to ask if anything looks
// unsafe". Skip all approvals is gone.

test("a mode is read from the label claude.ai actually renders", () => {
  assert.equal(K.modeFromLabel("Manual"), "manual");
  assert.equal(K.modeFromLabel("Auto"), "auto");
  // The names it wore before still mean the same modes.
  assert.equal(K.modeFromLabel("Manually approve"), "manual");
  assert.equal(K.modeFromLabel("Automatically approve"), "auto");
  // A page still saying Skip is a page this no longer recognises — read as
  // nothing, never quietly as some other mode.
  assert.equal(K.modeFromLabel("Skip all approvals"), "");
});

test("the menu row runs the name into its description, so a row is matched by prefix", () => {
  // The rows as the owner read them off the live menu, name and description
  // run together the way textContent gives them.
  const manual = "ManualClaude asks before using new tools or opening new sites";
  const auto = "AutoClaude runs on its own and pauses to ask if anything looks unsafe";
  assert.equal(K.rowIsMode(manual, "manual"), true);
  assert.equal(K.rowIsMode(auto, "auto"), true);
  assert.equal(K.rowIsMode(manual, "auto"), false);
  assert.equal(K.rowIsMode(auto, "manual"), false);
  // The old rows still match their modes.
  assert.equal(K.rowIsMode("Manually approveClaude pauses so you can approve each action", "manual"), true);
  assert.equal(K.rowIsMode("Automatically approveClaude runs on its own and pauses to ask", "auto"), true);
});

test("a description that mentions another mode doesn't steal the row", () => {
  // A substring test would find "auto" in this one. Only the opening words count.
  assert.equal(K.rowIsMode("ManualUnlike Auto, Claude waits for you", "auto"), false);
  assert.equal(K.rowIsMode("ManualUnlike Auto, Claude waits for you", "manual"), true);
  assert.equal(K.modeFromLabel("Manually approveUnlike automatically approve, Claude waits"), "manual");
});

test("the current short names are whole words on a label — never a prefix", () => {
  // Every visible control's label is read while hunting for the trigger; a
  // prefix "auto" would make an Autosave button the permission control.
  assert.equal(K.modeFromLabel("Autosave"), "");
  assert.equal(K.modeFromLabel("Automatic retries"), "");
  assert.equal(K.modeFromLabel("Manuals and guides"), "");
});

test("the short form on the trigger, and a stored key, both read back", () => {
  assert.equal(K.modeFromLabel("Auto"), "auto");
  assert.equal(K.modeFromLabel("auto"), "auto");
  assert.equal(K.modeFromLabel("manual"), "manual");
});

test("a stored Skip reads as Auto, the nearest mode left", () => {
  // A job, chat, step or popup default saved when Skip existed asked for
  // Claude to work unattended. Reading it as "leave it" would drop the send
  // back onto Manual — the thing the setting was there to get away from.
  assert.equal(K.modeFromStored("skip"), "auto");
  assert.equal(K.modeFromStored("Skip all approvals"), "auto");
  assert.equal(K.modeFromStored("manual"), "manual");
  assert.equal(K.modeFromStored("Auto"), "auto");
  assert.equal(K.modeFromStored(""), "");
  assert.equal(K.modeFromStored(null), "");
  assert.equal(K.modeFromStored("whatever"), "");
  // Everything that reads a setting goes through it.
  assert.equal(K.effectiveApproval("skip", ""), "auto");
  assert.equal(K.effectiveApproval("", "skip"), "auto");
  assert.equal(K.coworkSettings({ approval: "skip" }).approval, "auto");
  assert.equal(K.describeMode("skip"), "Auto");
  assert.equal(K.reconcile("skip", "Manual"), "set");
  assert.equal(K.reconcile("skip", "Auto"), "ok");
  assert.equal(K.rowIsMode("AutoClaude runs on its own", "skip"), true);
  assert.equal(K.approvalTook({ triggerText: "Auto" }, "skip"), true);
});

test("anything unrecognised is 'leave it alone', never a guess", () => {
  assert.equal(K.modeFromLabel(""), "");
  assert.equal(K.modeFromLabel(null), "");
  assert.equal(K.modeFromLabel(undefined), "");
  assert.equal(K.modeFromLabel("Model: Opus 5 High"), "");
  assert.equal(K.modeFromLabel("approve"), "");
});

test("whitespace and case in the page's markup don't matter", () => {
  assert.equal(K.modeFromLabel("  automatically   approve  "), "auto");
  assert.equal(K.modeFromLabel("  MANUAL "), "manual");
});

test("a label round-trips back out for finding the control", () => {
  for (const m of K.MODES) assert.equal(K.modeFromLabel(K.labelForMode(m.key)), m.key);
  assert.equal(K.labelForMode(""), "");
  assert.equal(K.labelForMode("nonsense"), "");
});

test("an unset mode describes itself as leaving the page alone", () => {
  assert.equal(K.describeMode(""), "Leave as-is");
  assert.equal(K.describeMode("manual"), "Manual");
  assert.equal(K.describeMode("auto"), "Auto");
});

test("the picker offers 'leave as-is' first, the way the model select does", () => {
  const opts = K.modeOptions();
  assert.equal(opts.length, 3);
  assert.equal(opts[0].value, "");
  assert.deepEqual(
    opts.slice(1).map((o) => [o.value, o.label]),
    [
      ["manual", "Manual"],
      ["auto", "Auto"],
    ]
  );
});

test("rowIsMode asks the prefix question the other way round", () => {
  const row = "AutoClaude runs on its own and pauses to ask if anything looks unsafe";
  assert.equal(K.rowIsMode(row, "auto"), true);
  assert.equal(K.rowIsMode(row, "manual"), false);
  assert.equal(K.rowIsMode(row, ""), false);
  assert.equal(K.rowIsMode("", "auto"), false);
  // The menu's own heading is not a row for either mode.
  assert.equal(K.rowIsMode("Permission mode", "manual"), false);
  assert.equal(K.rowIsMode("Permission mode", "auto"), false);
});

// ---- reconcile ------------------------------------------------------------

test("a job that didn't ask never moves the control", () => {
  assert.equal(K.reconcile("", "Automatically approve"), "inherit");
  assert.equal(K.reconcile(null, "Manually approve"), "inherit");
  // Not even when there's no control at all: nothing was asked for.
  assert.equal(K.reconcile("", ""), "inherit");
});

test("a job already on its mode is left alone", () => {
  assert.equal(K.reconcile("auto", "Automatically approve"), "ok");
  assert.equal(K.reconcile("manual", "Manually approve"), "ok");
});

test("a job on the wrong mode says so", () => {
  assert.equal(K.reconcile("manual", "Automatically approve"), "set");
  assert.equal(K.reconcile("skip", "Manually approve"), "set");
});

test("a job that asked, on a page with no approval control, is NOT quietly ok", () => {
  // The mode is sticky and invisible in the url, so this is the case that would
  // otherwise send in whatever mode the tab happened to be left in.
  assert.equal(K.reconcile("manual", ""), "unknown");
  assert.equal(K.reconcile("skip", null), "unknown");
});

test("the note is empty when nothing happened and loud when it didn't", () => {
  assert.equal(K.reconcileNote("", "Automatically approve"), "");
  assert.equal(K.reconcileNote("auto", "Automatically approve"), "");
  assert.match(K.reconcileNote("manual", "Auto"), /permission mode set to Manual/);
  assert.match(K.reconcileNote("manual", ""), /shows no permission-mode control/);
});

// ---- the surface ----------------------------------------------------------

test("the toggle's two radios are read by their whole label", () => {
  assert.equal(K.surfaceFromLabel("Chat"), "chat");
  assert.equal(K.surfaceFromLabel("Cowork"), "cowork");
  assert.equal(K.surfaceFromLabel("cowork"), "cowork");
  assert.equal(K.surfaceFromLabel("  Cowork  "), "cowork");
});

test("the ways a person writes co-work all land on the same surface", () => {
  assert.equal(K.surfaceFromLabel("co-work"), "cowork");
  assert.equal(K.surfaceFromLabel("Co Work"), "cowork");
});

test("a surface is not guessed from a longer string", () => {
  // Unlike the approval rows, nothing is appended to a radio's label, so a
  // prefix test here would match the whole toggle ("ChatCowork").
  assert.equal(K.surfaceFromLabel("ChatCowork"), "");
  assert.equal(K.surfaceFromLabel("Chat with Claude"), "");
  assert.equal(K.surfaceFromLabel(""), "");
  assert.equal(K.surfaceFromLabel(null), "");
});

test("a surface round-trips", () => {
  for (const s of K.SURFACES) assert.equal(K.surfaceFromLabel(K.labelForSurface(s.key)), s.key);
  assert.equal(K.labelForSurface("nonsense"), "");
});

test("reconcileSurface answers the same four ways", () => {
  assert.equal(K.reconcileSurface("", "Chat"), "inherit");
  assert.equal(K.reconcileSurface("chat", "Chat"), "ok");
  assert.equal(K.reconcileSurface("cowork", "Chat"), "set");
  // No toggle on the page: ordinary, not a failure — it only exists on the
  // composer home, so a job resuming a conversation never had a choice.
  assert.equal(K.reconcileSurface("cowork", ""), "unknown");
});

test("approval only applies where an approval control exists", () => {
  assert.equal(K.approvalApplies("cowork", "Chat"), true);
  assert.equal(K.approvalApplies("chat", "Cowork"), false);
  // Unset surface: go by what the page is actually on.
  assert.equal(K.approvalApplies("", "Cowork"), true);
  assert.equal(K.approvalApplies("", "Chat"), false);
  assert.equal(K.approvalApplies("", ""), false);
});

test("moving the toggle and failing to move it back is said out loud", () => {
  // The choice is remembered for the account, not the tab, so a silent change
  // reaches the next window the user opens by hand.
  assert.match(K.surfaceLeftNote("chat", false), /next new tab/);
  assert.match(K.surfaceLeftNote("chat", false), /Chat/);
  assert.equal(K.surfaceLeftNote("chat", true), "");
  assert.equal(K.surfaceLeftNote("", false), "");
});

// ---- addresses ------------------------------------------------------------

test("a cowork session id is not a uuid and is read anyway", () => {
  assert.equal(
    K.sessionId("/cowork/cse_011f5HCzaWWJ2hm19v6NuQmN"),
    "cse_011f5HCzaWWJ2hm19v6NuQmN"
  );
  assert.equal(
    K.sessionId("https://claude.ai/cowork/cse_011f5HCzaWWJ2hm19v6NuQmN"),
    "cse_011f5HCzaWWJ2hm19v6NuQmN"
  );
});

test("a project address is not a session", () => {
  assert.equal(K.sessionId("/cowork/project/019f3fcd-9b35-7715-b2cc-b227512b5459"), null);
  assert.equal(K.sessionId("/new"), null);
  assert.equal(K.sessionId("/chat/019f3fcd-9b35-7715-b2cc-b227512b5459"), null);
  assert.equal(K.sessionId(""), null);
});

test("both cowork shapes read as cowork, and nothing else does", () => {
  assert.equal(K.isCoworkUrl("/cowork/cse_011f5HCzaWWJ2hm19v6NuQmN"), true);
  assert.equal(K.isCoworkUrl("/cowork/project/019f3fcd-9b35-7715-b2cc-b227512b5459"), true);
  assert.equal(K.isCoworkUrl("https://claude.ai/cowork/"), true);
  assert.equal(K.isCoworkUrl("/new"), false);
  assert.equal(K.isCoworkUrl("/chat/abc"), false);
  // Not a prefix match on some other path that merely starts with the letters.
  assert.equal(K.isCoworkUrl("/coworkers"), false);
});

// ---- projects -------------------------------------------------------------

test("a project row matches on its name, since the row carries no uuid", () => {
  assert.equal(K.projectRowMatches("Draft Tentative Rulings", "Draft Tentative Rulings"), true);
  assert.equal(K.projectRowMatches("draft tentative rulings", "Draft Tentative Rulings"), true);
  assert.equal(K.projectRowMatches("Cutlist", "Card Game Player"), false);
});

test("a badge after the name is tolerated; a different project is not", () => {
  assert.equal(K.projectRowMatches("Cutlist  Pinned", "Cutlist"), true);
  assert.equal(K.projectRowMatches("Cutlist Two", "Cutlist"), true);
  // A name that only appears partway in isn't this row.
  assert.equal(K.projectRowMatches("My Cutlist", "Cutlist"), false);
});

test("a long tail after the name stops counting as the same project", () => {
  assert.equal(
    K.projectRowMatches("Cutlist" + " and a great deal of other text besides", "Cutlist"),
    false
  );
});

test("nothing matches an empty name — an unset project must not pick a row", () => {
  assert.equal(K.projectRowMatches("Cutlist", ""), false);
  assert.equal(K.projectRowMatches("Cutlist", null), false);
  assert.equal(K.projectRowMatches("", "Cutlist"), false);
});

test("a stored name carrying the sidebar expander's label still finds its project", () => {
  // The sidebar scrape concatenates the row's "Toggle chats for <name>"
  // control label straight onto the title — seamlessly, no word boundary —
  // and names stored before the scrape learned that label carry it forever.
  // Matching (and the filter, via wantedProjectName) must see through it.
  const corrupted = "Draft Tentative RulingsToggle chats for Draft Tentative Rulings";
  assert.equal(K.wantedProjectName(corrupted), "Draft Tentative Rulings");
  assert.equal(K.wantedProjectName("Plain Name"), "Plain Name");
  assert.equal(K.wantedProjectName(null), "");
  assert.equal(K.projectRowMatches("Draft Tentative Rulings", corrupted), true);
  assert.equal(K.projectTriggerIs("Draft Tentative Rulings", corrupted), true);
  // A different project is still not this one, cleaned or not.
  assert.equal(K.projectRowMatches("Cutlist", corrupted), false);
});

test("the two rows that navigate away are not projects", () => {
  assert.equal(K.isProjectRow("Create new project"), false);
  assert.equal(K.isProjectRow("View all projects"), false);
  assert.equal(K.isProjectRow("Draft Tentative Rulings"), true);
  assert.equal(K.isProjectRow(""), false);
});

test("a menu still saying Loading is a late list, not an empty one", () => {
  // Exactly what the live run's report carried: twelve skeleton rows, no
  // filter box, and a stand-down that blamed the project.
  assert.equal(K.menuStillLoading("Loading".repeat(12)), true);
  assert.equal(K.menuStillLoading("Loading Loading Loading"), true);
  assert.equal(K.menuStillLoading("Loading projects"), true);
  assert.equal(K.menuStillLoading("Search projects Loading Loading"), true);
  // A menu that has rendered nothing at all has not answered either.
  assert.equal(K.menuStillLoading(""), true);
  assert.equal(K.menuStillLoading("   "), true);
  assert.equal(K.menuStillLoading(null), true);
});

test("placeholders in a background tab are not a menu to wait on", () => {
  // Confirmed live: the list loads with the tab in front and never behind, so
  // this pair is the one state where patience is the wrong answer.
  assert.equal(K.menuNeedsTheTab("hidden", "Loading".repeat(12)), true);
  assert.equal(K.menuNeedsTheTab("prerender", "Loading"), true);
  assert.equal(K.menuNeedsTheTab("", "Loading"), true);
  // In front, a slow list is just a slow list — waiting is exactly right.
  assert.equal(K.menuNeedsTheTab("visible", "Loading".repeat(12)), false);
  // And a menu with rows in it needs nothing at all.
  assert.equal(K.menuNeedsTheTab("hidden", "Draft Tentative RulingsCutlist"), false);
});

test("placeholders in a tab that IS on screen are the rung after visibility", () => {
  // The owner's report after the first fix: the list comes when the tab has
  // FOCUS. So a visible tab still showing placeholders is what asks for it...
  assert.equal(K.menuNeedsFocus("visible", "Loading".repeat(12)), true);
  assert.equal(K.menuNeedsFocus("visible", ""), true);
  // ...a hidden one is menuNeedsTheTab's problem, not this one's...
  assert.equal(K.menuNeedsFocus("hidden", "Loading".repeat(12)), false);
  assert.equal(K.menuNeedsFocus("", "Loading"), false);
  // ...and a menu with rows needs nothing.
  assert.equal(K.menuNeedsFocus("visible", "Draft Tentative RulingsCutlist"), false);
});

test("how a tab gets looked at depends on where the screen is", () => {
  const focusedWin = { id: 7, focused: true };
  // Already on screen in its window: nothing to do.
  assert.equal(K.tabRemedy({ active: true, windowId: 7 }, focusedWin), "none");
  // Behind the tab being worked in: never switch that tab — move this one out
  // into a window of its own.
  assert.equal(K.tabRemedy({ active: false, windowId: 7 }, focusedWin), "own-window");
  // In some other window: make it that window's visible tab; nothing the user
  // is looking at moves.
  assert.equal(K.tabRemedy({ active: false, windowId: 3 }, focusedWin), "activate");
  // Chrome not in front at all: the last-focused window isn't being worked
  // in, so activating is safe there too.
  assert.equal(K.tabRemedy({ active: false, windowId: 7 }, { id: 7, focused: false }), "activate");
  assert.equal(K.tabRemedy({ active: false, windowId: 7 }, null), "activate");
  assert.equal(K.tabRemedy(null, focusedWin), "activate");
});

test("the popup's Cowork settings normalise to a mode key and a boolean", () => {
  assert.deepEqual(K.coworkSettings(null), { approval: "", borrowFocus: false, runAuto: true });
  assert.deepEqual(K.coworkSettings({}), { approval: "", borrowFocus: false, runAuto: true });
  assert.deepEqual(K.coworkSettings({ approval: "auto", borrowFocus: true, runAuto: false }), {
    approval: "auto",
    borrowFocus: true,
    runAuto: false,
  });
  // A label stored instead of a key still names the mode; junk names nothing.
  assert.equal(K.coworkSettings({ approval: "Manual" }).approval, "manual");
  assert.equal(K.coworkSettings({ approval: "Automatically approve" }).approval, "auto");
  assert.equal(K.coworkSettings({ approval: "whatever" }).approval, "");
  // Only a real true switches focus-borrowing on.
  assert.equal(K.coworkSettings({ borrowFocus: 1 }).borrowFocus, false);
  assert.equal(K.coworkSettings({ borrowFocus: "true" }).borrowFocus, false);
  assert.equal(K.COWORK_KEY, "cum_cowork");
});

// ---- a run starts on Auto ---------------------------------------------------
//
// A new session comes up on whatever approval mode claude.ai chooses, and a
// run that lands on Manually approve stalls on its first tool call with nobody
// there to click. The rule moves Manual to Auto at a run's first message into a
// conversation, and does nothing else.

test("runs start on Auto unless the popup's switch says otherwise", () => {
  // On by default — the owner asked for it — and only a real false turns it off.
  assert.equal(K.coworkSettings({}).runAuto, true);
  assert.equal(K.coworkSettings({ runAuto: true }).runAuto, true);
  assert.equal(K.coworkSettings({ runAuto: false }).runAuto, false);
  assert.equal(K.coworkSettings({ runAuto: 0 }).runAuto, true);
});

test("the run rule applies only at a run's start, only where nothing asked, only while on", () => {
  assert.equal(K.runRuleApplies("", true, true), true);
  assert.equal(K.runRuleApplies(null, true, undefined), true);
  // A mode someone chose — the step's, the chat's, the popup's default — is
  // applied as chosen; the rule replaces "leave it", it never overrides a setting.
  assert.equal(K.runRuleApplies("manual", true, true), false);
  assert.equal(K.runRuleApplies("Skip all approvals", true, true), false);
  assert.equal(K.runRuleApplies("auto", true, true), false);
  // Not the run's first message into this conversation: a mode switched by
  // hand mid-run stays where it was put. And scheduled sends never say runStart.
  assert.equal(K.runRuleApplies("", false, true), false);
  assert.equal(K.runRuleApplies("", undefined, true), false);
  // Switched off in the popup.
  assert.equal(K.runRuleApplies("", true, false), false);
  // Junk asked is nothing asked.
  assert.equal(K.runRuleApplies("whatever", true, true), true);
});

test("the run rule moves Manual to Auto and nothing else", () => {
  const manual = K.runApproval("Manual");
  assert.equal(manual.mode, "auto");
  assert.match(manual.why, /switched from Manual to Auto/);
  // The old name and the stored key name the same mode.
  assert.equal(K.runApproval("Manually approve").mode, "auto");
  assert.equal(K.runApproval("manual").mode, "auto");
  // Already there.
  const auto = K.runApproval("Auto");
  assert.equal(auto.mode, "");
  assert.match(auto.why, /already on Auto/);
  assert.equal(K.runApproval("Automatically approve").mode, "");
  // A page still showing the retired Skip is not one this can read, so it is
  // left as it is rather than moved on a guess.
  const skip = K.runApproval("Skip all approvals");
  assert.equal(skip.mode, "");
  assert.match(skip.why, /couldn't be read/);
  // A page that won't say is left alone, and says so — never a guess.
  const unread = K.runApproval("");
  assert.equal(unread.mode, "");
  assert.match(unread.why, /couldn't be read/);
  assert.equal(K.runApproval(null).mode, "");
});

test("a send applies the job's approval, else the popup's default, else nothing", () => {
  assert.equal(K.effectiveApproval("manual", "auto"), "manual");
  assert.equal(K.effectiveApproval("", "auto"), "auto");
  assert.equal(K.effectiveApproval(null, "manual"), "manual");
  assert.equal(K.effectiveApproval(undefined, "Automatically approve"), "auto");
  assert.equal(K.effectiveApproval("", ""), "");
  assert.equal(K.effectiveApproval("", null), "");
  // The default never overrides a job that chose — and junk on either side
  // is nothing, not a guess.
  assert.equal(K.effectiveApproval("auto", ""), "auto");
  assert.equal(K.effectiveApproval("junk", "junk"), "");
});

test("a menu that has something to say is done loading, whatever it says", () => {
  assert.equal(K.menuStillLoading("Draft Tentative RulingsCutlistCreate new project"), false);
  assert.equal(K.menuStillLoading("No matches"), false);
  assert.equal(K.menuStillLoading("No projects"), false);
  // One real row among the placeholders is a list that has started arriving.
  assert.equal(K.menuStillLoading("LoadingLoadingDraft Tentative Rulings"), false);
  // A project whose own name carries the word is not a placeholder.
  assert.equal(K.menuStillLoading("Loading Dock Redesign"), false);
});

test("a cowork session and an ordinary conversation live at different endpoints", () => {
  const org = "00000000-0000-4000-8000-000000000001";
  assert.equal(
    K.conversationApiPath(org, "cse_01AaBbCcDdEeFfGgHhIiJjKk"),
    "/api/organizations/" + org + "/conversations/cse_01AaBbCcDdEeFfGgHhIiJjKk"
  );
  assert.equal(
    K.conversationApiPath(org, "019f3fcd-9b35-7715-b2cc-b227512b5459"),
    "/api/organizations/" + org + "/chat_conversations/019f3fcd-9b35-7715-b2cc-b227512b5459"
  );
});

test("an id of neither shape gets no url at all, rather than a guessed one", () => {
  const org = "00000000-0000-4000-8000-000000000001";
  assert.equal(K.conversationApiPath(org, "not-an-id"), null);
  assert.equal(K.conversationApiPath(org, ""), null);
  assert.equal(K.conversationApiPath(org, null), null);
  assert.equal(K.conversationApiPath("", "cse_01Hy"), null);
});

// ---- reading the toggle when it won't say ---------------------------------

test("an explicitly checked radio wins over everything else", () => {
  const radios = [
    { label: "Chat", checked: false },
    { label: "Cowork", checked: true },
  ];
  assert.equal(K.surfaceFromEvidence(radios, false, true), "cowork");
});

test("both halves marked false is the case that broke it, and falls through", () => {
  // Exactly what the live toggle rendered: neither span claims to be checked,
  // because the state is on a hidden input beside them. Reading aria-checked
  // alone concluded "no toggle here" and refused to click one in plain sight.
  const radios = [
    { label: "Chat", checked: false },
    { label: "Cowork", checked: false },
  ];
  assert.equal(K.surfaceFromEvidence(radios, true, true), "cowork", "the approval control decides");
  assert.equal(K.surfaceFromEvidence(radios, false, true), "chat", "a toggle and no approvals is Chat");
});

test("markup that says nothing at all still resolves from the approval control", () => {
  const radios = [
    { label: "Chat", checked: null },
    { label: "Cowork", checked: null },
  ];
  assert.equal(K.surfaceFromEvidence(radios, true, true), "cowork");
  assert.equal(K.surfaceFromEvidence(radios, false, true), "chat");
});

test("a settled cowork session has no toggle and is still cowork", () => {
  assert.equal(K.surfaceFromEvidence([], true, false), "cowork");
});

test("neither a toggle nor an approval control means we don't know", () => {
  // An ordinary conversation. "" reads as "unknown" to reconcileSurface, which
  // is right: there was never a choice to make here.
  assert.equal(K.surfaceFromEvidence([], false, false), "");
  assert.equal(K.surfaceFromEvidence(null, false, false), "");
});

test("a checked radio whose label is unrecognisable doesn't stop the fallback", () => {
  const radios = [{ label: "Something new", checked: true }];
  assert.equal(K.surfaceFromEvidence(radios, true, true), "cowork");
});

test("an invisible character in the markup is not a different surface", () => {
  // This is what cost the rounds: `\s` does not match a zero-width space, so
  // one sitting in claude.ai's label survived every normalisation and made
  // "cowork" fail to equal "cowork" — invisibly, since it prints as nothing.
  assert.equal(K.surfaceFromLabel("​Cowork"), "cowork");
  assert.equal(K.surfaceFromLabel("Cowork​"), "cowork");
  assert.equal(K.surfaceFromLabel("Co​work"), "cowork");
  assert.equal(K.surfaceFromLabel("﻿Chat"), "chat");
  assert.equal(K.surfaceFromLabel("Chat "), "chat", "a non-breaking space too");
  assert.equal(K.surfaceFromLabel("⁠Cowork‍"), "cowork");
});

test("reducing to letters still refuses everything that isn't a surface", () => {
  // The looser comparison must not become a looser answer.
  assert.equal(K.surfaceFromLabel("ChatCowork"), "");
  assert.equal(K.surfaceFromLabel("Chat with Claude"), "");
  assert.equal(K.surfaceFromLabel("Coworkers"), "");
  assert.equal(K.surfaceFromLabel("chatty"), "");
  assert.equal(K.surfaceFromLabel("​"), "");
  assert.equal(K.surfaceFromLabel("—"), "");
});

test("a project row matches through characters that don't print", () => {
  // The same lesson as the surface toggle: this markup carries characters no
  // whitespace rule removes, and the row and the stored name come from the same
  // place — they differ only in what claude.ai sprinkled through them.
  assert.equal(K.projectRowMatches("Draft​ Tentative Rulings", "Draft Tentative Rulings"), true);
  assert.equal(K.projectRowMatches("Cutlist", "Cutlist​"), true);
  assert.equal(K.projectRowMatches("Card Game Player", "card game player"), true);
});

test("the trigger's caption says whether a project is chosen yet", () => {
  assert.equal(K.isProjectTriggerCaption("Project"), true);
  assert.equal(K.isProjectTriggerCaption("  project  "), true);
  assert.equal(K.isProjectTriggerCaption("No project"), true);
  assert.equal(K.isProjectTriggerCaption("Cutlist"), false);
  assert.equal(K.isProjectTriggerCaption(""), false);
});

test("a trigger already reading the project is not clicked again", () => {
  assert.equal(K.projectTriggerIs("Cutlist", "Cutlist"), true);
  assert.equal(K.projectTriggerIs("cutlist", "Cutlist"), true);
  assert.equal(K.projectTriggerIs("Cut​list", "Cutlist"), true);
  assert.equal(K.projectTriggerIs("Cutlist Two", "Cutlist"), false);
  assert.equal(K.projectTriggerIs("Project", "Cutlist"), false);
  assert.equal(K.projectTriggerIs("Cutlist", ""), false);
});

test("the unset caption is not mistaken for a project named Project", () => {
  // A real project could be called that. The trigger's caption is only read as
  // "unset" — choosing one is confirmed by the trigger changing, never by this.
  assert.equal(K.projectTriggerName("Project"), "");
  assert.equal(K.projectTriggerName("Cutlist"), "Cutlist");
});

test("the navigation's plural Projects is not the composer's project menu", () => {
  // claude.ai's left sidebar has a Projects entry that navigates. Accepting it
  // sent a run to the projects page and left it there — which is not a near
  // miss of choosing a project, it is the end of the run.
  assert.equal(K.isProjectTriggerCaption("Projects"), false);
  assert.equal(K.isProjectTriggerCaption("All projects"), false);
  assert.equal(K.isProjectTriggerCaption("View all projects"), false);
  assert.equal(K.isProjectTriggerCaption("Project"), true);
});

// ---- a session's own menu -------------------------------------------------

test("the menu trigger names the session, which is how a rename is confirmed", () => {
  assert.equal(K.nameFromMoreOptions("More options for Untitled"), "Untitled");
  assert.equal(
    K.nameFromMoreOptions("More options for 8.15.26 Motion to Compel: Drafting (A)"),
    "8.15.26 Motion to Compel: Drafting (A)"
  );
  assert.equal(K.isMoreOptionsLabel("More options for anything at all"), true);
  assert.equal(K.isMoreOptionsLabel("Session actions"), false);
  assert.equal(K.isMoreOptionsLabel(""), false);
  assert.equal(K.nameFromMoreOptions("Share"), "");
});

test("a rename took when the trigger comes round to saying so", () => {
  // A dialog closing only says the dialog closed — as true of Cancel as of
  // Rename. The label changing is the thing that means it worked.
  assert.equal(K.moreOptionsNames("More options for Drafting (A)", "Drafting (A)"), true);
  assert.equal(K.moreOptionsNames("More options for Untitled", "Drafting (A)"), false);
  assert.equal(K.moreOptionsNames("More options for Drafting​ (A)", "Drafting (A)"), true);
  assert.equal(K.moreOptionsNames("Session actions", "Drafting (A)"), false);
  assert.equal(K.moreOptionsNames("More options for x", ""), false);
});

test("only a row that leads with Rename is ever clicked", () => {
  assert.equal(K.isRenameRow("Rename"), true);
  assert.equal(K.isRenameRow("Rename chat"), true);
  assert.equal(K.isRenameRow("  rename  "), true);
  assert.equal(K.isRenameRow("Delete"), false);
  assert.equal(K.isRenameRow("Renamed yesterday"), false);
  assert.equal(K.isRenameRow(""), false);
});

test("the title is its own rename control, and its label says so", () => {
  // Straight off the live header: aria-label="Riddle puzzle, rename session".
  // No menu to open and no row to match — the two steps that had been failing,
  // neither of which ever needed to happen.
  assert.equal(K.isRenameSessionLabel("Riddle puzzle, rename session"), true);
  assert.equal(K.nameFromRenameSession("Riddle puzzle, rename session"), "Riddle puzzle");
  assert.equal(
    K.nameFromRenameSession("8.15.26 Motion to Compel, rename session"),
    "8.15.26 Motion to Compel"
  );
  assert.equal(K.isRenameSessionLabel("More options for Riddle puzzle"), false);
  assert.equal(K.isRenameSessionLabel("Share"), false);
  assert.equal(K.nameFromRenameSession("Share"), "");
});

test("a name with a comma in it survives, since only the last clause is the verb", () => {
  assert.equal(
    K.nameFromRenameSession("Smith v Jones, MSJ, rename session"),
    "Smith v Jones, MSJ"
  );
});

test("either header control answering is proof the rename took", () => {
  assert.equal(K.titleNames("More options for Drafting (A)", "Drafting (A)"), true);
  assert.equal(K.titleNames("Drafting (A), rename session", "Drafting (A)"), true);
  assert.equal(K.titleNames("More options for Untitled", "Drafting (A)"), false);
  assert.equal(K.titleNames("Share", "Drafting (A)"), false);
  assert.equal(K.titleNames("More options for x", ""), false);
});

// ---- the parallel send path ------------------------------------------------

test("a Cowork send on the composer home runs every phase it was asked for, in order", () => {
  assert.deepEqual(
    K.coworkPhases({
      onSession: false,
      approval: true,
      project: true,
      model: true,
      files: true,
      text: true,
    }),
    ["approval", "project", "model", "attach", "prompt", "send"]
  );
});

test("inside a conversation there is no surface to choose and no project menu to open", () => {
  assert.deepEqual(
    K.coworkPhases({
      onSession: true,
      approval: true,
      project: true, // asked for, but the control isn't on this page
      model: true,
      files: false,
      text: true,
    }),
    ["approval", "model", "prompt", "send"]
  );
});

test("a send opened at its project's page checks the address first, and opens no toggle or menu", () => {
  assert.deepEqual(
    K.coworkPhases({
      onSession: false,
      onProjectPage: true,
      projectId: true,
      approval: true,
      project: true, // the name, kept for the notes — never a menu here
      model: true,
      files: true,
      text: true,
    }),
    ["projectPage", "approval", "model", "attach", "prompt", "send"]
  );
});

test("a send with a project id checks the address wherever the tab ended up", () => {
  // A project that is gone sends the tab elsewhere; the check is what stops
  // the message, so it runs even on the composer home — never the menu.
  const home = K.coworkPhases({ onSession: false, projectId: true, project: true, text: true });
  assert.deepEqual(home, ["projectPage", "prompt", "send"]);
  const session = K.coworkPhases({ onSession: true, projectId: true, project: true, text: true });
  assert.deepEqual(session, ["projectPage", "prompt", "send"]);
});

test("a project's page with no id to check is still not the composer home", () => {
  // The address is Cowork already, so there is no surface to choose, and the
  // menu is the home's.
  assert.deepEqual(
    K.coworkPhases({ onSession: false, onProjectPage: true, project: true, text: true }),
    ["prompt", "send"]
  );
});

const PROJ = "019f3fcd-9b35-7715-b2cc-b227512b5459";

test("projectIdFromUrl reads a project's own page, either address, and nothing else", () => {
  assert.equal(K.projectIdFromUrl("https://claude.ai/cowork/project/" + PROJ), PROJ);
  assert.equal(K.projectIdFromUrl("/cowork/project/" + PROJ + "/"), PROJ);
  assert.equal(K.projectIdFromUrl("https://claude.ai/cowork/project/" + PROJ + "?x=1"), PROJ);
  assert.equal(K.projectIdFromUrl("/cowork/project/" + PROJ.toUpperCase()), PROJ);
  assert.equal(K.projectIdFromUrl("/cowork/projects"), "");
  assert.equal(K.projectIdFromUrl("/cowork/cse_011f5HCzaWWJ2hm19v6NuQmN"), "");
  assert.equal(K.projectIdFromUrl("/new"), "");
  assert.equal(K.projectIdFromUrl("/project/" + PROJ), PROJ); // the merged claude.ai's address
  assert.equal(K.projectIdFromUrl("https://claude.ai/project/" + PROJ + "/"), PROJ);
  assert.equal(K.projectIdFromUrl("/projects"), "");
  assert.equal(K.projectIdFromUrl("/project/" + PROJ + "/chat/abc"), "");
  assert.equal(
    K.projectPageOutcome("https://claude.ai/project/" + PROJ, PROJ).ok,
    true,
    "a redirect to /project/<uuid> is still the project's page"
  );
  assert.equal(K.projectIdFromUrl("/cowork/project/" + PROJ + "/cse_abc"), "");
  assert.equal(K.projectIdFromUrl(""), "");
  assert.equal(K.projectIdFromUrl(null), "");
});

test("projectPageOutcome passes only the project the send was opened at", () => {
  const ok = K.projectPageOutcome("https://claude.ai/cowork/project/" + PROJ, PROJ.toUpperCase());
  assert.equal(ok.ok, true);
  assert.ok(/own address/.test(ok.why));

  const other = K.projectPageOutcome(
    "https://claude.ai/cowork/project/11111111-2222-3333-4444-555555555555",
    PROJ
  );
  assert.equal(other.ok, false);
  assert.ok(/another project/.test(other.why));

  // A project that is gone, or one this account can't open, sends the tab
  // elsewhere — and the report names where.
  const away = K.projectPageOutcome("https://claude.ai/new", PROJ);
  assert.equal(away.ok, false);
  assert.ok(away.why.indexOf("/new") !== -1);

  assert.equal(K.projectPageOutcome("https://claude.ai/cowork/project/" + PROJ, "").ok, false);
});

test("a bare continuation — text only, into an open session — is prompt and send", () => {
  assert.deepEqual(K.coworkPhases({ onSession: true, text: true }), ["prompt", "send"]);
});

test("send is always the last phase, whatever else was asked", () => {
  for (const job of [
    {},
    { onSession: true },
    { onSession: false, files: true },
    { onSession: false, approval: true, project: true, model: true, files: true, text: true },
  ]) {
    const phases = K.coworkPhases(job);
    assert.equal(phases[phases.length - 1], "send");
  }
});

test("any one source reaching the expected count proves the attachments landed", () => {
  assert.equal(K.attachOutcome({ expected: 2, uploads: 2, chips: 0, named: 0 }).ok, true);
  assert.equal(K.attachOutcome({ expected: 2, uploads: 0, chips: 2, named: 0 }).ok, true);
  assert.equal(K.attachOutcome({ expected: 2, uploads: 0, chips: 0, named: 2 }).ok, true);
  assert.equal(K.attachOutcome({ expected: 0 }).ok, true);
});

test("no source reaching the count is a send that must not go out, and the why counts everything", () => {
  const r = K.attachOutcome({ expected: 3, uploads: 1, chips: 2, named: 0 });
  assert.equal(r.ok, false);
  // The report names every source, so a failure says what was actually seen.
  assert.ok(r.why.indexOf("3") !== -1);
  assert.ok(r.why.indexOf("1 upload") !== -1);
  assert.ok(r.why.indexOf("2 chip") !== -1);
});

test("missing upload confirmations prove nothing on Cowork — the visible evidence carries alone", () => {
  // Cowork's uploads run inside a worker no page hook sees; zero confirmations
  // with every chip visible is the NORMAL success case, not a failure.
  assert.equal(K.attachOutcome({ expected: 5, uploads: 0, chips: 5, named: 5 }).ok, true);
});

test("the proof a Cowork message left, strongest evidence first", () => {
  assert.equal(
    K.sentEvidence({ becameSession: true, humanGrew: true, cleared: true, sendStoodDown: true }),
    "the address became a session"
  );
  assert.equal(
    K.sentEvidence({ humanGrew: true, cleared: true }),
    "a new human turn appeared"
  );
  assert.equal(K.sentEvidence({ cleared: true, sendStoodDown: true }), "the editor emptied");
  assert.equal(K.sentEvidence({ sendStoodDown: true }), "the send control stood down");
  assert.equal(K.sentEvidence({}), "");
  assert.equal(K.sentEvidence(null), "");
});

test("the project trigger's caption is matched across the wordings claude.ai has used", () => {
  for (const t of [
    "Project",
    "No project",
    "Select a project",
    "Select project",
    "Choose project",
    "Choose a project",
    "Add to project",
    "Add to a project",
  ])
    assert.equal(K.isProjectTriggerCaption(t), true, t);
});

test("'Projects' is still the navigation entry, never the trigger", () => {
  // Accepting it once sent a run to the projects page and left it there.
  assert.equal(K.isProjectTriggerCaption("Projects"), false);
  assert.equal(K.isProjectTriggerCaption("View all projects"), false);
});

// ---- knowing whether a conversation already has its name -------------------

test("two titles are the same name on their letters alone", () => {
  assert.equal(K.sameTitle("Drafting (A)", "Drafting (A)"), true);
  // The invisible characters this markup carries — a zero-width space — must
  // not make a name fail to equal itself.
  assert.equal(K.sameTitle("Draft​ing (A)", "Drafting (A)"), true);
  assert.equal(K.sameTitle("  drafting (a)  ", "Drafting (A)"), true);
  assert.equal(K.sameTitle("Drafting (A)", "Drafting (B)"), false);
  assert.equal(K.sameTitle("", ""), false); // nothing is not a name two things share
  assert.equal(K.sameTitle(null, "x"), false);
});

test("a conversation payload's name reads out, and anything else reads as none", () => {
  assert.equal(K.conversationName({ name: "  Smith v Jones — MSJ  " }), "Smith v Jones — MSJ");
  assert.equal(K.conversationName({}), "");
  assert.equal(K.conversationName(null), "");
  assert.equal(K.conversationName("not an object"), "");
});

test("a filename on screen vouches for its file, truncated or whole", () => {
  assert.equal(K.nameSeen("combined-documents.txt ×", "combined-documents.txt"), true);
  // A chip that truncates keeps the stem or a leading slice.
  assert.equal(K.nameSeen("combined-documents", "combined-documents.txt"), true);
  assert.equal(K.nameSeen("8.21.26 MSJ …", "8.21.26 MSJ combined papers.txt"), true);
  assert.equal(K.nameSeen("", "a.txt"), false);
  assert.equal(K.nameSeen("nothing relevant here", "combined-documents.txt"), false);
});

test("a short filename must appear whole — its letters alone vouch for nothing", () => {
  // "a" appears in almost any composer text; that must not count as "a.txt".
  assert.equal(K.nameSeen("attach the papers", "a.txt"), false);
  assert.equal(K.nameSeen("a.txt", "a.txt"), true);
});

test("the approval switch is believed when the page says so, not when a menu closes", () => {
  // The trigger's own aria-label is the mode in force.
  assert.equal(K.approvalTook({ triggerLabel: "Auto" }, "auto"), true);
  assert.equal(K.approvalTook({ triggerLabel: "Automatically approve" }, "auto"), true);
  assert.equal(K.approvalTook({ triggerLabel: "Manual" }, "manual"), true);
  // The row marking itself checked is the same word said earlier.
  assert.equal(K.approvalTook({ triggerLabel: "Manual", rowChecked: true }, "auto"), true);
  // Neither is not evidence — that is as true of Escape.
  assert.equal(K.approvalTook({ triggerLabel: "Manual" }, "auto"), false);
  assert.equal(K.approvalTook({}, "auto"), false);
  assert.equal(K.approvalTook({ triggerLabel: "Automatically approve" }, "nonsense"), false);
  assert.equal(K.approvalTook(null, "auto"), false);
});

test("the operator's own test file is seen, and its near-namesake chat is not", () => {
  // The live page carries a sidebar chat called "Text file creation" — a
  // near-namesake of the test file "2026-08-17 Text file creation". Matching
  // anchors to the NAME's start, so the chip vouches however it truncates and
  // the chat row never does.
  const name = "2026-08-17 Text file creation.txt";
  assert.equal(K.nameSeen("2026-08-17 Text file creation.txt ×", name), true);
  assert.equal(K.nameSeen("2026-08-17 Text file creation", name), true, "extension stripped");
  assert.equal(K.nameSeen("2026-08-17 Text fi…", name), true, "end-truncated chip");
  assert.equal(K.nameSeen("Text file creation", name), false, "the sidebar chat");
  assert.equal(K.nameSeen("2026-08-17", name), false, "a bare date on the page");
});

test("the characters between the words are not trusted — letters alone carry the name", () => {
  const name = "2026-08-17 Text file creation.txt";
  // NBSP instead of a space, and a zero-width space inside a word — both seen
  // in claude.ai's markup, both invisible in any report.
  assert.equal(K.nameSeen("2026-08-17 Text file creation.txt", name), true);
  assert.equal(K.nameSeen("2026-08-17 Text​ file creation", name), true);
  // The safety cases hold under squashing too.
  assert.equal(K.nameSeen("Text file creation", name), false, "the near-namesake chat");
  assert.equal(K.nameSeen("2026-08-17", name), false, "a bare date");
});

test("Cowork's send button says Start Task, and only sending words press it", () => {
  // From the operator, off the live page: Cowork uses "Start Task" where
  // Chat uses "Send message".
  assert.equal(K.isSendCaption("Start Task"), true);
  assert.equal(K.isSendCaption("Start task"), true);
  assert.equal(K.isSendCaption("Start Task ⏎"), true, "a shortcut hint after the words");
  assert.equal(K.isSendCaption("Send message"), true);
  assert.equal(K.isSendCaption("Send Message"), true);
  assert.equal(K.isSendCaption("Send"), true);
  // Prefix-anchored: nothing that merely CONTAINS the words may press.
  assert.equal(K.isSendCaption("Restart task"), false);
  assert.equal(K.isSendCaption("Start"), false, "half a caption is no caption");
  assert.equal(K.isSendCaption("Dictate"), false);
  assert.equal(K.isSendCaption("Add files, connectors, and more"), false);
  assert.equal(K.isSendCaption(""), false);
});

test("the accordion icon's glyph never reaches the project menu's filter", () => {
  // The name is TYPED into the menu's search box; a leading private-use
  // codepoint from claude.ai's icon font matches nothing, which is why the
  // first attempt to select the project came back empty-handed.
  assert.equal(K.wantedProjectName("Cutlist"), "Cutlist");
  assert.equal(K.wantedProjectName(" Cutlist"), "Cutlist");
  assert.equal(K.wantedProjectName("󰀀Cutlist"), "Cutlist");
  assert.equal(K.wantedProjectName("​Cutlist﻿"), "Cutlist");
  assert.equal(
    K.wantedProjectName("Draft Tentative RulingsToggle chats for Draft Tentative Rulings"),
    "Draft Tentative Rulings"
  );
  // A real name keeps everything a human put in it.
  assert.equal(K.wantedProjectName("📁 Cutlist — v2"), "📁 Cutlist — v2");
  // And a name stored with the glyph still finds its row and reads its trigger.
  assert.equal(K.projectRowMatches("Cutlist", "Cutlist"), true);
  assert.equal(K.projectTriggerIs("Cutlist", "Cutlist"), true);
  assert.equal(K.projectRowMatches("Card Game Player", "Cutlist"), false);
});

test("a control's mode is read off everything it says, not just an exact label", () => {
  // The known shapes.
  assert.equal(K.modeFromCaption({ ariaLabel: "Auto" }), "auto");
  assert.equal(K.modeFromCaption({ ariaLabel: "Manually approve" }), "manual");
  // A label that says MORE than the mode's name — the shape that lost a live
  // send when only an exact aria-label counted.
  assert.equal(K.modeFromCaption({ ariaLabel: "Permission mode: Auto" }), "auto");
  assert.equal(K.modeFromCaption({ ariaLabel: "Approval mode: Automatically approve" }), "auto");
  assert.equal(K.modeFromCaption({ ariaLabel: "Manually approve, change" }), "manual");
  // The title, and the visible words.
  assert.equal(K.modeFromCaption({ title: "Automatically approve" }), "auto");
  assert.equal(K.modeFromCaption({ text: "Manual" }), "manual");
  // A trigger labelled "Permission mode" whose words say the mode.
  assert.equal(K.modeFromCaption({ ariaLabel: "Permission mode", text: "Auto" }), "auto");
  // A bare string is read as the label.
  assert.equal(K.modeFromCaption("Manual"), "manual");
  // The label outranks the words: the widened net never outvotes what
  // claude.ai actually labelled the control.
  assert.equal(K.modeFromCaption({ ariaLabel: "Auto", text: "Manual" }), "auto");
  // Nothing to go on stays nothing.
  assert.equal(K.modeFromCaption({ ariaLabel: "Send message" }), "");
  assert.equal(K.modeFromCaption(null), "");
});

test("a caption naming two modes names neither", () => {
  // Prose about approvals is not a control set to one of them.
  assert.equal(
    K.modeNamedWithin("Choose between Manually approve and Automatically approve"),
    ""
  );
  assert.equal(K.modeNamedWithin("Permission mode: Manual or Auto"), "");
  assert.equal(K.modeNamedWithin("Approval mode: Automatically approve"), "auto");
  assert.equal(K.modeNamedWithin("Permission mode: Manual"), "manual");
  // The short words count only where the text says it is about permissions:
  // "auto" turns up in too many labels to be read on its own.
  assert.equal(K.modeNamedWithin("Auto-save drafts"), "");
  assert.equal(K.modeNamedWithin("Turn on auto mode"), "");
  // ...and a whole rendered turn that mentions a mode is not a control either.
  assert.equal(K.modeNamedWithin("x".repeat(200) + "Automatically approve"), "");
});

test("a relabelled approval control is still the approval control", () => {
  // Named modes, obviously.
  assert.equal(K.isApprovalControl({ ariaLabel: "Manual" }), true);
  assert.equal(K.isApprovalControl({ text: "Auto" }), true);
  // What the control calls itself now: the menu is headed "Permission mode".
  assert.equal(K.isApprovalControl({ ariaLabel: "Permission mode" }), true);
  assert.equal(K.isApprovalControl({ title: "Change permission mode" }), true);
  // A trigger that says what it IS without saying what it is ON: the mode is
  // unreadable, but the menu still opens and the right row can still be
  // pressed, so this must not read as "this page has no approval control".
  assert.equal(K.isApprovalControl({ ariaLabel: "Change approval mode" }), true);
  assert.equal(K.isApprovalControl({ title: "Approvals" }), true);
  // Prose is not a button: only the label and the title carry this weight.
  assert.equal(
    K.isApprovalControl({ text: "I will ask for approval before each action" }),
    false
  );
  assert.equal(
    K.isApprovalControl({ ariaLabel: "Read more about approvals and how Claude decides to pause" }),
    false
  );
  assert.equal(K.isApprovalControl({ ariaLabel: "Send message" }), false);
  assert.equal(K.isApprovalControl(null), false);
});

test("the switch is believed off the trigger's words too, and disbelieved off them", () => {
  // The control that renders "Auto" with no label is the page saying auto.
  assert.equal(K.approvalTook({ triggerText: "Auto" }, "auto"), true);
  assert.equal(K.approvalTook({ triggerLabel: "Permission mode", triggerText: "Auto" }, "auto"), true);
  assert.equal(K.approvalTook({ triggerTitle: "Automatically approve" }, "auto"), true);
  // A trigger still reading the old mode does not cancel the row's tick — a
  // hidden Cowork tab renders that trigger late, and the tick got there first.
  assert.equal(K.approvalTook({ triggerText: "Manual", rowChecked: true }, "auto"), true);
  // ...but on its own, the wrong mode is the wrong mode.
  assert.equal(K.approvalTook({ triggerText: "Manual" }, "auto"), false);
  // With the trigger saying nothing at all, the row's tick is still evidence.
  assert.equal(K.approvalTook({ triggerLabel: "Permission mode", rowChecked: true }, "auto"), true);
});

test("a send that could not set the mode says what it ran under instead", () => {
  assert.equal(
    K.approvalMissedNote("auto", "no approval control on this page", "manual"),
    "permission mode NOT set to Auto (no approval control on this page) — sent under Manual"
  );
  // Nothing readable on the page, so nothing is claimed about it.
  assert.equal(
    K.approvalMissedNote("auto", "", ""),
    "permission mode NOT set to Auto — sent under whatever mode the page was already in"
  );
});

// ---- focus loans: one at a time ------------------------------------------

test("loanTurn: grant when free or expired, renew for the holder, wait otherwise", () => {
  const now = 1_000_000;
  assert.equal(K.loanTurn(null, 5, now), "grant");
  const loan = { tabId: 5, until: now + 10000 };
  assert.equal(K.loanTurn(loan, 5, now), "renew");
  assert.equal(K.loanTurn(loan, 6, now), "wait");
  assert.equal(K.loanTurn(loan, 6, now + 10000), "grant");
  // A loan from before loans named their tab is nobody's to renew.
  assert.equal(K.loanTurn({ until: now + 10000 }, 6, now), "wait");
  assert.ok(K.LOAN_WAIT_MS > 30000, "a waiter outlasts the longest loan");
});

test("loanReturnFits: a page gives back only its own loan", () => {
  assert.equal(K.loanReturnFits(null, 5), true);
  assert.equal(K.loanReturnFits({ tabId: 5 }, 5), true);
  assert.equal(K.loanReturnFits({ tabId: 5 }, 6), false);
  assert.equal(K.loanReturnFits({}, 6), true);
});

test("sendWait: an enabled control is pressed at once", () => {
  assert.equal(K.sendWait({ found: true, disabled: false, waitedMs: 0, ceilingMs: 30000 }), "press");
});

test("sendWait: a disabled control (an upload finishing) is waited on up to the ceiling", () => {
  assert.equal(K.sendWait({ found: true, disabled: true, waitedMs: 10000, ceilingMs: 30000 }), "wait");
  assert.equal(K.sendWait({ found: true, disabled: true, waitedMs: 30000, ceilingMs: 30000 }), "enter");
});

test("sendWait: no control found goes to Enter after a short look, not the ceiling", () => {
  assert.equal(K.sendWait({ found: false, waitedMs: 0, ceilingMs: 30000 }), "wait");
  assert.equal(K.sendWait({ found: false, waitedMs: K.NO_SEND_CONTROL_MS - 1, ceilingMs: 30000 }), "wait");
  assert.equal(K.sendWait({ found: false, waitedMs: K.NO_SEND_CONTROL_MS, ceilingMs: 30000 }), "enter");
});

test("promptHeld: the editor holds this step's prompt and nothing else", () => {
  const K2 = require("../src/cowork.js");
  const prompt = "Draft the tentative ruling.\n\nUse the attached papers only.";
  // Paragraphs, not line breaks: whitespace is not compared.
  assert.deepEqual(K2.promptHeld("Draft the tentative ruling.Use the attached papers only.", prompt), { ok: true, why: "", extra: 0 });
  // A little less (Markdown marks taken as formatting) is still the prompt.
  assert.equal(K2.promptHeld("Draft the tentative ruling.Use the attached papers", prompt).ok, true);
  // Another chat's draft in with it, before or after.
  const other = "Review the draft below for another matter entirely. ".repeat(4);
  assert.equal(K2.promptHeld(other + prompt, prompt).why, "extra");
  assert.equal(K2.promptHeld(prompt + other, prompt).why, "extra");
  assert.ok(K2.promptHeld(prompt + other, prompt).extra > 100);
  // Replaced outright.
  assert.equal(K2.promptHeld(other, prompt).why, "missing");
  assert.equal(K2.promptHeld("", prompt).why, "missing");
  // Nothing to type: nothing to check.
  assert.equal(K2.promptHeld("anything", "").ok, true);
});

test("editorWait: a hidden blank page is shown once, and given up on by looks as well as time", () => {
  assert.equal(K.editorWait({ ms: 2000, looks: 4 }), "wait");
  assert.equal(K.editorWait({ ms: K.EDITOR_SHOW_MS, looks: 20 }), "show");
  assert.equal(K.editorWait({ ms: K.EDITOR_SHOW_MS, looks: 20, asked: true }), "wait");
  assert.equal(K.editorWait({ ms: K.EDITOR_SHOW_MS, looks: 20, visible: true }), "wait");
  // Shown, and covered by another window: the screen is asked for, once.
  assert.equal(K.editorWait({ ms: K.EDITOR_FOCUS_MS, looks: 50, asked: true }), "focus");
  assert.equal(K.editorWait({ ms: K.EDITOR_FOCUS_MS, looks: 50, asked: true, focusAsked: true }), "wait");
  assert.equal(K.editorWait({ ms: K.EDITOR_FOCUS_MS, looks: 50, asked: true, visible: true }), "wait");
  assert.equal(K.editorWait({ ms: K.EDITOR_WAIT_MS, looks: K.EDITOR_LOOKS, asked: true, focusAsked: true }), "give-up");
  // The clock ran out while Chrome was stalled: two looks are not an answer.
  assert.equal(K.editorWait({ ms: K.EDITOR_WAIT_MS + 5000, looks: 2, asked: true, focusAsked: true }), "wait");
  assert.equal(K.editorWait({ ms: K.EDITOR_GIVE_UP_MS, looks: 2, asked: true, focusAsked: true }), "give-up");
});

test("noEditor: only the send that never had a message box", () => {
  assert.equal(K.noEditor({ ok: false, error: K.NO_EDITOR + " [send — ]" }), true);
  assert.equal(K.noEditor({ ok: false, error: "typed the prompt but the editor never took it" }), false);
  assert.equal(K.noEditor({ ok: true, error: "" }), false);
  assert.equal(K.noEditor(null), false);
});
