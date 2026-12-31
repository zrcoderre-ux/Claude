# Project workflow

## Finish the loop — always merge (standing instruction from the repo owner)

**When the work for a task is done, don't stop at a pushed branch.** Carry it all
the way to `main` automatically, without waiting to be asked:

1. Commit and push the working branch.
2. Open a pull request into `main`.
3. **Squash merge** it (keeps `main` linear — one commit per task).

Do this on every task going forward, not only when merging is requested. A branch
left sitting unmerged is not a finished task: the owner is loading this extension
unpacked from a checkout of `main`, so work that hasn't landed there is work they
cannot actually use.

The one exception is a change the owner has said they want to review first, or
one that is genuinely incomplete — in which case say so explicitly rather than
leaving a pushed branch to speak for itself.

## Before you push

`npm test` must pass. The tests are plain `node --test` over the pure modules
(no DOM, no `chrome`), so they run anywhere with Node and take under a second —
there is no excuse for pushing red.

Every new pure module gets a test file, and it gets added to the `test` script in
`package.json` (the script names each file explicitly; a test file that isn't
listed there never runs).

# Orientation

An MV3 Chrome extension that reads your claude.ai usage and shows it in a
floating pill. `README.md` is the real documentation — what each surface does,
how usage is harvested, and why the context figure is an estimate. Read it before
changing behaviour.

The layout that matters for testing: logic with no DOM/`chrome` dependency lives
in its own module under `src/` and is `require`-able from `test/`
(`harvest.js`, `estimate.js`, `log.js`, `predict.js`, `daily.js`, `weeks.js`, `titles.js`, `usagewarn.js`, `weights.js`,
`split.js`, `jobstore.js`, `status.js`, `workflow.js`, `wfusage.js`, `wfexport.js`, `dropdir.js`, `folderup.js`, `pdfflag.js`, `masterkey.js`, `toc.js`, `mdexport.js`, `incognito.js`, `cowork.js`, `xlsxread.js`, `pseudo.js`, `pseudomark.js`, `keyfile.js`, `faking.js`, `leaks.js`, `neverfake.js`, `pdfplusrun.js`, `pdfplusstatus.js`, `dodge.js`, `diaglog.js`). Everything
else — `content.js`,
`background.js`, `inject.js`, `options.js`, `popup.js` — is wiring around them.
When adding a decision worth testing, put the decision in a pure module rather
than inline in the wiring.

## Things that keep biting

- **Creating a `chrome.alarms` alarm RESETS its countdown.** The auto-continue
  keepalive restarts the service worker every 30 seconds, so any top-level
  `alarms.create` re-arms on every restart and a period longer than that will
  never fire. Check `alarms.get` first and only create when it's missing or on the
  wrong cadence (see `ensureStatusAlarm`).
- **`chrome.tabs.group` without `createProperties.windowId` MOVES the tab.**
  A new group is made in the current window (the one last focused), and the
  tab goes with it. Every call that makes a group names the tab's own window
  (`groupRunTab`); leaving it out sent every run's first chat into whichever
  window the user had in front — another case's run window, as often as not.
- **Reloading the extension orphans every claude.ai tab already open.** Chrome
  injects no content script into them again and the old one can't hear the
  worker, so a message to one fails at once with "Receiving end does not
  exist". `sendStepInner` used to sit out its whole retry ladder (31.5 s)
  before the tab was reloaded; the tabs open at install/reload are now listed
  (`cum_orphan_tabs`, `noteOrphanTabs`) and one that finds nobody listening is
  reloaded straight away. Keep the ladder for a page that is merely busy.
- **A send from a project page records the PROJECT PAGE until claude.ai moves
  the tab.** That can take longer than the 20 s the page waits after a send
  with a file. Anything that takes the step back up before the run learns the
  real address must not treat the project page as the chat's conversation: the
  page adopts the address the moment it settles (`adoptWhenSettled`,
  `adoptHere`), and the worker takes the run's own tab at a conversation no run
  has recorded (`W.knownTabFor`, `knownChatTab`). Reopening the project page
  "at its conversation" waited an hour for a reply that could not come.
- **A step is given a tab by its address only where the address names a
  conversation** (`W.reusableStepAddress`, `runTab`). A project's page or
  `/new` is the same address for every chat about to start there, so a tab
  found by it may be another chat's, still waiting for its own send. The page
  holds the other side: it takes no step for another run or chat while one is
  in hand (`W.stepTabBusy`), and none for a conversation it is not showing
  (`W.stepTabMismatch`). The owner, 2026-12-15:
  several cases' runs going at once put a prompt in the wrong chat.
- **Reloading the extension empties `chrome.storage.session`, and every tab
  and window keeps its id.** What must outlive a reload but not a browser
  restart (the tabs a run opened, `W.tabsKey`; a case's windows,
  `CASE_WINDOWS_KEY`) is kept in local storage and dropped in `onStartup`
  (`forgetBrowserSession`). Kept in session storage, a reload 70 s after a
  run's first send lost the run its tab and its window, and the take-back
  opened the chat a second time (the owner's second Dec 15 export). A reload
  also cuts off the page mid-send: it finishes sending and cannot say so, so
  a first step taken back looks at the tab the run opened for it, and where
  that shows a conversation no run has recorded the message went: it is
  recorded as sent and waited on, never sent again (`freshSendWent`).
- **Every chat about to start in a project is typed on the SAME page, and
  claude.ai keeps an unsent composer's text as that page's draft.** Two runs
  starting there at once (the owner's Dec 15 export: two cases' first sends
  left one project page a second apart, each in its own hidden tab, and a
  prompt went to the wrong chat) can find the other's prompt in the editor.
  So a step that starts a conversation takes the page's turn before its tab
  is opened (`W.composerTurn`, `awaitComposerTurn`; a ceiling, then it goes
  and says so, `step.turn`), and the driver clears what the editor already
  held, checks it holds the prompt and nothing more, and checks again before
  the press (`K.promptHeld`); more than the prompt is not sent. Wave members
  still open together: they have only the driver's check. That the draft is
  how the text crossed is an inference from the timing, not seen on the page.
- **A page in a hidden tab draws late, and "active" is not "visible".** In the
  Dec 31 export 38 new chats opened hidden had their message box after 7 s in
  the median and 32 s at worst (11 opened in view: under a second), and a run
  stopped on "no prompt editor". `waitForEditor` (`cowork-composer.js`,
  decided by `K.editorWait`) shows the tab, asks for the screen only under the
  popup's Borrow focus switch, and counts LOOKS as well as time; the worker
  reloads once (`sendPastBlank`). Tried in Chromium: a tab made active in a
  window another window covers whole stays `hidden`. Playwright's own launch
  reports every tab as visible; drive Chromium over raw CDP to test this.
- **The watchdog's evidence stops when Chrome does.** Heartbeats, alarms and
  storage all stall together and the alarms then arrive in a heap, so looks run
  one at a time, a gap between looks is not quiet (`W.watchSince`), and a
  take-back counts as progress for its step (`isStale`).
- **Every storage write is handed, old value and new, to every open claude.ai
  tab.** Never keep a big, often-written record under one key: the diagnostics
  log was a megabyte rewritten per flush, and is in parts now (`appendParts`).
- **Storage read-modify-writes in the worker run one at a time.** The
  diagnostics flush and the case-window record (`noteCaseWindow`) are
  serialized; two overlapping ones lost entries (the Dec 9 export).
- **The diagnostics log says where it has a hole, and why a step was taken
  back.** A flush has a ceiling (`DIAG_FLUSH_MAX_MS`) and one that fails or is
  given up on is counted and written by the next (`diag.lost`); every worker
  start is an entry (`worker.start`), and every watchdog take-back
  (`run.stall`: how long quiet, the page's beat, the step's tab and whether it
  is live, discarded, frozen or gone). A step that throws while the worker
  drives it stops the run with the exception (`driveRun`, `run.threw`), not
  four take-backs later as "went quiet". The Dec 11 export had two runs
  stopped that way and twenty minutes with no entry at all.
- **An automation that fails to act must fail LOUDLY, not silently.** A scheduled
  send that quietly never leaves is worse than one that errors. Every gate that
  can hold a job needs a ceiling, a manual override, and a fail-open path when
  its own input is unavailable (see `src/status.js`).
- **Opt-in, default off, for anything that acts on the user's behalf.** Every
  clicker and every automation in here starts off, with its own switch — never
  folded into an existing toggle, because the toggles carry different risks.
  Permission prompts especially: only ever click the narrowest grant
  (`Allow once`), never one that outlives the prompt. One exception, by the
  owner's request (October 2026): **Runs start on Auto** ships ON — a run's
  first message into a conversation moves the permission mode from Manual to
  Auto (`CUMCowork.runApproval`). It still has its own switch, and it never
  touches a mode someone set or a scheduled send. Do not flip it back to off.
  A second, also by the owner's request (October 2026): **Show real names in
  my draft; send their pseudonyms** ships ON — the composer keeps the real
  names you type, highlighted to say they will be faked, and the fakes are
  typed over them at the send, then the send is pressed again (`P.sendSwaps`,
  `fakeAtSend`, `PM.AUTOSWAP_KEY`). The composer must never SHOW the fake for
  a name you typed (owner, October 2026). Its own switch in the key panel;
  Esc on the prompt keeps a name as typed, and the send gate still holds it.
  A third, also by the owner's request (December 2026): **Start once the key
  is attached** ships ON — a run's editor opened from PDF+ holds Save and
  start until PDF+'s papers are in and the pseudonym key is attached, then
  presses it (`holdForKey`/`maybeProceed` in `src/workflowform.js`,
  `cum_pdfplus_autostart` on PDF+'s banner, `src/pdfplus-run.js`). Never for
  a run whose When is "Not yet".
  A fourth, also by the owner's request (December 2026): **Next run**'s
  "Paste this chat's ruling, with the fakes, once the key is attached" ships
  ON — the chat's latest ruling as Claude wrote it (`rulingWithFakes` in
  `src/copy-ruling.js`; never the real names the page may show) is pasted
  onto the run editor after the key is attached and
  before the run starts, through the paste check (`CUMPasteGuard.pasteOnto`;
  a synthetic paste event is never judged, so never fake one). Its own switch
  in the Next run menu (`cum_again_paste`). A chat with no ruling pastes
  nothing — never the clipboard (owner, December 2026).
- **No warning about the key READER, anywhere (standing instruction from the
  repo owner, September 2026).** A key or a master-key case made under an
  older `PARSE_VERSION` is re-read silently where its workbook was kept and
  otherwise left translating as it was — the panel, the popup and every other
  surface say nothing about which reader made a key. Bumping `PARSE_VERSION`
  is still right when a parse changes; surfacing it is not.
- **A name removed from a key by hand lives on the library entry, not in the
  workbook** (`unfaked`, `P.unfakeKey`, the composer's right-click). Every
  loader must store a fresh parse through `P.keepKeyFacts`, which takes the
  removed rows out again; a loader that writes `parseKey`'s answer straight
  into the library silently brings the removed name back and it is faked again.
  The same holds for a pseudonym ADDED by hand (`added`, `P.addPseudonym`, a
  selection right-clicked in a message): `keepKeyFacts` lays those pairs back
  over the fresh parse before it takes the removed names out.
- **The diagnostics log never carries the matter** (owner, December 2026: no
  real value from any pseudonym key, no case name or number). Anything added to
  it goes through `diag()` (the worker) or `cum-diag` (a page), which the
  worker passes through `CUMDiagLog.makeEntry`: a field named for the matter's
  words is dropped (`DENY`), and every string is scrubbed. Log ids, counts,
  timings and addresses; never put a name, prompt, reply or file name in a
  field under some other name.
- **claude.ai's DOM and API shapes are unversioned.** Match button labels exactly,
  guard every parse, and keep the heuristics in a tested pure module so a shape
  change is a small edit rather than an investigation.
- **claude.ai merged Chat and Cowork (repo owner, October 2026) — the
  distinction is gone from everything the user CHOOSES.** Jobs and workflow
  chats carry no surface (a stored legacy `surface: "cowork"` is honoured only
  by `targetUrl`, for the address it was set up against), the forms offer no
  Chat/Cowork picker, the approval mode is offered everywhere and applied where
  the composer shows the control, and the usage pie is Chat vs Code (the
  Cowork bucket survives only inside `src/split.js` as gap bookkeeping). Do
  not reintroduce a user-facing surface choice.
- **The merged composer, as seen (owner's page snapshots, 2026-12-04).** The
  editor is `[data-testid="chat-input"]` (tiptap ProseMirror, role textbox);
  Send is `chat-input-send` ("Send message", type submit), replaced by Stop,
  `chat-input-stop` ("Stop response"), while Claude works. Each reply is
  `[data-testid="assistant-message"]` carrying `data-is-streaming` "true"
  while Claude writes or runs tools and "false" once done, and
  `data-reply-tail` "activity" then "text"; copy is `action-bar-copy`. A
  reply seen streaming in a wait whose flag turns "false" settles the turn in
  3 s (`domDone`, `settleReason`'s "dom"), instead of 30 s of stillness.
- **…and the send plumbing is merged too: ONE driver (owner, 2026-12-04).**
  The merged composer is the same on `/new`, `/chat/` and project pages, so
  every claude.ai send goes through `src/cowork-composer.js` ("cowork" is only
  the file's name; `CUMCoworkSend.applies()` is every page but `/code`), and
  the Folder button's and a released draft's file check use its evidence
  (`pickSurface` answers "cowork" everywhere but Claude Code). The old Chat
  driver is RETIRED: `sendMessage` in `src/composer.js` hands every claude.ai
  send to that driver, fails loudly if it isn't loaded, and keeps its own
  body (`sendOnCode`) for Claude Code alone. Do not bring back a page-picks-
  the-driver branch. A send no longer sets the old Chat/Cowork toggle
  (`coworkPhases` has no "surface" phase): a page mounting an empty
  "Surface" group stood sends down trying. User-facing notes and log lines say "send", "session",
  "claude.ai", not "Cowork", except where they describe the old Chat/Cowork
  toggle itself. What the driver learned building it still holds — confirmed working: the Chat/Cowork toggle, the approval menu (now
  headed "Permission mode", with only Manual and Auto — Skip is gone, and a
  saved Skip is read as Auto by `modeFromStored`), the model menu, and generic mechanics (clicks, menu open/close, hidden-tab
  sleeps). The approval mode is NOT kept between sessions (owner's finding,
  September 2026) — it was removed as a setting once on the belief that it was
  sticky, and restored; a send sets it from the job, else from the popup's
  default, and never guesses. A switch that FAILS does not stop the send
  (owner's instruction, September 2026): the work not happening is worse than
  the mode claude.ai already chose, so the send goes and its note says loudly
  what was asked, why it failed, and what it ran under — do not restore that
  gate. The approval control is found by everything it says about itself
  (`findApprovalTrigger`: label, title, visible words, then any control whose
  label merely says "approval"); an exact-`aria-label` search missed a control
  the operator could see and stood a run down. A send with a project opens
  the project's own page by its id (`/cowork/project/<uuid>`) and checks the
  address before anything goes up (`projectPageOutcome`; `/project/<uuid>`,
  the merged claude.ai's own address for the page, passes too) — it no longer picks
  the project from the composer home's menu. That menu is kept for a project
  known by name alone, and its list loads only in a tab that
  is looked at: visible first (the tab is moved into a window of its own when
  it sits behind the user's), focus last and only with the popup's opt-in
  switch, and always given back. Confirmed broken on Cowork: upload confirmations (its traffic runs
  in a worker no page hook sees), the event-stream and socket hooks, Chat's
  chip selectors, the `/chat/` URL tests, and the reply's copy control —
  seen returning the turn's TOOL PROMPTS instead of the answer, so a copy
  is only believed when it carries the reply's own ending
  (`copyCarriesEnd`). Cowork sends go through
  `src/cowork-composer.js`; its decisions live in `src/cowork.js`. That
  driver's attachment evidence (`attachFiles`, `humanTurns`) is exported and
  REUSED by the Upload folder button rather than copied — one implementation
  of what counts as a file landing on Cowork, so a shape change is one edit.
