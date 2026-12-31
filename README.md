# Claude Usage Meter

A Chrome extension that shows your **current Claude session usage** and a live
**countdown to the next limit reset** in a floating button pinned to the
bottom-right corner of [claude.ai](https://claude.ai).

![Extension icon](icons/icon128.png)

## What it does

- Adds a small floating pill in the bottom-right of every claude.ai page.
- The ring tracks your **5-hour session** usage; the label shows the percent
  and `resets in 2h 14m`. It turns amber at 75% and red at 90%.
- Click the pill for a detail panel with up to four meters:
  - **Session · 5 hr** and **Weekly · 7 day** rate-limit windows, each with its
    own reset.
  - **Context window** — **on Claude Code only**, where claude.ai computes the
    figure itself and the meter reads the real one out of its usage panel
    (`70% · 696.1k / 1.0M`, marked `actual`). A Home chat gets no context row
    and no context alarm: see [Context is a Code
    figure](#context-is-a-code-figure).
  - **Extra usage** — your pay-as-you-go spend (`$0.00 / $30.00`), **opt-in**
    via the popup toggle (off by default).
- A toolbar popup mirrors the data, toggles extra usage, and can pin the
  endpoint or clear stored values.
- **Drag the pill** anywhere on the page — its position is remembered, and the
  detail panel opens toward whichever side has room.
- **Auto-click "Continue" / "Try again"** (opt-in) — clicks Claude's Continue
  button when a long turn hits the tool-use / length limit, and clicks
  **Try again** once your usage resets after hitting a limit (it waits for the
  reset). Works on claude.ai and **Claude Code**, even in background tabs.
- **Auto-click "Allow once"** (opt-in, separate toggle) — clicks Claude's
  **Allow once** button the moment a permission prompt appears, so an agentic run
  doesn't stall. It matches **only** `Allow once` — never *Allow always* or
  *Allow for this chat* — so nothing is granted beyond the single call in front of
  it. You are approving those calls sight-unseen, which is why it's off by
  default and has its own switch rather than riding on auto-continue's.
- **Default permission mode** — the permission mode (Manual or Auto) every send applies, where the
  composer shows an approval control, when its job or step names none, because
  claude.ai does not keep the mode between sessions. Leave as-is by default. See
  [Cowork](#cowork).
- **Runs start on Auto** (on, its own switch) — a workflow run's first
  message into each conversation moves the permission mode from **Manual** to
  **Auto**, so the run doesn't stall on its first tool call. A mode you set
  still wins. See [A run starts on Auto](#a-run-starts-on-auto).
- **Borrow focus to load a project list or a blank new chat** (opt-in, separate toggle) —
  lets a send on the Cowork-style composer bring its own window in front for a bounded time when its
  project list will not load in a tab that is merely visible, and give the
  screen back afterwards. Off by default because it takes the screen. A send
  with a project now opens the project's own page instead of the list, so this
  matters for a project known by name alone, and for a run's new chat whose page
  stays blank behind your windows. See [Cowork](#cowork).
- **Auto-download files Claude produces** (opt-in, separate toggle) — when a
  reply hands you a file, its **Download** button is clicked for you once the
  answer has finished, so a produced document lands in your Downloads folder
  without you going back for it. **New files only** — it saves out of replies it
  watched arrive, never out of a chat's backlog. See
  [Auto-downloading what Claude produces](#auto-downloading-what-claude-produces).
- **Outage warnings** — watches
  [status.claude.com](https://status.claude.com/) and warns on the pill when
  Claude is degraded, down, or under maintenance. A **scheduled send waits out an
  outage** instead of firing into it — unless the outage is confined to models
  it isn't using, or you tell it to press on. See
  [Outage detection](#outage-detection).
- **Usage-pace warnings** — a warning pill (and a desktop notification) each time
  a day crosses **its share of the weekly limit**, and once each as the week
  passes **50%, 75% and 90%**. On by default, with its own switch and an
  adjustable daily share in the popup. See
  [Usage-pace warnings](#usage-pace-warnings).
- **Recents, by repo** — a **Repos** toggle beside **Recents** on Claude Code.
  Pressed, every row in the list says the **repo that session is on** in place
  of its title, so "which session last touched this repo" is a glance instead
  of a hunt through names. Off by default, remembered, and it never guesses: a
  row whose repo isn't known keeps its title, dimmed, and the owner the list is
  mostly on is left off the rows that are on it. See
  [Recents, by repo](#recents-by-repo).
- **Where your usage goes** (Options) — a pie of your weekly usage across
  **Chat** and **Claude Code**. See
  [Where your usage goes](#where-your-usage-goes-chat-and-code).
- **Usage log + CSV** (Options) — records when you hit 100% and the usage % at
  each 5-hour reset; export to a spreadsheet.
- **Weekly baseline, by plan** (Options) — one record per weekly window,
  tagged with the plan it ran under, so a week on Max 20x can be put beside a
  week on Max 5x in one unit. Exports to CSV. See
  [Comparing plans: the weekly baseline](#comparing-plans-the-weekly-baseline).
- **Scheduled sends** — queue files (pick individually or **a whole folder**) +
  an optional prompt to a **new chat, a Project, or the chat you're currently
  in**, to send at a set time or when usage next resets. Set them up from the
  Options page or the **＋ Schedule a send** button in the pill's panel.
- **Incognito recovery** — claude.ai doesn't save an incognito chat, so closing
  the tab takes the work with it. While one is open the extension keeps a running
  copy, kept for **three days** and then deleted. See
  [Incognito recovery](#incognito-recovery).
- **Save chat** — a button in claude.ai's own header, in with the file and share
  controls, that saves the whole conversation as a **Markdown file** you can hand
  to the next chat. See [Saving a chat](#saving-a-chat).
- **Files you uploaded** — claude.ai gives a file *you* sent it no download
  control at all, so when the local copy goes the chat is holding the only copy
  and holding it away from you. A **Files** button in the tray beside Save lists
  what you uploaded to this conversation and downloads any of it again — never a
  thumbnail dressed as the original, never a PDF's extracted text pretending to
  be the PDF, and never a failure that doesn't say which URLs were tried. See
  [Getting back a file you uploaded](#getting-back-a-file-you-uploaded).
- **Upload folder** — on a conversation that doesn't exist yet, chat **or
  Cowork**, a button that takes a **case folder** apart into it: the
  pseudonymized text under `Text Files` goes up as **one combined file**, the
  `pseudonym_key.xlsx` beside it is loaded into the extension and attached to
  the conversation (never uploaded), and a conversation this button's own send
  creates takes the folder's name — pseudonymized. In a chat that already
  exists the papers still go up and the key is still attached, but the chat
  keeps its name. Nothing is typed and nothing is sent; that half stays yours.
  See [Uploading a case folder into a chat](#uploading-a-case-folder-into-a-chat).
- **A folder marked `LEAKS` never uploads** — put a spreadsheet called `LEAKS`
  in a folder and nothing from it goes up, through any door: the Upload folder
  button, a scheduled send's files, a workflow's documents. The whole folder,
  refused out loud, whatever the marker is buried under. See [A folder marked
  LEAKS never uploads](#a-folder-marked-leaks-never-uploads).
- **A PDF asks before it uploads** — pick a PDF through claude.ai's own upload
  button, drop it, paste it, or let the Upload folder button reach one, and it
  is held behind a question naming it until you press **Upload anyway**. And
  whatever door it came in by, a message carrying a PDF nobody said yes to does
  not send until you do. A scheduled send or a workflow asks when the PDF is
  added, while you are there to answer. A **Word document** is asked about the
  same way, at every one of those doors. See [A PDF asks before it
  uploads](#a-pdf-asks-before-it-uploads).
- **Copy ruling** — a second copy button, in a row of its own under the reply
  (always shown, unlike claude.ai's hover-only action bar). It copies **only the tentative ruling**:
  NATURE OF PROCEEDINGS through the end of the CONCLUSION, without the note
  Claude wrote above it, the offer to revise underneath, or the horizontal rules
  between. See [Copying just the ruling](#copying-just-the-ruling).
- **Table of contents** — a floating list of **your own messages** in the
  conversation you're reading, so a long chat is navigable instead of a scroll
  bar. Each entry carries the time it was sent and, where a workflow sent it,
  **which step it was**. Opens from a `☰` button beside Save; starts minimized,
  draggable, and it remembers where you put it. See
  [Table of contents](#table-of-contents).
- **A workflow's own contents** — in a conversation a run owns, a second `⇄`
  button beside the contents one indexes **the run**: every step, in every chat,
  in order. Click one and you land on it, whichever conversation it happened in.
  Works after the run has finished, which is when you mostly want it. See
  [The workflow's own contents](#the-workflows-own-contents).
- **The time under every turn** — claude.ai shows one relative time per
  conversation and keeps the real one behind a hover. Every turn, yours and
  Claude's, gets a line under it: the clock time it was sent, and how long after
  the turn before it landed. See [Timestamps](#timestamps).
- **Workflows** — run one piece of work through **several chats that hand it
  back and forth**: A drafts, B attacks the draft, A revises, round and round,
  then a final pass. Editable, copyable, deletable, with one pre-built. Each run
  is timed and measured against your usage, and **Usage → Workflows** shows what
  share of your weekly usage they account for. **Export them to a file** and
  import them on another computer, so a workflow built once doesn't have to be
  rebuilt there. See [Workflows](#workflows) and [Carrying workflows to another
  computer](#carrying-workflows-to-another-computer).
- **Pseudonym translation** — load a case's `pseudonym_key.xlsx` (the real↔fake
  map PDF-Linker writes) into the popup and attach it to a chat, or to a
  workflow run. That conversation then shows **you** the real names while
  Claude keeps seeing only the fakes — display-only, and the chat **titles**
  read back in the real case name and number too, in the header, the sidebar
  and the tab, while the title claude.ai stores stays the fake — a warning
  fires if you
  type a **real** value into the composer (or **paste** one, long pastes that
  claude.ai turns into attachments included), and the key file itself is **blocked
  from being uploaded** into any chat unless you expressly override. See
  [Pseudonym translation](#pseudonym-translation).

## Auto-downloading what Claude produces

A workflow step can already be told to save whatever its reply offers. This is
the same thing for the chats you drive yourself: turn it on in the popup and a
file Claude produces is saved as soon as the answer it came with is finished.

**Off by default, with its own switch**, like every other clicker here — it
writes to your disk, and that isn't a decision an extension gets to make on your
behalf.

**It is real-time only, and that is a rule rather than a hope.** A file is saved
out of a reply this page *watched being written*, and out of nothing else. Open
a chat with forty files in it and none of them is saved — not because they look
old, but because no answer arrived while anyone was watching. Turn the toggle on
mid-conversation and the answer already on screen isn't saved either; the next
one is. (A reply still being *written* when you flick the switch counts as the
next one — it lands in front of the watcher, which is the whole test.)

The signal is the one a workflow step trusts: `src/inject.js` reports when the
assistant's `text/event-stream` opens and when its body finishes reading, which
is the turn genuinely ending and doesn't care whether the tab is in front. The
page's own **Stop** control is the fallback where that hook never fires. And a
turn ending is not on its own enough — the answer has to actually be *on the
page*, differing from the one that was newest when the turn began, because the
end-of-turn signal can beat claude.ai's rendering of the answer, and acting on
it then would mark the **previous** reply as the live one. That reply is old,
and its files are precisely the backlog this must never touch.

What it will and won't do besides:

- **Only files a reply offers directly** — the download control on a file card
  inside the message. An **artifact** you would download from its own side
  panel is not one of these: that control lives outside the message, behind a
  menu, and reaching into it is a different feature with different ways to go
  wrong.
- **Several files in one reply save one at a time, in the order offered.** A
  save runs for as long as ten seconds — a menu to chase, a panel to wait for,
  then several rounds of asking whether anything reached the disk — and a
  second one starting in the middle of that used to break both: the first
  save's deferred *Escape* shut the second's menu, and each one's arrival check
  could see the other's download and claim it. One press is outstanding at a
  time now, and the page isn't touched at all while it is.
- **A save is announced only once a file has arrived, matched by name.** The
  toast used to fire the instant something was pressed, which is a claim the
  code was in no position to make — the control may have opened a menu it then
  failed to find a Download in, and it said *"Saved"* regardless. It now asks
  the worker for the recent downloads and looks for **the name it pressed
  for** (Chrome's own `ruling (1).docx` de-duplication folded back first), and
  says which of three things happened: it saved, it pressed a Download and nothing arrived, or
  it found no Download in what opened. A save that didn't happen doesn't count
  against the per-page ceiling either. Where your downloads can't be read at all
  the answer is *"couldn't check"* — never *"saved"*.
- **Never anywhere but your disk.** Cowork draws a file's controls as a
  pull-down — `More ways to open` — listing **Google Drive** first and
  **Download** second. A control naming a destination is not a save control by
  any of the readings here, however plainly it says "save", so the Drive row is
  never the one pressed. The disclosure itself is recognised and opened, and
  then the ordinary rule applies: take a census first, and press only what has
  appeared since and names itself a download.
- **Only once the turn has finished.** A file card can appear while Claude is
  still writing, and a save dialog landing mid-answer is exactly the
  interruption this exists to spare you.
- **A dozen files per reply, twenty per page load.** The page ceiling is the one
  that stops a runaway; the per-reply one only has to sit above what a reply
  plausibly hands over, and a reply handing back a set of documents is the
  ordinary case rather than the pathological one. Where either binds it **says
  so** — a batch that quietly saved the first few and went silent reads exactly
  like the feature failing.
- **A census as well.** Whatever is on the page when the watcher starts — when
  you open a conversation, or turn the toggle on while reading one — is recorded
  as already handled without being clicked. That is belt to the braces above:
  the two rules fail in different directions, and a backlog saved by accident is
  the failure worth paying twice to avoid.
- **Buttons, and links that carry a `download` attribute.** A plain link
  captioned *"Download …"* navigates, and being taken away from the conversation
  you're reading is a worse accident than a file that didn't save.
- **The card is found by what it says**, not by its button. See
  [finding the button](#finding-the-button) — this is what made the first
  version of the feature do nothing at all.
- **Catching up on what's further back** — a second switch, off by default, and
  its own switch because it does the one thing the rule above forbids: saving
  out of a conversation's **backlog**. See
  [catching up](#catching-up-on-files-further-back).
- **Ceilings in both directions** — at most **6 files from any one reply**, and
  **20 per page load** (adjustable in the popup), so a pathological message
  can't fill a folder. They're paced rather than fired in a burst, since each
  one may raise a Save-as dialog.

### Finding the button

The first version looked for a control captioned `Download`, and on the real
page it found nothing — so the feature sat there doing nothing, silently, which
is the worst way for it to fail. Two reasons, and both are now the other way
round.

**A card's control is often unlabelled and often not there yet.** claude.ai
draws what Claude produced as a small card with the filename on it and an icon
to save it; the icon may carry no caption at all, and it may not exist in the
page until the pointer is over the card. So the card is found by the **filename**
— the part that doesn't change when the markup does — and the button is looked
for inside it: an `a[download]` or a blob link first, then a `data-testid`
naming a download, then a caption that says download or save, and failing all of
those, the only control on a card that plainly holds a file. A card with nothing
on it is **hovered** first, since a button drawn only under the pointer can't be
found by looking.

**And "visible" was the wrong test.** A control revealed on hover sits at zero
opacity until then, so insisting on seeing it meant waiting forever for a button
that was right there and clicks perfectly well. Being disabled still counts;
being invisible no longer does.

Widened, too: the search covers the **turn's own wrapper**, not just the prose
element, climbing while the ancestor holds this reply and no other — an
attachment is drawn beside the answer rather than inside it, and so is the
reply's own action bar.

**"No other reply" means another *message*, not another matching element.**
claude.ai nests a `.font-claude-response` inside a `.font-claude-response`, so
counting raw selector matches read every turn as two replies — which doubled the
count and made the inner one impossible to widen at all, since the very first
ancestor it tried already "held another reply": its own outer half. The symptom
was a reply reporting **no controls whatsoever**, on a page where every reply has
Copy and Retry sitting directly under it. Only the outermost match is a message
now.

**A card whose name has no extension.** `ruling.docx` is easy; `Tentative
Ruling` with a small `DOCX` beside it is the same card saying the same thing in
a way a filename match can't see. So a **file-type chip** is a second way in —
but only where it is the *whole* of a piece of text, never a word inside one,
because `I've attached the **PDF**` is a sentence and climbing out of it to
press the nearest button would press **Copy**. Cards found that way are held to
a stricter rule: only a control that *names itself* a download is pressed on
one. The looser "press the only control on the card" applies solely to a card
that carried a real filename.

**Not every `.font-claude-response` is a reply.** `[data-testid="assistant-message"]`
is gone from claude.ai, so the cascade now falls through to the response font —
and a **project's title in the content panel** is drawn in that font too, inside
an `<a href="/project/…">`. That panel renders *after* the conversation, so "the
newest reply" was the panel, and everything downstream was reading the wrong
part of the page: the wrong signature, the wrong turn, the wrong file cards. A
reply is never inside a link, a button, or a file thumbnail, and that is the
whole of the rule now applied.

**A card's only button is often the card.** claude.ai wraps a file thumbnail in
a single `<button aria-label="ruling.docx, docx, 117 lines">`, and pressing it
**opens a preview** — it saves nothing. Pressing that and then closing what it
opened is precisely the shape "it doesn't even attempt to download" takes. It's
still worth pressing, because the Download usually lives *inside* what it opens,
but it is an **entry** rather than the thing itself.

**So what a click opens is chased.** A press does one of three things — saves
the file, opens a menu with Download in it, or opens a preview panel with
Download in it — and rather than guess which container claude.ai is calling
what this month, a census of every control on the page is taken *before* the
click and compared with what is there after. A **new** control that names itself
a download is pressed, wherever it turned up; the strict reading only, since a
sweep of the whole document is not the inside of a card, and a new control that
doesn't say what it does could be Delete. Twice — a menu draws in a frame, a
preview panel takes longer.

**And the card is hovered first, always.** The thumbnail's action slot is empty
markup until the pointer arrives — claude.ai renders the per-file buttons on
mouse-enter — so looking before hovering finds the card's own preview button and
settles for it when a real Download was one event away.

Card shapes are driven through a whole turn in Chromium, from the page's events
rather than the extension's internals: a labelled button, an unlabelled icon, a
button added to the page on hover, a button at zero opacity until hover, a blob
link, a `data-testid` with no caption, a card outside the message element, an
extensionless name with a type chip, an overflow menu holding the real control,
and a reply with no file in it, which must produce no click at all.

### Catching up on files further back

The real-time rule is deliberately absolute, and it costs you the ordinary case:
a file produced ten minutes ago, in the tab you're in, that never got saved
because you'd reloaded, or had the toggle off, or the turn signal missed it. So
there is a second switch — **Also catch up on files further back** — that lifts
exactly that restriction.

**"Further back" means ten minutes by default, not the whole chat** — and the
number is a setting in the popup, anywhere from 1 minute to a full day. Catch-up
is bounded by the clock, and the clock is the turn's own — the time in the conversation
payload, not when you happened to open the page. So opening a chat you worked on
last week saves nothing from it: those turns are hours or days old, and no
amount of scrolling makes them recent. A count of replies was the old bound and
was no measure of age at all; twelve replies is an afternoon in one chat and a
fortnight in another.

A turn whose time can't be read is treated as **old**, not as new. If the
conversation payload is unavailable the popup line says so — *"turn times
unread — nothing older than now can be caught up"* — and catch-up simply stands
still. The failure worth avoiding is the other one.

None of this bounds the live path. A reply watched arriving is saved whatever
the clock says about it: it happened in front of you, which is a better fact
than any timestamp.

It is safe to lift because catch-up can *check*. It reads your **Downloads
folder** (the `downloads` permission, names only — never paths) and skips
anything already there. Two normalisations make that comparison mean anything at
all, because the name on the card and the name on disk are rarely the same
string:

- **Chrome's `(1)` renaming, undone.** A second copy of `ruling.docx` is filed
  as `ruling (1).docx`; without this it reads as a file you don't have and earns
  a third. A number that's part of the name survives — `24STCV83325 (Smith).docx`
  stays itself.
- **The characters a filesystem refuses, folded.** A title like `Verification
  Report: 24STCV83325 Motion for Attorney Fees 8.13.2026.md` reaches disk as
  `Verification Report_ …`, because Chrome rewrites the colon. Compared
  literally the two never match and *every* such file is saved again — so `:`
  `*` `?` `"` `<` `>` `|` `_` all fold to a space on both sides before
  comparing. (The filename pattern had the same blind spot from the other
  direction: it stopped at the colon, so it read the name as beginning after
  it.)

Two things it refuses on principle:

- **A card with no name on it is never caught up.** There is nothing to check it
  against, so saving it would be acting on no information at all — and a chat's
  backlog is exactly where that goes wrong at scale.
- **Nothing is caught up while the check is unavailable.** An unread download
  history is `null`, not an empty list: "I don't know" is not "you don't have
  it", and treating the two the same would save every file in the conversation.
  The popup line says which — `catch-up on, 214 files already in Downloads`, or
  `download history unread`.

It looks back about a dozen replies rather than the whole chat, keeps every
other ceiling (a dozen per reply, twenty per page load, one save at a time, wait
for the turn to end), and does **not** change the census for anything it wouldn't take:
a file you already have is still adopted as handled, exactly as before.

It's its own switch rather than folded into the first because the two carry
different risks, and one of them can write a conversation's backlog to your
disk.

**The check is on catch-up only, and that is the point.** A file produced in
front of you *just now* is saved whatever its name — it is new output, and
claude.ai reuses a title every time you ask for the same report twice. Ask for a
verification report, act on it, ask for it again, and the second one is a
different document wearing the first one's name; skipping it on a name match
would leave you holding the superseded copy and not the corrected one. What the
check exists for is the other case: a file already in the conversation that you
already saved. When a live save does collide with a name you have, the toast
says so — *"you already had one of that name, so this is a second copy"* — which
is only knowable while catch-up has the history read.

### When it says it isn't working

"It isn't working" is three faults with one symptom: the turn wasn't seen to
land, no file was found in it, or one was found and held back. The popup now
says which, under the toggle — `1 offered · saving · 1 reply watched`, or
`0 offered · nothing new · 0 replies watched · census open`. It's written only
when the reading changes, so an idle tab writes nothing.

**Save this reply's files** — in the popup, and **Download the newest reply's
files** in the pill's panel — presses the download on **every file the reply
offers**, in the conversation you're looking at, this second, with **every gate
off**: no census, no live rule, no waiting for a turn to land. It searches the
**whole conversation**, newest answer first, rather than only the last one or
two: the file you want is often several replies back, under whatever was said
after it. Those gates exist so a chat's backlog is never saved unasked; you
asking for these files, on this reply, in front of you, is not unasked.

**The whole reply, not the first file on it.** A reply that hands back a set of
documents — a ruling and its exhibits, a pseudonymised bundle, a run's output —
is one act, and collecting it a button-press at a time is a chance to lose one
each time. The batch saves **one file at a time**, in the order the reply offers
them, each waiting for the one before it to settle; the report says what it is
about to take, each file toasts as it lands, and the tally is written back when
the last one has finished. A reply with a single file on it behaves exactly as
it always did.

**"The same reply" is a different question on each surface, so it is asked
twice.** On Chat the cards are *inside* the message, so the batch is what that
message contains. On Cowork a turn's files sit **outside** it, in artifact
blocks that follow the reply and precede the next one — so there the batch is a
question of position, and the newest reply that produced any files is the one
taken. (The standing rule: Cowork is not Chat with a different address.) Both
paths were driven end to end against a page of several files, on each surface. It runs the *same* finding and clicking the automatic path runs, which
is what makes it a diagnosis as well as a button: if it saves the file, the
finding and the clicking work and a gate was what held it; if it doesn't, it
names the step that failed — no card found, a card with no control on it,
nothing left to press.

The report also says whether a turn has run in this tab at all — how many
assistant streams it saw, how many it recognised as a completion, and whether
the page's Stop control ever appeared. `0 replies watched` on a conversation you
merely opened is correct and expected; the same line on a tab that has been
answering all along is a broken turn signal, and until this those two read
identically.

And when that isn't enough, **What can it see?** in the popup asks the
conversation you're looking at to write down what it actually found: every
control in the newest reply with its caption, `aria-label`, `data-testid` and
`href`; every piece of text that reads as a filename or a file-type chip; which
of them it took for a card and what control it would press on each; and which
gate is currently holding it. **Copy report** puts the lot on the clipboard.

That button exists because this feature has now failed three times on guesses
about markup that can't be inspected from where the code is written — claude.ai
is behind a login. A report that can be pasted turns the next round from a
guess into a fix — the first one run in anger found two bugs in a minute: the
project panel being mistaken for the newest reply, and the card's only button
being a preview trigger.

`scripts/dl-probe.js` is the same thing to paste at the **DevTools console**,
depending on neither the extension nor its modules — useful when the question
is whether the extension is running at all. It sees one thing the in-page
button can't: it counts down first so you can put your **pointer** over the
card, and a control the page only *adds* under a real pointer isn't in the DOM
for anything else to find. (A control merely *revealed* by hover is a different
matter — it is in the DOM the whole time, at zero opacity, and the extension
clicks it happily. The report says which of the two you have.) It also describes
**what is under the pointer** — the element, the card around it, its controls
and its markup — which is what settles the question of *which* thing on the page
everyone is talking about, and lists **every** message candidate rather than
only the one it picked, so a selector matching page furniture is visible in the
report instead of silently changing the answer.

It watches only the newest reply or two, which is what makes scrolling cheap as
well as safe: claude.ai unmounts messages that scroll out of view and mounts
them again when you scroll back, so a watcher reading the whole transcript would
be re-examining a chat's entire history every time you scrolled up.

One thing it deliberately does **not** do is reset itself when a new chat
acquires its URL. claude.ai renames a conversation from `/new` to
`/chat/{uuid}` part-way through its first answer, and a watcher that took a
fresh census at that moment would file that answer's file under history — which
is both the commonest way to ask Claude for a file and the one case where
getting it wrong is most obvious.

The decisions live in `src/autodl.js` (no DOM/`chrome` deps) and are unit-tested
in `test/autodl.test.js`; the DOM around them is `src/autodownload.js`.

## Scheduled sends

Set up from **Options** or the **＋ Schedule a send** button in the pill's
detail panel (which opens the same form as a modal — a shared module,
`src/jobform.js`). Add files by **dragging them (or a whole folder) onto the
drop zone**, or via the Choose files / Choose folder buttons; selections show as
removable chips and are snapshotted at queue time. A folder hands over the files
inside it and not the folder — see [Dropping a folder](#dropping-a-folder) for
what the walk skips and where it stops. Pick a **target**: a new
chat, a Project, or — when opened from the pill while viewing a conversation —
**this chat**, and optionally how much Claude may do unattended (the approval
mode, applied where the composer shows that control); see [Cowork](#cowork).
There is no Chat-or-Cowork choice any more — claude.ai merged the two. Each job stores your files inside the extension
(`chrome.storage`, `unlimitedStorage`) plus an optional prompt. Triggers:

- **When usage resets** — fires just after your 5-hour window rolls over (uses
  the reset time the meter already tracks).
- **At a set time** — a `chrome.alarms` timer.

If Claude is down when a trigger fires, the job **waits** rather than sending
into the outage — see [Outage detection](#outage-detection).

At fire time the background worker opens a background claude.ai tab at the right
composer (`/new` or `/cowork/project/{uuid}`), and a content script attaches the
files (via the hidden `file-upload` input), waits for each upload to finish
(watching the `wiggle/upload-file` response), types the prompt into the
ProseMirror editor, and clicks **Send message** — all by driving the real UI, so
there's no token-harvesting or backend server.

When the upload responses don't reach the page hook, the attachment chips on the
composer confirm the files instead, after an eight-second grace. The chip count
those are measured against is taken **before** the files are handed over. The
change event is discrete, so claude.ai can draw the chip before the event returns,
and a count taken after it treated the new chip as one that was already there.
Runs failed that way with the document on the composer — `0/1 uploads confirmed,
1 attachment(s) visible (tried: file input, then drop)` — after waiting out both
rungs' two-minute deadlines. `test/composer.test.js` drives that ladder on a fake
page with a fake clock.

**Limitation:** a job only fires while your **browser is running and logged into
claude.ai**. There's no headless/while-closed execution (that would require a
hosted backend). "When usage resets" is the common case and your browser is
usually open then; a specific time with the browser closed will fire the next
time it's open.

## Cowork

**claude.ai has merged Chat and Cowork (October 2026), and so has this
extension — as far as anything you choose goes.** A scheduled send or a
workflow chat no longer picks a surface; the forms have no Chat-or-Cowork
field, a job's row names no surface, and the usage pie has no Cowork slice.
**The plumbing is merged too (December 2026).** The merged composer has been
seen (the same `chat-input` on `/new`, `/chat/` and a project's page, with the
permission-mode control on each), so every claude.ai send goes through **one
driver**, `src/cowork-composer.js` — "cowork" is only its file's name — and so
does the file check behind the Folder button and a released draft. The old
Chat driver is retired; `src/composer.js` keeps a send path for Claude Code
(`/code`) alone. A job or workflow saved before the merge that was set up on
Cowork keeps the address it was set up against (its project's
`/cowork/project/{uuid}` page; claude.ai's own `/project/{uuid}` passes the
same check); nothing new stores a surface. The rest of this section describes
the composer and its driver as they were built.

That composer carries a Project menu and a control saying how much Claude may
do without asking. Its menu is headed **Permission mode** and has two rows
(October 2026): **Manual** — *Claude asks before using new tools or opening
new sites* — and **Auto** — *Claude runs on its own and pauses to ask if
anything looks unsafe*. (It used to offer three, worded **Manually approve**,
**Automatically approve** and **Skip all approvals**; the old names of the two
that remain are still read.) A scheduled send and a workflow chat can each name
a mode, applied wherever the composer shows that control; on one that doesn't,
the send goes and its note says the mode wasn't set.

**Skip all approvals is gone, and a saved Skip now means Auto.** A send, a
workflow chat or step, or the popup default saved with Skip asked for Claude to
work unattended, and Auto is the nearest mode left; reading it as "leave it"
would have dropped those sends back onto Manual. The forms and the popup show a
saved Skip as Auto, and a send that applies one says so in its trail. A page
still showing Skip is not one this reads — the mode counts as unknown there.

**The approval mode is set because Cowork does not keep it.** It was removed as
a setting once, on the belief that the control was sticky — that a new tab came
up on whatever was last chosen by hand. The owner's finding is that it is not
kept between sessions, so a send that says nothing lands on whatever claude.ai
chose. So it is back: a job or a workflow step can name its mode, and the
popup's **Default permission mode** is the default every send applies
when its job names none (a job that chose still wins). The switch
is made on the composer — the home, or a project's own page — before the
message goes and verified off the control's own words.

**A switch that cannot be made no longer stops the send** (the owner's
instruction, September 2026, reversing what this used to do). It used to fail
the send outright, on the reasoning that a session under a mode nobody chose is
worse than one that waits; a live run then stood down over a page that was
*already* on the mode it wanted, and the work simply never happened. The mode the page is
already in is one claude.ai chose, and a run that never happens is the worse
outcome — so the send goes, and the job's note says loudly what was asked for,
why the switch failed, and which mode the message actually ran under:
*permission mode NOT set to Auto (…) — sent under Manual*.

Three things about it shape how this works, and none of them is obvious:

- **Nothing in the address says which surface you're on.** Toggling to Cowork
  leaves `/new` as `/new`. A send only lands somewhere distinctive *after* it
  goes — `/cowork/cse_…`, whose id isn't a uuid, so `conversationId` has its own
  arm for it and `settledUrl` its own test. Reading the surface off the DOM is
  the only honest answer, and the page gives one: the approval control's own
  `aria-label` **is** the mode in force. Reading only that exact label was what
  produced the stand-down above, so the control is now found by everything it
  says about itself — an `aria-label` that says more than the mode's name
  (*Permission mode: Auto*), a `title`, the visible words it renders (*Manual*),
  and failing all of those, a control whose label merely says it is the
  permission mode (or, in the old wording, about approvals), which can still be
  opened and its row pressed. The short names are read as whole words only,
  never as prefixes — an *Autosave* button is not the permission control — and
  inside the opened menu a row is matched by how it opens, since its text runs
  the name into the description (*AutoClaude runs on its own…*). A caption
  naming *two* modes names neither — that is prose about permissions, not a
  control set to one. `findApprovalTrigger` is the one
  implementation; the Upload folder button's anchor uses it rather than
  carrying a second finder of its own.
- **The choice is remembered for the whole account, not the tab.** Set Cowork in
  one window and the next window you open comes up in Cowork, whatever else is
  already open. So a 3am job that switches surfaces changes what you find in the
  morning. A send that moves the toggle **puts it back** once the message has
  gone — and where it can't (the toggle lives on the composer home, which the
  send navigates away from), it says so in the job's note rather than leaving
  you to notice.
- **A Cowork job with a Project opens straight into it, by its id.**
  `targetUrl` sends it to `/cowork/project/{uuid}`, built from the stored id
  (never from a Chat sidebar link), and the driver's first phase checks the tab
  is on *that* project's page — the address is the proof, which is stronger
  than a menu row matched by a scraped name. A project that is gone, or one the
  account can't open, sends the tab somewhere else, and the send fails loudly
  rather than going out there: *project "Cutlist" not opened — the tab is not
  on the project's page — it is on /new — not sent*. The page is a Cowork
  address already, so there is no toggle to move (and nothing account-wide is
  left changed), and no menu to open. The approval control and the model menu
  are worked there as on the home; if either is missing from a project's page,
  that is the same loud, survivable note it is anywhere else. A Cowork job with
  no project still goes to `/new`.

  This replaced choosing the project from the composer home's menu, by name,
  which is what the next three points are about. They still describe that menu,
  which a send now reaches only for a project known by name alone, with no id.
- **An open project menu is not a loaded one.** The list comes off the server,
  and Cowork mounts skeleton rows captioned *Loading* while it waits — no rows
  to match, and not even a search box, because that mounts with the list. A run
  that read the menu in that moment stood down with `no row named "Draft
  Tentative Rulings" among ""` while the menu's own text was `Loading` twelve
  times over. So the driver waits for the placeholders to clear before it looks
  for anything, and a menu that never clears is reported as a list that never
  arrived rather than as a project that isn't there.
- **…and it only ever loads in a tab you can see.** That honest report came back
  a day later saying *still placeholders after 33s*, which answered the
  question: the list arrives when the tab is in front and never while it is
  behind, so waiting is the one remedy that cannot work. The driver now asks the
  worker to make its tab **the visible one in its own window** — a window that
  isn't focused still has a visible tab, so nothing you are looking at moves —
  and then opens the menu again, because a query that never started does not
  start just because the tab woke up. Where the tab is in **the window you are
  working in**, switching your tab out from under you is still not the
  extension's to do — so the worker **moves the tab out into a window of its
  own**, unfocused, behind yours. Your window keeps its tab; the send's tab
  becomes visible somewhere else. (The first version of this fix refused here,
  and the send stood down with *the tab was in the background and could not be
  brought forward*.)
- **…and sometimes only in a tab that has focus.** The report after that was
  the owner's: the list comes when the tab is focused. Focus takes the screen,
  so it is the ladder's last rung and an **opt-in** one — the popup's **Borrow
  focus to load a Cowork project list**, off by default. With it on, a tab that
  is on screen and still showing placeholders asks the worker for the screen
  for up to 25 seconds; the menu is closed and opened again with focus; and
  focus is **given back** the moment the project phase ends (by the page), or
  when the loan's ceiling passes (by the worker, for a page that died
  mid-phase). It never switches the tab of the window you are working in, and
  it is never taken back from something you have since clicked into. With the
  switch off, the send says exactly that in its note rather than failing
  silently: *borrowing focus was not done: off — the popup's switch is not on*.
  **One loan at a time.** With several runs going, a second page that asks
  while another holds the screen waits its turn (up to 35 seconds) instead of
  taking it, and a page saying it is done gives back only its own loan.

The approval field defaults to **leave as-is**, the same contract the model
picker has: a job that never mentions it never touches the control. And a mode asked for on a page with no approval
control is **not** quietly treated as satisfied — the message goes, but the
send reports that the mode was ignored and names what the page was showing
instead, because "it must have worked" is exactly the assumption that hides a
markup change until it has cost a week of runs.

In a workflow the approval mode works like the model: set on the chat, and
overridable **per step**, leaving the conversation on it for the steps after —
so one chat can research with the brakes off and then edit a filing with them on.

#### A run starts on Auto

A new session comes up on whatever permission mode claude.ai chooses, and
when that is **Manual**, a workflow run stalls on its first tool call, waiting
for a click nobody is there to make. So **a run's first message into each
conversation reads the permission-mode control, and moves Manual to Auto.** It
is on by default, with its own switch in the popup (**Runs start on Auto**),
because the owner asked for runs to behave this way.

It is deliberately narrow:

- **Only Manual moves.** A page already on Auto is where it is going. A control
  whose mode can't be read is left alone rather than moved on a guess.
- **Only where nothing asked.** A mode set on the chat or the step, or the
  popup's **Default permission mode**, is a choice someone made, and it is
  applied as made. A chat you want to run under Manual is a chat set to Manual.
  The rule replaces "leave it as it is", not a setting.
- **Only at the start.** Each conversation's first message in the run, or the
  first message into a conversation the run hasn't opened yet, which covers a
  re-run starting part-way in. Later steps leave the mode alone, so one you
  switch by hand mid-run stays where you put it.
- **Only runs.** Scheduled sends are untouched.
- **Said, both ways.** A switch it made is in the run's notes (*permission
  mode switched from Manual to Auto — a run starts on Auto*). A switch it could
  not make is loud, and the message still goes, the same as any other mode
  switch (*permission mode NOT set to Auto (…) — sent under Manual*). A control
  whose mode can't be read is left alone, and the send's trail says so.

The decisions are `runRuleApplies` and `runApproval` in `src/cowork.js`
(tested); the driver reads the page at its approval phase.

[Upload folder](#uploading-a-case-folder-into-a-chat) works on a new Cowork
session too, on Cowork's own terms — it borrows this driver's attachment
evidence and renames the session through its header control.

### Cowork sends run on their own driver

*(Still true underneath the merge — see the top of this section: the page,
not the job, now decides when this driver runs.)*

Cowork is **not Chat with a different address**, and nothing built for Chat is
assumed to work there until it has been *seen* working there. The run that made
this a rule switched its model and then silently did nothing else — no project
chosen, no message sent — because everything after the model menu was Chat
plumbing being trusted on a surface that had never confirmed it. The specific
break: Cowork's uploads run inside a worker the page's hooks can't see, so
Chat's "wait for the upload responses" confirmation can never fire, and Chat's
chip selectors counted zero on a composer that was visibly holding the files.

So a Cowork send goes through `src/cowork-composer.js`, a parallel driver that
borrows from the Chat one only what is surface-agnostic mechanics (clicks,
menus, sleeping in a hidden tab) or has been confirmed on Cowork itself (the
Chat/Cowork toggle, the approval menu, the model menu). Everything else is its
own: checking the tab is on the project's own page (or, for a project known by
name alone, choosing it from the menu — a wider net than literal `<button>`s,
with the navigating rows still excluded by name), confirming attachments by what the
composer **visibly carries** — chips or the filenames themselves, truncation
tolerated — and proving the send by Cowork's own evidence (the address becoming
`/cowork/cse_…`, a new human turn, the editor emptying). Every phase reports,
and a phase that fails the message's **address** fails the send loudly — a
message posted into the wrong project is worse than one that waits. The
approval mode is the exception: it leaves a loud note and the send goes (see
above). The decisions live in `src/cowork.js`, pure and tested; the driver holds
only the wiring.

### The press of Send

Once the prompt is in the editor, either driver presses claude.ai's send
control as soon as it is enabled. claude.ai holds it disabled while an
upload finishes, so a disabled control is waited on, up to 15 seconds on
Chat and 30 seconds on the other driver. A control the finders **cannot
find at all** is looked for for only 1.5 seconds, then Enter is pressed in
the editor, which claude.ai sends on too. A click that leaves the prompt
standing gets Enter after about two seconds. Waiting out the whole ceiling
on a button nobody recognised was what left a run sitting with its papers and
prompt in the editor for half a minute before the chat started. A wait of
three seconds or more is written into the run's note, saying whether the
button was missing or disabled (`CUMCowork.sendWait`, `CUMComposer.waitToSend`).

## Workflows

A scheduled send fires one message into one chat. A **workflow** runs a piece of
work through **several chats that talk to each other**, because a second
conversation criticising the first one's output is worth more than asking the
first one to check its own work.

The pre-built example — the one this was built for — is
**Tentative ruling — 3× devil's advocate**:

1. **Chat A** gets the motion papers and drafts the tentative ruling
   (`tentative-ruling` skill).
2. The draft goes to **chat B**, which attacks it (`devils-advocate` skill).
3. The report goes back to **A**, which revises.
4. Steps 2–3 again, and again — **three devil's advocate passes**.
5. **A** does a final substantive pass over the whole thing.
6. **A** runs the `ruling-style` pass over it.

Nine steps, two conversations, no copying and pasting by hand.

### Building your own

**Options → Workflows → New workflow.** Everything is editable, and any workflow
can be **copied** (a copy is yours — the pre-built one is not special) or
**deleted**.

- **Chats worked between** — 1 to 6. Each is its own claude.ai conversation with
  its own destination (new chat, a **Project**, or a **Claude Code** session on a
  repo) and its own **model**, which is the default every step in it inherits and
  can override. Reducing the count moves any orphaned steps to the last remaining
  chat rather than throwing their prompts away.
- **Starting in a conversation you already have** — paste its link into a chat
  and the run picks up there instead of opening a fresh one, which is how a
  workflow continues work you began by hand. It's matter-specific like the
  documents, so Start hands it to the run and clears it from the template; the
  next matter can't inherit the last one's chat. (A chat resumed this way keeps
  whatever model it's on — a chat's own model setting applies only to a
  conversation the run opens, since changing the model of one you didn't open
  would reach into work that was already there. A **step** that names a model
  still switches it: that's an instruction about this step, not an assumption
  about the chat.)
- **That chat as step 0** — tick it and the conversation stands in for the steps
  that would have produced it: its **latest reply becomes the opening hand-off**,
  and the run begins at the first step that isn't in that chat. Point chat A at a
  draft you wrote by hand and the pre-built workflow starts at step 2, carrying
  that draft into the devil's advocate chat, exactly as though it had drafted it
  itself. The reply is read **when the run goes**, not when you press Start, so a
  run scheduled for the small hours takes whatever is in that chat by then.
- **Documents** — **on the run, not on the workflow.** Papers are a matter's, and
  a template that held them would hand the last matter's exhibits to the next
  one; so the workflow editor has no documents field at all, and a run's does.
  Dropped in — **including a whole folder**, see [Dropping a
  folder](#dropping-a-folder) — picked with **Choose files…** or **Choose
  folder…** (a folder whose name carries a case number hands over only its
  `Text Files` and its key, see [A case folder is taken apart, not
  uploaded](#a-case-folder-is-taken-apart-not-uploaded)), or **pasted**: text pasted anywhere in the run's editor
  that isn't a box you were typing in becomes a `.txt` document, the way
  claude.ai turns a large paste into an attachment. It's named from its own first
  line — `Opposition to Motion to Compel.txt` tells you what it is in the list
  where `Pasted text 3` only tells you when you pasted it — with heading marks
  and characters a filename can't hold stripped off, and a number where there's
  no usable title or the name is already taken. There's no length threshold to
  guess at: unlike a chat composer, there's nowhere else here for pasted text to
  go, so pasting it onto the documents field is itself the instruction. Files on
  the clipboard are added as files, not wrapped in one.

  Documents come with a tick per chat saying **who gets them**.
  They default to **every chat**: a chat that has the papers can ignore them,
  where a chat that needed them and didn't get them answers from nothing. Each
  chat also has an **All / Clear** toggle across every document, because doing
  five papers by three chats a box at a time is fifteen clicks and an easy one to
  miscount. A chat's documents upload with its **first** message, the one that
  opens the conversation; a document assigned to nobody isn't uploaded, and the
  editor says so. The count of what will actually go up, per chat, is shown on
  the **run's** row until it starts — that's where there's still something to be
  done about it. A workflow's row doesn't show it at all: a template's papers
  belong to whatever matter is next, and warning that one will upload nothing is
  warning about a run that doesn't exist yet.
- **Combine text documents into one labelled file** (on by default) — twenty
  separate attachments is where claude.ai starts showing Claude fewer than were
  sent, and a batch that arrives incomplete is a worse default than one file. One
  file, listing its contents at the top and marking where each document begins
  and ends, either arrives or doesn't. Only real text is folded in; PDFs and Word
  files still go up on their own. This is deliberately **not** a zip: claude.ai
  makes no promise to read inside an archive, and one attachment it silently
  ignores is worse than several it might.

  The combining happens **once, in the background worker, before the run opens a
  single tab** — not at upload time and not per step. Your documents are stored
  as you dropped them; when the run starts, the worker reads them, writes the
  combined files, and rewrites the run's own document list to point at them.
  Everything downstream then just uploads what it's told, which keeps a piece of
  ordinary string work out of the one place where failure is expensive — mid-run,
  between opening a conversation and uploading to it. A document that can't be
  read is a run that hasn't started yet.

  What goes *in* a combined file is decided per upload, because that's what the
  ticks mean: which chat it's for (the chats can get different papers) and when
  it arrived (papers added mid-run ride a later step, so they form their own
  batch). But chats that would receive **exactly the same file share one** —
  documents default to every chat, so identical sets are the ordinary case, and a
  six-chat workflow building six byte-identical files would be six times the work
  and the storage for nothing. One file ticked for six chats is what a document
  ticked for six chats already does. Chats whose papers genuinely differ still get
  their own. Before a run starts, its row says what it will come to: `uploads: A 3
  · B 3 · 5 text documents combine into 2 files`.

  It never becomes a precondition. A document that can't be decoded, or a
  combination that comes out empty, leaves that group alone and the papers go up
  as they are.
- **Steps** — ordered, each naming the chat it runs in and the prompt to send. A
  step can **carry the previous step's reply** under its prompt (this is the
  hand-off; it's the copy-and-paste the workflow exists to automate), with a
  label so the pasted material is announced — `----- BEGIN DEVIL'S ADVOCATE
  REPORT -----`. Two steps **in the same chat never carry**: that conversation
  already has the material, and pasting it back wastes the context it's holding.
  The editor says so rather than offering a tick that would do nothing.
- **Name each conversation after the run** — a run leaves several chats behind,
  and untitled they are three sidebar rows saying the same thing. Ticked (the
  default), each conversation the run **opens** is titled
  `8.11.26 Motion to Compel Arbitration: Drafting (A)` — the matter, then that
  chat's job within it, then `(Run 2)` on a re-run's. A run nobody named uses
  **when it was created** as the matter — `8.18.26 3:42 PM Tentative ruling:
  Drafting (A)` — because the workflow's name alone is the same for every matter
  it ever runs, and would leave an untitled run's chats indistinguishable from
  the last one's. Only conversations the run opens itself: a chat you
  pointed it at keeps the name it has, because retitling work you started is not
  the extension's business. A title that won't take is a note on the run, never a
  failed step. It is applied **twice** — once the conversation exists, so it has a
  name even if that step then fails, and again once the reply is in, because
  claude.ai titles a new conversation itself a moment after the first answer
  lands and would otherwise write over it. **With a pseudonym key on the run,
  the title goes over in the fake name** — see [The title goes over
  pseudonymized](#the-title-goes-over-pseudonymized). A title an earlier
  conversation already has gets a number: see [A name already taken gets a
  number](#a-name-already-taken-gets-a-number).

- **Files a reply produces** are no longer a workflow's business. A run used to
  have its own switch for clicking whatever a reply offered for download; that is
  now [Auto-download files Claude
  produces](#auto-downloading-what-claude-produces), which does the same thing
  for every chat rather than only for a run's, and does it better — it finds the
  card by its filename rather than by a caption. Two switches for one job meant
  a run saving files while an ordinary chat didn't, for no reason either could
  explain. A file in a reply still doesn't disturb a run: the copy box is matched
  against an exact list of labels, so `Download` can never be taken for it, and a
  file card's own controls sit inside the message where the copy-box search never
  looks.

- **Keep going during a claude.ai outage** (off by default) — a run normally
  holds while [status.claude.com](https://status.claude.com/) reports an outage,
  and picks itself back up when it clears. Most outages are partial, so a run
  that never touches the broken part can lose an afternoon waiting for nothing.
  Ticked, this one presses on regardless. Its runs inherit the answer and can
  differ from it, and a run already **Waiting** has a **Go anyway** button that
  lets every run through the outage in front of it — not every outage after. You
  rarely need either: an outage that names models
  already spares a run on a different one — see
  [Outage detection](#outage-detection).

- **Completing a prompt you've written before** — the same prompts recur, and
  retyping one is a chance to get it subtly different from the version that
  works. Type the start of a prompt used in this workflow or any other and it's
  offered back in a bar under the box: **Enter** takes it, **Escape** dismisses
  it, **↑↓** pick among candidates when there's more than one. Enter is an
  ordinary newline the rest of the time — it only completes while something is
  actually being offered.

  It matches on the **prefix** and nothing cleverer. A fuzzy match that offers a
  prompt you didn't mean is worse than no offer at all, because accepting is one
  keystroke and the wrong prompt looks like the right one until the run has spent
  a turn on it. It also only offers while you're typing at the end of the box, so
  a caret parked in the middle can't have the rest rewritten under it. Where a
  prompt has been written in several places, the most-used comes first.

- **Steps that run at the same time** — press `⇉` on a step and you get another
  one *beside* it rather than after it: `2A`, `2B`, `2C`. They are all handed the
  same thing (step 1's reply), each works in its own chat, none of them sees the
  others, and step 3 is handed **all three replies at once**. Three
  devil's-advocate reports written in parallel and then read against each other,
  in the time one of them used to take. See
  [Steps that run at the same time](#steps-that-run-at-the-same-time).

- **A pause, built into the workflow** — `+ Add pause` puts a gate between two
  steps: the run stops there so you can read what it has produced before the
  rest of it is built on top. It has no chat, no prompt and no model, because it
  isn't a conversation with anything; it's a stop.

  Two kinds, and the difference is what happens when you *aren't* there.
  **Indefinite** waits for **Resume**, however long that takes — the answer when
  reviewing the intermediate output is the point of putting it there.
  **Timed** waits the number of minutes you give it and then carries on by
  itself, with Resume going sooner if you're at your desk. That's the answer for
  work you would *like* to look over but would rather not have sitting all night
  waiting for you: a run that pauses forty minutes after the draft lands is one
  you can catch if you're there and which finishes if you're not.

  A pause doesn't disturb the hand-off it sits in the middle of. The step after
  one carries from the last step that actually produced something, and the step
  before one hands to the next that actually reads — so dropping a pause between
  two chats changes when they talk, not whether. Two steps in the *same* chat
  still don't carry across a pause between them, for the same reason they don't
  without one: that conversation already has the material.

  The run steps **past** the gate before stopping, the way any step is done once
  it has happened, so Resume carries on with what follows rather than stopping on
  the same gate again. The row says which kind it is and, for a timed one, how
  long is left.

- **Adding a step where you want it** — every step's card carries a `＋` beside
  its `✕`, which puts a new step directly below that one and drops the cursor in
  its empty prompt. `+ Add step` at the bottom still adds to the end. Building a
  workflow is mostly noticing a step is missing *between* two you already have,
  and adding it at the bottom and dragging it up five places is the same act with
  more steps in it. A step inserted mid-list takes the chat the alternation calls
  for — the one after the step it follows — exactly as one added at the end does.

- **Reordering** — drag a step by the **grip** on its card. The ↑↓ arrows stay
  for a one-notch nudge, but nine steps is enough that moving one from the end to
  the middle was six clicks, each re-rendering the list under the cursor.
  Nothing moves until you let go: the card you would land above is marked
  instead, so the list doesn't rearrange itself while you're still looking for
  the gap you want.

  A reorder also **gives back a hand-off that only position had suppressed**. A
  step is offered no carry tick at all while it's first, or while it sits
  directly after another step in the same chat — so a `false` there was never a
  decision, and dragging it somewhere neither reason applies restores the default
  rather than silently dropping the paste. A no you actually made travels with
  the step.
- **A model per step** — each step has its own model picker, defaulting to
  *whatever the chat is on*. Set one and the run switches that conversation to it
  before sending, and **leaves it there** for the steps after it, exactly as
  though you'd picked it from claude.ai's own menu. So one chat can draft on
  Opus, be criticised on Sonnet, and be revised back on Opus — the point being
  that you can try combinations without building a chat per model. A step already
  on the right model doesn't touch the picker at all. A workflow that switches
  models says so on its row (`Opus 4.1 → Sonnet 4.5`), and **Steps** names the
  model each step answers on, marking the ones that differ from their chat.
- **"Its output is a tentative ruling"** — a **step** can insist that its reply
  contain a phrase (`NATURE OF PROCEEDINGS` by default, editable) before the run
  **moves to the next step**. Claude's first answer is often a clarifying
  question, a note that a paper is missing, or a turn cut off at the tool-use
  limit part-way through; those are real replies, and none of them is the ruling.

  It guards *moving on*, not only pasting onward. A drafting conversation that
  writes the ruling and then revises it in the **same chat** hands nothing over —
  but a second step sent on top of half a ruling is still a second step working
  from half a ruling, and nothing in the run would ever say so.

  **A reply that isn't the ruling gets one request to carry on.** The commonest
  reason for one is the turn ending at the tool-use limit mid-ruling, and the fix
  for that is a sentence: *"Continue from exactly where you stopped and output the
  complete text in this reply…"*, naming the phrase it must contain. Once, and
  only once — a chat that has now been told twice what to produce is not going to
  be argued into it, and a run that keeps nudging is quietly burning the usage the
  rest of it needs. If the next reply still isn't the ruling the run **pauses**,
  with its phase intact, so Resume waits for a fresh reply rather than re-sending:
  finish the ruling in the chat yourself and that is the reply it takes.

  **The request waits until the reply has actually stopped.** A turn that has
  gone quiet to run a skill looks, from the page, exactly like a finished reply
  that forgot to write the ruling: the only text the turn is showing is the
  block's own caption — *Used a skill*, *Ran skill: record-verification* — and it
  holds perfectly still for as long as the call takes. Nudging there spends a
  turn interrupting work that was going perfectly well — which is what it had
  been doing. So two things have to be true before the sentence goes out. The reply has to *be* a reply:
  the page's thinking and tool captions are furniture, and a turn showing nothing
  but furniture has not answered yet — it can't settle, it isn't skipped, and it
  is never handed to the next chat. And it has to have stopped: nothing
  generating, no completion stream open, and the text unmoved for **a minute** —
  the same window a matching reply must prove before it counts as finished, for
  the same reason. A clarifying question therefore gets its nudge a minute later
  than it used to, which is the whole cost.

  **And finding the phrase does not end the wait.** `NATURE OF PROCEEDINGS` is a
  ruling's *first line*. A step that took the reply the moment it saw those words
  would be taking a heading and whatever had been written in the second since. So
  a matching reply then has to go quiet — nothing generating, no completion stream
  open, and the text unmoved for **a minute** — before it counts as finished. Much
  longer than the ordinary settle, because a ruling that verifies authority by
  live retrieval goes silent for minutes in the middle, and being early here costs
  a whole run where being late costs a minute.

  It sits on the step rather than on the chat because a chat does more than one
  thing. The drafting conversation writes the ruling, then revises it, then takes
  a style pass over it — and "must this reply be a ruling" has a different answer
  for each. Asked of the chat, one answer had to cover them all.

  **None of this is stored, so all of it is retroactive.** The gate is computed
  from the plan every time a step is dispatched, never written into a workflow or
  a run — so a workflow saved months ago behaves by today's rule, and so does a
  run already in flight, including one paused halfway through. There is nothing
  to migrate and nothing to re-create. (A workflow that predates the step-level
  switch had the marker on the *chat*; that one moved onto every step of that
  chat when it was migrated, which is what the chat-level setting meant.)

### Dropping a folder

Drag a folder onto a run's documents area and the files
*inside* it are added — never the folder itself, which as a "document" would
be a row that uploads nothing. So a matter's papers and the
`pseudonym_key.xlsx` sitting beside them go in **one gesture**: select both,
drop them together, the folder is walked and the key is
[recognised on its way past](#pseudonym-translation) and attached rather than
uploaded.

A run's documents field has **two buttons and a drop zone**: **Choose files…**
for the papers themselves, **Choose folder…** for a whole folder, and the drop
zone, which takes files and folders together in one gesture. (⌥/Alt-clicking
Choose files… still opens the folder picker, as it did when there was one
button.) Everything lands in the same walk, so the rules below hold whichever
route you used, and a `pseudonym_key.xlsx` among the files is
[recognised and attached](#pseudonym-translation) whether it came in loose, in
the folder, or in the same gesture as one. Four things the walk decides, in
`src/dropdir.js`:

- **Subfolders are descended**, and files come in the order the folder reads
  in, numbers sorted as numbers — `exhibit-2` before `exhibit-10` — because
  that's the order they upload in and, when they're text, are combined in.
- **What nobody meant to upload is left out**: every dotfile (`.DS_Store`
  beside every Mac folder, and `.env`, which really shouldn't ride along) plus
  `Thumbs.db` and `desktop.ini`. Each would otherwise cost an attachment slot
  and tell Claude nothing.
- **A file already in the list isn't added twice** — same name and same size —
  so dropping the folder again after adding one more paper doesn't double it.
- **The caps are said out loud.** 300 files and eight levels deep; a folder
  bigger than that is taken as far as the cap and the editor says the rest
  were left out, because a truncation nobody mentions is the failure worth
  designing against.

#### A case folder is taken apart, not uploaded

A matter's folder is not a folder of documents. It holds the **originals** — the
filings as they were served, the exhibits, the correspondence — every one of
them in the real names. What is safe to send sits in one subfolder,
**`Text Files`**, holding the pseudonymized text, with the
`pseudonym_key.xlsx` beside it. Handing that whole folder to an uploader sends
the originals, which is the one mistake this feature exists to make impossible.

So a folder whose **name carries a case number** —
`23STCV12345 Smith v. Jones`, `BC123456 Rasho` — is taken apart rather than
walked:

- **Only what is under `Text Files` becomes a document.** Any depth under it,
  in the folder's own order. Typed `Text Files`, `text files`, `Text_Files` or
  `TextFiles`, it is the same folder; `Texts` and `Text Files Old` are not.
- **The pseudonym key is attached, not uploaded** — the same diversion a
  loose key gets, so it lands in the **Pseudonym key** picker below and never
  in a chat. Any spreadsheet in the pick is read as a candidate, wherever it
  sits: inside the case folder, in a subfolder of it, or dropped loose beside
  it in the same gesture.
- **Everything else is left where it is**, and the count is said out loud —
  *"Left 143 other files in the case folder alone."* No folder is uploaded and
  no original is.
- **The run takes the folder's name**, since the folder is the matter — unless
  you have already typed a run name, which always wins.
- **So does the key.** The key it attaches is called by the folder's name from
  then on, wherever keys are listed — so the picker, the runs list, the tab
  group and the key button in the chat all say the same matter.
- **A case folder with no `Text Files` in it adds nothing** and says so. It is
  still a case folder, which is exactly why the rest of it does not go instead.

The same folder goes into a chat you drive yourself through the **Upload
folder** button — same split, same key diversion, same refusals. See
[Uploading a case folder into a chat](#uploading-a-case-folder-into-a-chat).

A folder holding a spreadsheet called **`LEAKS`** is refused whole, before any
of this runs — see [A folder marked LEAKS never
uploads](#a-folder-marked-leaks-never-uploads).

This is **gated on the name and only on the name**. A folder whose name carries
no case number is handed over whole, exactly as it always was — the rules in
this section, nothing removed. And the gate is the same reader the
[case-number gate](#a-case-number-stops-the-run) uses, so a folder taken apart
this way names a run that will be held to having a key covering that number
before it goes anywhere.

The scan behind it is deliberately much bigger than the upload cap: `Text Files`
has to be *reached*, and 300 files into a matter's originals is not far enough
in. Up to 2000 files are looked at; the 300-file cap then applies to what is
actually taken.

A folder over 100 files comes back **whole**, which is worth stating because
the browser API hands folder contents back a hundred at a time and expects to
be asked again — read once, a folder of 140 papers silently becomes 100. The
scheduled-send form's drop zone runs the same module and the same rules.

### A folder marked LEAKS never uploads

Some folders hold papers that must not reach claude.ai at all — not
pseudonymized, not under `Text Files`, not as one combined file. **Put a
spreadsheet called `LEAKS` in the folder and nothing from it goes up**, through
any door this extension owns: the **Upload folder** button on a chat or a Cowork
session, a scheduled send's files, a workflow's documents.

- **The marker is a spreadsheet named `LEAKS`** — `LEAKS.xlsx`, `LEAKS.csv`,
  `LEAKS.ods`, any case. A copy of it still marks the folder (`LEAKS (1).xlsx`,
  `LEAKS copy.xlsx`, `LEAKS 2024.xlsx`), because a marker that stopped working
  the moment the folder was duplicated would be a bar that failed silently.
  `LEAKS.txt` marks nothing, and neither does `leaks-analysis.xlsx`.
- **It bars the whole picked folder**, not the subfolder it happens to sit in.
  A marker four levels down bars everything at the top: marking a matter's
  discovery folder is marking the matter.
- **Nothing from it is taken** — not the `Text Files`, not one paper. A gate
  that lets most of a folder through is not a gate.
- **Each folder is judged on its own.** Drop two folders and a marker in one is
  not a bar on the other. A marker dropped *loose* bars the loose files it came
  with, which is the same rule with the drop itself as the folder.
- **The refusal is loud and it names things** — *"Nothing was uploaded from
  Smith v. Jones: it holds LEAKS.xlsx, and a folder marked LEAKS never uploads.
  14 files were held back."* An operator who has to work out why a pick did
  nothing will pick it again.
- **If the gate itself is not loaded, the pick is refused** rather than allowed.
  A bar against papers reaching claude.ai that fails open is not a bar; the cost
  of failing closed is one reload.

It bars **uploads**, and only uploads. Loading a **pseudonym key** out of a
marked folder still works from [the key button](#the-key-button) — the key is
parsed into the extension and attached, and the `.xlsx` itself never reaches a
composer. That is the whole point of a key: to make the papers that *do* go up
unreadable.

The bar is applied **when the folder is picked**, which is the only moment the
folder is still known — a run holds files, not the folder they came out of. A
run built before you marked a folder is holding files that were allowed in at
the time; delete them from the run.

### A PDF asks before it uploads

The pseudonymized papers reach claude.ai as **text** — the `Text Files` a case
folder holds, and the combined file built out of them. A PDF is the other kind
of paper: most often an original, the filing as served, in the real names. So
**a PDF never uploads on the strength of a pick alone.** Every door asks first,
naming the file, and only the affirmative button lets it through.

**A Word document is held the same way.** It is the draft as written, or a
filing as received, in the real names — the re-anonymize macro writes the
shareable copy as **text**, not as another `.docx` — so everything below that
says "PDF" holds for a Word document too: `.docx`, `.doc`, `.docm` and the
templates (`.dotx`, `.dot`, `.dotm`), known by name or by the type the browser
reads off the file. The question names what it is asking about — **Upload this
Word document?**, **Send this Word document to Claude?**, or "PDFs and Word
documents" for a batch of both — and at the send a card naming a `.docx` or
badged **DOCX** counts as a card badged PDF does. A `.md` or `.txt` export of a
Word document is text, and is not asked about.

The doors:

- **claude.ai's own upload button**, and a PDF **dropped** on the page or
  **pasted** into it. The pick is held before claude.ai's own handlers see it —
  where the [key guard](#pseudonym-translation) stands — and what you let
  through with **Upload anyway** is handed back and confirmed the same way the
  key guard's release is. No notice is put up for a PDF that is not confirmed:
  the confirmation missed PDFs that did land, and one that did not shows by its
  missing chip on the composer (the miss is still written to the console).
- **The Upload folder button**, before anything reaches the composer. A PDF
  under `Text Files` used to go up beside the combined file without a word; now
  it is asked about, and one you keep out is named in the card.
- **A scheduled send's files and a workflow run's documents** — asked when the
  PDF is **added**, not when it goes. Those uploads happen later and on their
  own, often with nobody at the screen, and a question put to an empty room
  would be a send that silently never leaves. The button there reads **Add
  PDF**, because adding it is what you are agreeing to.
- **The send itself — the last door, whatever the PDF came in by.** claude.ai's
  own **+ Add files** was seen to get a PDF past every door above (October
  2026): its pick never reaches the page as an event anything can hold — a
  file input that isn't in the document, or the browser's own file picker,
  tells nobody but claude.ai. So before your Enter or your click on Send goes,
  the composer is read for what it is **carrying**: a card naming a `.pdf`, a
  card badged **PDF**, or a PDF claude.ai's own upload response reported while
  the composer still shows an attachment. One nobody has said yes to holds the
  send behind **Send this PDF to Claude?** — **Don't send** (focused) keeps the
  message and its PDF where they are, so you can remove the card and send
  without it; **Send with the PDF** sends it. A PDF already said yes to — at
  the pick, by the Folder button, or at this send — is not asked about again
  for this message, and the next message asks afresh, even about a PDF of the
  same name. Your draft is never what is read: a file *named* in the message
  is not a file attached to it.

  What this door can and can't stop: a PDF that slipped past the pick was
  already uploaded to claude.ai when you attached it, so this is what stops it
  reaching the **conversation** — and Claude — not what stops the upload. It
  needs no key and runs on every page with a composer, after the [real-name
  gate](#a-real-name-in-the-draft-stops-the-send), so a draft held for a real
  name says that first.

What it holds and what it doesn't:

- **Only the PDFs wait.** Pick a PDF with three text files and the text files
  go on; **Keep it out** keeps out exactly the PDF.
- **No is the easy answer.** Focus starts on Keep it out, and Escape and a click
  outside the box both mean no.
- **A PDF is known by its name or its type** — `brief.pdf`, `BRIEF.PDF`, or a
  PDF saved without its extension that the browser still reads as
  `application/pdf`.
- **One PDF is asked about once.** The extension's own uploads — a scheduled
  send, a workflow step, the Folder button, the guard's own release — reach
  claude.ai's input as synthetic events carrying files you already answered
  for, and they pass. Only a person's own pick, drop or paste is asked about at
  the page, and a drop onto the extension's own send-form drop zone is left to
  that form, which asks for itself.
- **A PDF picked on an input that isn't the composer's** — a project's own
  upload, say — goes back to that same input when you let it through, never
  onto the chat composer instead. (The key guard's release now does the same.)
- **If the question isn't loaded, the PDF stays out** and the note says so. A
  PDF is never let through because the thing that asks about it is missing.

What it can't see: a file added from Google Drive or another integration is not
picked from this computer, so there is no pick to hold. On Cowork the
interception is the same generic DOM mechanics as on Chat, but — as with the key
guard — it is confirmed only on Chat. And a send or a run built before this
existed holds files that were allowed in at the time.

The decisions are `src/pdfflag.js` (pure, tested in `test/pdfflag.test.js`),
the send's among them (`sendAsks`, `pdfsShown`); the dialog every door shows,
and the page's record of what has been said yes to, is `src/pdf-confirm.js`;
the send's wiring sits beside the real-name gate in `src/pseudo-view.js`.

### Steps that run at the same time

Some work fans out. Three devil's-advocate passes over one draft don't need to
know about each other — they need to be *independent*, so that where they agree
is worth something and where they differ is worth more. Run one after another,
that's three long turns end to end; run together, it's one.

Press `⇉` on a step to add another **beside** it. The pair becomes a **wave**,
numbered `2A`, `2B`, `2C`, drawn joined down the side in the editor:

- every member is handed **the same thing** — the reply from the step before the
  wave, exactly as a lone step 2 would have been;
- each works in **its own chat**, and none of them ever sees the others. The
  editor gives a new member a free chat automatically, adding one if it has to,
  and a workflow whose parallel steps share a conversation won't save: they would
  post into it together and each would read the other's answer as its own;
- **the step after the wave gets all of their replies**, folded into one hand-off
  with each labelled by the chat it came from — which is what makes "see if they
  differ" a thing you can ask for in the next prompt;
- **step 3 waits for every one of them.** A wave lands as a unit or not at all.

`⇉ at once` on a card says what a step runs beside; clicking it takes that step
back out of the wave. `＋` on a wave member adds a step *after the whole wave*,
not into the middle of it — a step dropped between two members would split them,
and adjacency is half of what defines a wave (dragging one out is the other half,
and does exactly that on purpose).

**How it runs.** The worker opens each member's chat, sends all of them, and
waits for all of them. Each page reports to a key of its own and never writes the
run: three tabs doing read-modify-write on one record would lose whichever write
landed second, and what would be lost is a reply that cost a full Claude turn.
The worker collects them and writes once, past the whole wave. A member that has
already answered is **not asked again** when a wave is resumed — its reply is
kept and only the missing ones are re-sent.

**What it costs.** Each member is timed separately, and the wave takes as long as
its *slowest* — adding them up would report the saving as a cost. Usage can't be
split: three chats answering at once move one meter, so the figure is recorded
against the wave rather than divided between its members, and the others say why
they're blank.

**One honest caveat.** Chrome throttles timers in tabs that aren't in front, so
the members you aren't looking at may notice their replies a minute or so late.
Nothing is lost and the run doesn't stall — but three at once is not quite three
times faster in the way the arithmetic suggests.

**Every switch the workflow carries is the run's too**, and carried the same
way: only an explicit *off* is off. A setting that failed to travel would be a
run quietly doing something other than what the template you set up says, so
`newRun` is checked against the list rather than trusted to remember.

Workflows saved before any of this are **carried forward once**, in storage: the
two switches that changed default are turned on, the one that went away is
dropped, and the ruling marker is moved from each chat onto that chat's steps.
A stored record holds what it was given rather than what it meant — a
`bundleText: false` from last month is the old default written down, not a
decision — so it is done once and then left alone. After that a *false* is a
decision.

### A workflow is a template

The same workflow runs many matters, so it isn't meant to keep any one of them.
There are two names for that reason, and **each editor shows only its own**:

- **Workflow name** — the template's own, and durable. It keeps this one. Editing
  a workflow is where it can be changed; a run's editor doesn't offer it, because
  renaming the workflow from inside one of its matters would rename it for every
  other matter too.
- **Run name** — the matter in front of you, and only that. Editing a run is
  where it can be changed; a template's editor doesn't offer it, because a
  template holding a matter's name is a template that hands it to the next
  matter. It does **not** default to the workflow's name either: a run that
  borrowed it would sit in the runs list looking like a second copy of the
  workflows list, telling you nothing about which matter is which. An unnamed run
  shows *Untitled run* in grey, which is a prompt rather than a name.

The same split runs through the rest of the editor. **What it does** — the one
line describing the workflow — is the template's, so a run's editor doesn't show
it: a run is one use of a workflow, not a place to redescribe it. **Documents**
are the matter's, so only a run's editor has them. What the two share are the
switches, which the template sets and every run inherits.

And a run that already has its papers **stops asking for them**: the row reads
*3 documents ready — start it when you are* rather than *add this matter's
papers, then start it*, which read as though they hadn't arrived.

Either way the run **keeps the workflow it came from**, shown as a badge beside
its own name and recorded on the run itself — so it survives the template being
renamed for the next matter, rewritten, or deleted outright.

**Create run**, next to Edit and Copy, is how a matter starts. Press it and a run
appears immediately at the top of the **Runs** section — with no trigger, so
nothing can pick it up — and opens for editing. The editor reads in the order the
work is done: the matter's **name**, its **run date**, then its **documents** and
**pseudonym key** — those four are what the matter *is* — and only then how the
workflow is worked (chats, switches, steps), with **when it starts** at the
bottom.

**Saving a run starts it.** The trigger opens on **Run now**, so setting a matter
up and pressing **Save and start this run** is one gesture rather than two — the
second one, coming back later to press Start, is how a matter ends up late, and a
run parked at *Not started* looks exactly like one that is waiting on purpose.
The save and the start are **one message to the worker**, which saves the edit
and arms the run in the same handler: two messages to a service worker that is
allowed to die between them is a run that saves and then quietly never goes. If
it saves and still can't start — the [case-number gate](#a-case-number-stops-the-run),
a time that has passed — it **says so on the spot** instead of leaving you to
notice.

- **Run now** is the default, and the button says so. **When usage resets** and
  **At a set time** start it as you save, at their moment.
- **Not yet** is still in the same select for the matter you really are still
  setting up: it leaves the run at the top of the list marked *Not started*, and
  choosing it on a run that was already queued un-schedules it without cancelling
  it.
- **A run kept for a time, or for the next usage reset, keeps it.** Re-opening
  such a run shows the arrangement it was given rather than *Run now* — an edit
  is not a change of mind about when it goes.
- **With nothing to upload it asks first.** A run about to start with no
  documents ticked for a chat puts the question before it goes — separately for
  *no documents at all* and for *documents attached but ticked for nobody*, which
  are different mistakes. Answer no and the run stays exactly as it was.

Nothing about a matter ever occupies a workflow's row: a workflow has no trigger
and no Start of its own. And because the run owns its copy of the papers,
re-arming the template — or deleting it — can't disturb a run in flight; stored
files are only discarded once nothing, run or workflow, still points at them.

### Carrying workflows to another computer

A workflow is half an hour of writing prompts and wiring chats together, and it
lived in one browser profile's storage. **Options → Workflows** has the two
buttons that get it out: **Export all…** writes every workflow to a JSON file,
and **Export** on a single row writes just that one. **Import…** reads such a
file back on the other machine.

**What travels is the template, not the matter.** This is the same rule the rest
of the section runs on, applied to a file:

| Travels | Stays behind (at both ends) |
| --- | --- |
| Chats, their destinations and models | The matter's **documents** |
| Every step: prompt, chat, hand-off, skill, pause | The attached **pseudonym key** |
| What it does, and the resting name | The **run date** and the armed name |
| The switches — bundling, naming, re-run, outage, window | **Start-in-this-chat** links |
| | What its runs **cost** here |

Documents are the biggest of those and the reason for the rule twice over: they
belong to the run rather than the template, and a template mailed with a client's
brief inside it is a leak by file transfer. The pseudonym key is worse — an id
into *this* browser's key library, which on another machine points at nothing, or
at a different case. Both are said out loud after each export and import rather
than left to be discovered by a run that uploads nothing.

**Re-importing updates rather than duplicates.** Ids ride along in the file, so
export → edit on the laptop → export back → import lands on the workflow it came
from and leaves one row, not two. The dialog names what it is about to overwrite
before it does, and a file whose workflow shares only a *name* with one here
imports as a second row and says so — a different id is a different workflow.

**And the matter waiting here survives it.** The rule that governs the export
governs the import: an update replaces the *template* parts and leaves alone
whatever case is already set up on that workflow on this machine — its papers,
its key, its run date, the name it's armed under, and the conversations it was
pointed at. Bringing your prompts up to date is not a reason to lose the matter
you had waiting. (Chats are re-armed by id, so that round-trips exactly when it
is the same workflow; if the far end changed its chats, the arming is dropped
rather than guessed at, because a run pointed at the wrong existing conversation
is worse than one pointed at none.)

The pre-built workflow is the one exception to matching by id, since each browser
mints its own id for it: an imported pre-built one lands on the pre-built one
that's already here, rather than leaving a second row badged *Pre-built*.

**A file that isn't one says so.** The bundle carries a format version and is
refused outright if it was written by a newer build than the one reading it —
half-reading a shape this build doesn't know is how you get a workflow that looks
imported and runs wrong. Anything in the file that isn't a workflow is counted
and ignored, and every workflow that comes in is rebuilt through the same
constructor a new one is, so a hand-edited file can only carry fields this build
knows about.

**Runs don't travel.** They're a matter in flight, tied to conversations, files
and alarms in the browser they started in. Export the template; start the matter
where you're working.

### Setting a run up from PDF+

PDF+'s Home lists your hearings; each one whose case folder PDF+ has found
carries a **Claude** button (in the PDF+ desktop app). Press it and this
extension's **Options opens on Workflows** with a banner naming the case, its
hearing date and its motion. Then do what you always do: press **Create run** on
the workflow you want. The run's editor opens as usual, with the **hearing date
in its Run date** (where none is typed) and the **case folder's papers added
for you** — exactly as if you had picked that folder with **Choose folder…**.

**Or pick the workflow in PDF+.** The Claude button is a menu of your
workflows (this extension lists their names and ids in `Claude Run Status.json`
for it; nothing of their prompts). Pick one and Options presses that workflow's
**Create run** for you (`autoCreate` in `src/pdfplus-run.js`, once a request):
the run is made as a draft, nothing starts, and its editor opens with the
papers and the hearing date in. Look it over and press **Save and start this
run**. "Choose in the Claude extension…" at the menu's foot is the old way; a
workflow since deleted says so in the banner and leaves you to press Create run. Only one Options page sets a request up, however many are open (a run's window
carries one): the tab the worker brings forward, and among pages loading at
once the first to claim the request's id (`cum_pdfplus_claim`). A page that
finds the request already taken says so rather than blaming the host.

**Every safeguard of Choose folder… applies, because it is the same door**
(`takeFromPdfPlus` hands the folder to `takePicked`):

- only a **case folder** — one whose name carries a case number — is taken, and
  it is taken apart: **only its `Text Files` become documents**, the pseudonym
  key is **attached, never uploaded**, and the originals stay where they are;
  a folder whose name carries no case number is refused (use Choose folder…);
- a folder **marked LEAKS never uploads**, whole;
- a **PDF asks before it uploads**, spreadsheets never ride along, and the caps
  and what was left out are said, as always;
- a run whose name carries a case number still needs a key that covers it
  before it will go anywhere.

**Save and start waits for the key, then goes on its own.** In a run's editor
opened from PDF+, **Save and start this run** is disabled until PDF+'s papers
have come over and the case's pseudonym key is attached (hover it to see which
it is waiting on). Once both are in, the extension presses it for you — the
same press, so the same questions (a PDF, a run with nothing to upload) are
still asked — provided the run is set to start (its When is not *Not yet — leave it set up
and waiting*). The
banner's **Start once the key is attached** switch turns the press off; it
ships on at the owner's request (December 2026), and with it off Save simply
unlocks when the key is in. A folder with no key keeps Save held (attach one
with the key picker and it goes on from there); a pick the LEAKS gate stopped,
or a request the host could not serve, lets Save go and starts nothing.

**Pick the text files, or send them all.** Every text file under `Text Files`
goes up by default. Tick the banner's **Pick the text files** (off unless you
turn it on; remembered, and it covers Next run too) and, before anything is read
across, the run's Documents lists the folder's text files, every one ticked:
untick what should stay home and press **Use these** (Save and start this run
is held until you do). Only a text file can be left out this way; the LEAKS
gate, the key and every other check see the folder as always. Closing the
editor before you press it adds nothing (`textFileChoices`, `keepChosen` in
`src/pdfplusrun.js`; `pickTextFiles` in `src/workflowform.js`).

Only the files that door could take — what is under `Text Files`, and the
spreadsheets (key candidates) — are read across; the rest of the folder comes
as empty stand-ins carrying their paths, so the LEAKS gate and the split see the
whole folder, and a stand-in that ever reached the documents refuses the whole
pick (`src/pdfplusrun.js`). Nothing changes when you use Options without PDF+:
no banner, no difference. **Dismiss** lets PDF+'s request go; an unused one
ages out after two hours.

### Next run: a successive run from the chat

Every chat of a run set up from PDF+ carries a **Next run** button beside
**eCourt**. Press it and pick the workflow from the menu. Options opens in a
window of its own and sets the run up exactly as PDF+'s Claude menu does, with
the same hearing date. Its papers come from **the same case folder, read
afresh** — its `Text Files` as they are now, anything you added since
included — through the same door and every check of Choose folder…. The new
run's chats open in the case's window (its eCourt page's, else the chat's).

**The chat's ruling goes in too, with the fakes.** With the menu's **Paste
this chat's ruling, with the fakes, once the key is attached** ticked (on
unless you untick it; remembered), picking the workflow copies this chat's
latest tentative ruling — NATURE OF PROCEEDINGS through the CONCLUSION, as
Copy ruling cuts it — **as Claude wrote it**: the pseudonyms, whatever the page
is showing (`CUMCopyRuling.rulingWithFakes`, every swap put back; from the
reply on the page, else the kept copy, else claude.ai's own copy of the
conversation). It goes on the clipboard and with the request to the new run.
A chat with no ruling pastes **nothing** (the banner says so) — never what
happens to be on the clipboard. Once the folder's papers are in and the case's
pseudonym key is attached, the text is pasted onto the run's editor as your
own paste there would go: a document named from its first line, judged by
the same paste check against the key just attached. Only then does Save and
start this run go (by itself, under the banner's **Start once the key is
attached**). Text carrying one of the key's real names is held, with the usual
notice: **Paste with the pseudonyms** puts in the faked text and the run goes
on; or press Save and start this run yourself to go without it.

**Each run of a case is numbered.** A case's runs are all named alike (the
case folder and the hearing date), so their chats used to be titled alike: every
run's A was "…: Drafting (A)", and nothing in the sidebar said which run's B
answered which A. Now a run set up from PDF+ or by Next run counts the runs
before it with the same case folder and hearing date, as a re-run does. Its
chats are titled "…: Drafting (A) (Run 2)", "(Run 3)" and so on. The count
starts from the highest earlier run, so deleting a run from the list never
lets a number repeat (`W.caseRunCount`).

**How it knows the folder.** A run made from PDF+'s request keeps where it
came from (`pdfplusOrigin`: the request's id and the case, never the folder's
path). Next run leaves a request in this extension's storage
(`cum_pdfplus_again`, ten minutes) for the Options window it opens
(`#workflows&pdfplus-again`), which reads the folder through the E-Court
host by that ORIGINAL request's id. The host keeps the folders PDF+'s requests
named (E-Court Suite 3.49.48 and later), so it serves the folder even after
PDF+'s request is gone, and still never takes a path from this extension. A
run made before this, or a host older than that, cannot: the banner says to
press PDF+'s Claude button for the case once, and Next run works from its chats
after that. Next run never touches PDF+'s own pending request.

**How it gets there.** Chrome will not let an extension open a folder by its
path, but PDF+ knows where the folder is. It leaves `Claude Run Request.json`
in your Downloads (the case, the date, the folder and its path) and opens
claude.ai with a bare marker (`#cum-pdfplus-run`, never the case's name, which
claude.ai's own page would see); this extension takes the marker off, closes
that tab and opens Options. The papers come through the **E-Court Suite's native
host**, which serves only the folder the current request names, read-only.

**Setting it up, once:** reload this extension (it now asks for native
messaging); copy its id from `chrome://extensions`; and in the E-Court Suite's
`native-host` folder run
`.\install.ps1 -ExtensionId <e-court-id> -ExtraExtensionIds <this-extension's-id>`,
then restart Chrome. Without that the banner simply never shows, and the
editor says so plainly if PDF+'s papers could not be brought over.

**Your runs on PDF+'s Home.** Through the same native host, this extension
keeps `Claude Run Status.json` in Downloads up to date: every run going (queued,
running, held, paused, failed) and those finished or canceled in the last 18
hours, each with its matter, its workflow, where it stands in the runs list's
own words ("Step 2 of 3 · Chat B — waiting for Claude"), its steps (each one's
label, chat, whether it is done, running, next, failed or to come, and how long
it took), why it is held or failed, and the address of the chat it last worked
in. Home draws the case's newest run beside its briefing as a bar of those
steps. Nothing it sent or
received goes in: no prompt, reply, paper or key (`src/pdfplusstatus.js`). It
is written when a run changes and every five minutes while one is going, so
Home can tell a run whose browser went quiet. Without the host, nothing is
written (the reason is kept under `cum_pdfplus_status`) and it is not tried
again for ten minutes.

**Whether Home gets them.** A line under the Workflows toolbar says whether the
last write reached PDF+'s Home (when, and where the file went) or why not, with
the fix: most often Chrome refusing the E-Court native host to this extension,
which `install.ps1 -ExtraExtensionIds <this extension's id>` (the line names
the id) and a Chrome restart cure. **Try again** writes at once. Besides the
runs going or ended in the last 18 hours, every other matter's most recent run
of the last 90 days goes too, so Home can show each case's last run.

### Running one

**Run now**, **When usage resets**, or **At a set time** — the same three triggers
a scheduled send has, sharing the same alarms. They're set at the bottom of the
run's editor, and repeated on the **run's own row** (*Start* on one not yet armed,
*Change* on one already queued) so a matter can be moved to a different time,
switched to the next usage reset, or sent straight away without opening it. Once
a run has started its trigger is history, and **Pause** is the
tool instead. The run then walks its steps: open (or return to) the step's
chat, attach that chat's documents if it's the chat's first message, type the
composed prompt, send, **wait for Claude to finish** — up to **an hour** per
step, since one step can be a long ruling with several tool calls — take the
reply, and carry it into the next step. Progress, the conversation links, and any failure show up
under **Runs**, where a run can be **cancelled** or **resumed** from the step it
stopped on.

**How the reply is read.** The way you would do it: the **copy box** under the
finished answer (an icon-only button, `aria-label="Copy"`, in the action bar
beside Read aloud / Retry), which copies the answer *without* the thinking. The
extension clicks it and captures what the page writes to the clipboard, hooked in
`src/inject.js` — so it needs no clipboard permission, works in a background tab,
and gets Claude's own markdown. All three write paths are hooked
(`Clipboard.prototype.write` with a ClipboardItem, which is the one claude.ai
uses today; `writeText`; and the `copy` event), on the prototype rather than the
`navigator.clipboard` instance, because which one the app reaches for is not ours
to rely on.

**Unrenderable blocks are stripped, never carried.** Where claude.ai can't draw
part of a reply it renders *"This block is not supported on your current device
yet"*, and the copy box copies that notice verbatim. Every source is cleaned of
those blocks before it is judged or carried, so a reply that is part prose and
part unrenderable travels as its prose — handing the shells to the next chat as
the report to revise would produce confident work built on nothing.

The copy is rejected outright if it comes back **implausibly short**, which
usually means a code block's own Copy button answered instead of the message's —
and it is rejected just as firmly if it comes back **not carrying the reply's own
ending**, which is how a long wrong copy is caught. Cowork's copy control has
been seen handing back the turn's *tool prompts*, and a run has been seen
carrying an **open .md document** — a verification report in Cowork's file pane,
which has a Copy control of its own — into the next chat as though Claude had
said it. Two guards, both of them written down once: the copy control is
identified by **the company it keeps** (the reply's action bar carries Retry and
the rating controls; a document pane's toolbar carries none of them), and
whatever comes back has to contain the last of what the page actually rendered,
however little that is. A reply that renders one line above a file it just wrote
is exactly the case the old *"too short to judge, believe it"* rule waved
through.
It then falls back to the conversation payload from claude.ai's API, which takes
the prose **and any artifacts** (an artifact is a tool call whose payload is the
answer; a report written into one would otherwise be dropped). Thinking and tool
results stay out. The rendered message text is the last resort, and if every
source is nothing but placeholder, the step **fails** and says so. **The run does not
depend on the copy box working**: if the hook never fires, harvesting falls
through to the API and the workflow still completes.

**The conversation is the record, not the page.** In a long chat claude.ai
unmounts messages that scroll out of view, so a reply can finish with nothing
about it in the DOM at all — the step then waits out its hour watching an element
that never changes, while the answer sits in the conversation the whole time. So
once the response stream has closed (or the page has been unhelpful for ninety
seconds) the run **asks claude.ai's API directly**, comparing what the
conversation says is the latest reply against what it said before the message
went out. That comparison works whether or not the page is showing anything — and when it
**can't** be made, the failure says which way it failed: the org list refused,
an HTTP status from each org that was asked, a body that wasn't JSON, or a round
trip that never came back. It used to say only *"the Cowork session API was
asked and didn't answer"*, which covers all four and points at none of them; a
step that waited out two hours on a session whose reply had landed an hour
earlier is what that sentence cost. The timeout report also counts the turns on
the page — assistant turns now against at the send, and your own — which
separates *the page never drew the answer* from *the page never took the
message*. The
transcript is also kept scrolled to the bottom — but **only while the tab is
hidden**. The pin stands in for the person a hidden tab doesn't have, keeping
the newest reply mounted; in a tab you are actually looking at, the scroll bar
is yours, and re-pinning it every few seconds would yank you away from whatever
you scrolled up to read. A visible tab losing the pin costs the run nothing —
the conversation API, not the DOM, is the record of whether a reply arrived.

**Knowing the turn is over.** The signal that counts is the assistant's response
stream closing, reported from the network layer (`inject.js` finishes reading the
`text/event-stream` body exactly when the turn ends). That can't be faked by a
pause mid-answer and doesn't care whether the tab is focused, rendered or
throttled. Only a stream from the **completion** endpoint counts, and only one
that closed *after* this step's message went out — so neither an unrelated SSE
nor a leftover signal from the previous turn can release the next step. When it
arrives it **outranks the page**: a Stop control the UI never takes down would
otherwise park a step until it times out.

Failing everything else, a reply that hasn't changed **in fifteen minutes** is
treated as finished whatever the page claims, and the run says that's what it
did — a step that waits out the whole hour to report nothing is worse than one
that moves on and tells you how it decided. That backstop is **suppressed while a
response stream is open**, because then the turn demonstrably hasn't finished:
text standing still means a tool call or a long search, and a skill that verifies
authority by live retrieval can sit silent for many minutes without being stalled
at all.

Failing that, it falls back to the reply text holding still — and that reading is
weak in a background tab, where Chrome throttles timers to about once a minute
and may not run layout at all. So the fallback needs the text unchanged across
several **consecutive** looks, not just a long-looking gap, and **clicking into
the tab resets the window**: everything measured while the tab was hidden was
measured across minute-wide gaps, and cashing that in the moment the poll loop
speeds back up is exactly how a run steps on a half-written answer. The text
itself is read with `textContent` rather than `innerText`, because `innerText`
is computed from layout, and an unrendered tab makes a still-growing reply look
frozen.

A reply also has to differ from what was on screen before the step's message went
out — the transcript can hold just the newest turn in the DOM, so counting
rendered messages is not on its own enough to know a new answer arrived.

### Related runs, run dates, and the list's order

The runs list on the Options page can be read three ways, from the **Sort**
control beside its heading (the choice is remembered):

- **Creation order** — the default, and what the list always did: runs still
  being set up first, then newest first.
- **Run date** — dated runs first, soonest date first (a docket reads
  forward); runs without a date follow in creation order.
- **Related runs** — each group's members pulled together, at the spot where
  the group's first member would have appeared.

**The run date** is a box in the run's editor, beside its name: type it as
`mm/dd/yy` or pick it from the calendar button. A run that has one gets the
date written onto the **end of its name automatically** — `MSJ Rasho 8/12/26`
— after whatever you typed; change the date and the label follows, clear it
and the label goes. (The date lives in its own box, so a name deliberately
*ending* in a bare date-shaped token now belongs there.)

**Related runs** are grouped from the list itself: **Group related runs…**,
check off the runs that belong together, **Save group**. A run belongs to at
most one group — checking it into a new set moves it — and a group that falls
under two members dissolves. Members wear a `⛓` badge **named for the case,
the way the key library names it**: the group's key's hint (`⛓ Rasho`), else
the key's file name, else the earliest member's own matter name — a number
only as the last resort for a keyless, nameless group. **Ungroup checked**
takes runs back out. Grouping also switches the sort to Related runs, since
that's what saving a group is asking to see.

**Updating the key anywhere updates it everywhere the case lives.** Two
kinds of update, both covered. *Refreshing the key's content* (re-loading
`pseudonym_key.xlsx` after a re-run) lands on the same library entry, so
every chat and run attached to it recompiles on the spot — nothing to
re-attach. *Switching which key* from any chat a run owns (the popup's
Attach/Detach) — or from the run's own editor — rewrites the run, **every
run in its group, and their chats** in one move, including any chat-level
attachment that would otherwise shadow the change. A chat no run owns still
attaches and detaches on its own.

**A group has one pseudonym key, because runs are per case.** A group of
related runs is one case, and one case has one key — so setting the key on
any member covers the whole group, and a member never needs (or gets) a
second one. **Save group refuses a mix**: checking off runs that already
carry two different keys is either two cases in one group or one run keyed
wrong, and it says so instead of quietly translating chats with the wrong
case's map. Fix the odd run's key (Edit run), then group.

**A spreadsheet never rides a run's uploads.** The bar is structural, not a
warning: every path that shapes a run's documents drops an Excel file
(`.xlsx`/`.xlsm`/`.xltx`/`.xls`), and the runner's own read of the papers
refuses one, so even a run stored before the rule existed cannot upload it.
Dropping a **pseudonym key** into the documents field gets a better answer
than a refusal: it is parsed and attached **as the run's key** — which is
where it was headed — and never becomes an upload. Any other spreadsheet is
refused by name, out loud.

### Watching one from inside the chat

A conversation a run is driving carries a small pill saying which run, which step
of how many, which chat, whether it's waiting on Claude, and how long the current
step has been going — updating as the run moves.

It **docks onto the usage meter**, in the same stack as the outage warning and
the context alarm, so it rides along wherever you've dragged the meter and the
corner holds one thing rather than two. (The meter builds on its own schedule; a
run pill that arrives first stands at the bottom left and moves in as soon as the
meter appears.) The meter's panel now opens **clear of that stack** instead of
under it, so opening it doesn't bury the Pause you were reaching for.

Beside it is **Pause**. That's the point of it: when something goes wrong you
notice it *here*, in the chat — a prompt in the wrong place, an answer going
sideways, papers that didn't attach — and stopping it shouldn't mean hunting for
the tab that can. Pausing takes effect at the next step boundary and keeps the
run's place, so **Resume** (from the same pill, or the Options page) carries on
rather than starting over. Clicking the pill's text opens Options, where the rest
of the run's controls are.

### Changing a run while it's going

A run carries **its own copy** of the chats, steps and documents it was started
with. The template can be re-armed for the next matter, edited, or deleted
without changing what a run in flight does — and the run itself can be changed
without touching every future run.

A run **pauses itself** if claude.ai reports that *"Claude's response was
interrupted"*. Whatever cut the reply off, what's on screen is a fragment, and
carrying it onward would have the rest of the run build on half a ruling —
convincingly. The run keeps its place and its phase, so once you've looked at the
chat (and asked Claude to continue there, if that's what it needs), **Resume**
waits for a fresh reply rather than sending the message again.

**A step never settles on an answer it didn't watch arrive.** The reply a step
takes has to be one that appeared while it was looking: either the response
stream for *this* message closed, or the text on screen moved, or a turn mounted
after the baseline was read. Text that was already there and never moved is the
*previous* answer sitting where it always was.

That rule earns its place on the one path that used to break without it.
Restart a run at an earlier step and every chat after that point already holds
replies — so a baseline read before the page had drawn the transcript made each
old reply look new, and each step settled on it about six seconds after sending,
one after another, without waiting for anything. So the baseline is now taken
only once the conversation has actually rendered (and only where the URL names
one — a chat being opened fresh has nothing to wait for), and while the page is
still behind the conversation, messages mounting count as history arriving
rather than as an answer.

The exception is deliberate and narrow: re-attaching to a message whose reply is
already sitting there, and re-reading a chat on purpose, both say *whatever is on
screen is the answer* — and requiring a change there would be waiting out the
hour for something that arrived before anyone was looking.

**Pause stops it now, in every chat**, keeping its place, what it's carrying,
and which conversations it's in. It is a decision about the **run**, not about
the tab you pressed it in — a wave is three conversations working at once, and
leaving the other two to finish is two long answers paid for and thrown away.

What "now" means depends on where each chat had got to:

- **The message hasn't gone yet** — it doesn't go. Every slow phase of a send
  asks first, so a pause pressed while twenty exhibits are uploading stops it
  there rather than being noticed a minute later, after it has gone.
- **The message has gone and Claude is writing** — the answer is **stopped**.
  The page's own Stop control, and Escape after it, which claude.ai treats the
  same way and which covers a Stop we failed to find. The rest of that answer is
  being paid for, and a run paused because the prompt was wrong is exactly when
  it is worth nothing.

Every tab a run is driving watches the run's own record and acts the moment it
changes, rather than at its next poll — which for a step mid-upload is no moment
at all. The worker also presses Stop across the run's whole window, which covers
a tab whose step has already handed back but whose reply is still being written.
**Cancel** does the same, and more so.

The run's row then says how far each chat got, because that is the difference
between the two things **Resume** can do: stopped before the message went out,
there is nothing in the chat and the step sends afresh; stopped after, the
message is in the chat and the answer under it is a **fragment** — so the chat is
worth reading first.

**Edit run** opens the same editor the workflow uses, on the run's own copy:
insert a step, reword a prompt, rename a chat, add documents. **Resume** picks up
from exactly where it stopped.

Documents added to a run already under way can't ride a chat's opening message —
that having been sent — so they go up with the **next step in each of their
chats**. Add a reply brief for both chats at step 4 of nine and it attaches to
whichever step comes next in each, not at the start and not at the end.

**Save as workflow** turns a run back into a template. A run that was edited
mid-flight — or whose workflow has since been re-armed, rewritten or deleted — is
the only record of how that work was actually done, so this is how a good
improvised run becomes the way you do it next time. It takes the chats and steps,
with fresh ids so the new template stands alone, and no documents: those papers
belonged to that matter.

**Steps** just reads them out. Every step of the run as it actually stands —
number, chat, what it carries in, how many documents ride with it, whether it has
to see a marker before handing on, and the prompt in full — with the ones already
done marked as such and the next one up marked `next`. It opens nothing and
changes nothing, so a paused or stopped run can be looked over before deciding
whether it needs fixing at all; the editor is for when it does. Pressing **Fix &
continue** closes it — reading the prompts is what you do *before* deciding to
fix, and once you have, they're a wall of text between you and the panel.

### How long steps take

Every finished step records its own time, split into the two things that can be
slow: **sending** (composing the message, getting its documents up) and
**waiting** (Claude answering, which is where the hours go). The chips under a
run show each step's total, hover gives the split, **Steps** spells it out per
step, and the run's row carries the whole: total working time, the **typical**
step, and the longest with its number. Median rather than mean, because one step
that stalled for an hour shouldn't get to describe the other eight. The in-chat
pill counts the current step up as it goes.

The run's row also says **when it ran**: `Started Aug 8, 9:14 AM · finished 4:02
PM · 6h 48m end to end`, with the date repeated on the finish only when the run
crossed a day — which is exactly when you want to be told. A run still going
reads `2h 10m so far`. That figure is the wall clock and the one beside it is
working time; they disagree by however long the run spent paused, held or
waiting on you, and hovering says how much that was. Both are worth having,
because "it took seven hours" and "it did forty minutes of work" are answers to
different questions.

The clock **stops when the run does**. A step paused overnight, or held through
an outage, or stopped on an error and fixed the next morning, spent that time
stopped — not working — and the figure says so, with the excluded time shown
separately where it's more than a moment. A step the run never sent itself (one
you told it had already gone out) has no honest moment to measure from, so it
reports what it can — the wait — and nothing where it would be guessing. Re-doing
a step times the attempt that produced the reply, not every attempt stacked up.

### What a run costs

Each step is also measured against the **usage meter**: the reading before it
goes out, and again when its reply lands. The difference is in **percentage
points of the weekly limit** — the same units as Daily Usage, so it divides
cleanly into the totals there.

- Each step's cost shows in **Steps**, beside its time.
- Each **run** carries its total on its row: `4.6% of weekly used`. If some steps
  couldn't be measured it says how many were, because a total quietly missing
  three steps would read as a cheap matter.
- Each **workflow** carries the **average across its runs**: `~5.1% of weekly per
  run (over 4 runs, last 4.8%)` — what to expect before you start another one.
  Only runs measured end to end are averaged in. It's measured rather than
  authored, so editing a workflow keeps it.
- **Usage → Workflows** puts the two ledgers together: what share of your weekly
  usage over the last 7 days went through runs rather than chats you drove
  yourself, plus an all-time breakdown by workflow.

**A step is only measured when it had Claude to itself.** claude.ai publishes no
per-conversation cost, so the only instrument available is a browser-wide meter —
which means a step that ran while you were working in another chat would be
credited with your work as well as its own. So every claude.ai tab records the
**span of each assistant turn** it sees, by conversation, and a step that
overlapped a turn in any other conversation is **left out entirely**: not
estimated, not apportioned, not recorded as zero. Yours, a scheduled send,
another run — all the same. Steps under a run's own idle chats are its own and
don't count against it.

The other refusal: a step whose usage window **reset part-way through** can't be
differenced at all (the meter went back to zero and what it had counted is gone),
so it's left out too. The weekly window is the one reported for exactly that
reason — it rolls over once a week, where the 5-hour session window can roll over
twice inside a single run.

Both refusals push the same way, which is the direction that can't mislead you:
every figure here is a **floor**. Runs cost at least this much, workflows account
for at least this share. Where a run has steps it couldn't measure, its row says
how many — and a run with any such step stays out of its workflow's average
rather than dragging it down for a reason nothing on the row explains.

### Running one again

**Offer to run a finished run again**, on the workflow, is on unless you turn it
off: a run you never re-run costs a button you don't press, where a run you do
want again and can't costs the whole thing.

The workflow also holds **the answers**, because for most workflows
they're the same every time. Each run keeps its own copy of those answers as well
as of the switch, so one matter can differ without touching the template — and
**Re-run still asks**, so you can change your mind for a single run. A run made
before the workflow had any answers, or from a workflow that has none, falls back
to the same defaults rather than losing the button.

**Start re-run** on a finished row asks three things and then **goes** — it opens
its own window and begins as you press it. A re-run is the same matter again;
there is nothing left to set up, which is the point of it being one press rather
than Create run and a trip through the editor.

**Which step to start at** — **step 1 unless the workflow says otherwise**, with
that step's prompt shown as you pick. A workflow that opens by producing the
thing the rest of it works on has nothing to produce the second time, and says so
on the template so that every one of its runs inherits the answer; a workflow
that has said nothing means the whole thing, again, from the top.

**Whether to use fresh conversations.** The two answers differ in what the chats
already hold:

- **Carry on in this run's chats** (the default). They still have the papers and
  the work, so nothing is re-uploaded and nothing has to be carried in. Cheapest,
  and the right answer when you want the second pass to build on the first.
- **Fresh conversations.** A clean context, which is the point — but it means the
  papers must ride the first step that actually runs rather than one this re-run
  skips. It also offers to **paste the first run's final reply into that step**,
  since otherwise the new chat begins knowing nothing of what came before —
  offered only where the step you chose takes a hand-off at all; where it
  doesn't, the panel says so rather than showing a tick that would do nothing.

**Whether the new conversations get the documents**, which only arises when
they're fresh. On by default, because that's what "the same run, again" means: it
re-stamps each document so it rides the first step that actually *runs* in its
chat, rather than one this re-run skips, where it would never arrive at all. Turn
it off for a re-run that only needs the hand-off, where sending twenty exhibits up
again would waste the turn. The documents stay on the run either way — the record
of what the matter had doesn't change, they simply don't go up.

What you get is a **run already going**, at the top of the list, named
`8.11.26 MSJ (Run 2)` — counted the way you'd say it out loud, the original being
Run 1. A third pass is `(Run 3)`, not `(Run 2) (Run 2)`: the old suffix is
stripped before the new one is added. **Pause** is there if you want it back —
it stops every chat at once and stops the answer being written.

Its **conversations** are named the same way, with the number **at the end**:
`8.11.26 MSJ: Drafting (A)` for the first run and
`8.11.26 MSJ: Drafting (A) (Run 2)` for the next, so a re-run's chats read beside
the ones they repeat instead of the number splitting the matter from the chat it
names. Where the whole thing is too long, the matter is shortened and both the
chat's name and the run number survive — they're what tell one conversation from
another.

### Fixing a partial run

A ten-step run that stops at step six shouldn't have to start again. **Fix &
continue** on the run's row opens a small panel:

- **Continue from** — any step, not only the one it stopped on. Go back a step to
  redo one that went badly, or forward to skip one you've handled by hand. The
  step you pick is **spelled out underneath** — its prompt in full, plus which
  chat and model, what it carries in, its documents, and any marker it has to see
  — and changes as you change the pick. `Step 4 — Drafting` is not enough to
  choose by when the thing you're actually choosing is which prompt goes out
  next.
- **Re-read the previous chat's latest reply** — the conversation the step before
  ran in is still open, and its last answer *is* the hand-off. Ticking this reads
  it fresh (through the same copy box) and carries it into the step being
  resumed, so nothing has to be copied across by hand. That's true even though
  producing that reply was the tail end of the earlier step: what matters is
  what's in the chat now, not what the run last managed to capture.
- **This step's message already went out** — for a step that sent but never got
  its reply back, or for a message you pasted into the chat yourself. Resuming
  then *waits* rather than posting the same message a second time. It's ticked
  automatically when the run stopped that way, because stopping deliberately
  remembers it.

  Waiting here means waiting. Claude counts as **still working** if a Stop
  control is on screen or a response stream is open — neither of which depends on
  guessing at markup — or, failing those, if the chat's last turn is still the
  **human's**. In any of those cases the step sits until a genuinely new reply
  arrives, however long that takes. Only when an answer is already sitting under
  that message does it read what's there. Getting this wrong the other way would
  hand the *previous* question's answer to the next chat and call the step a
  success.
- **Conversations this run is using** — each chat's link, editable, for when a
  run lost track of one (a first step that never settled to a `/chat/` URL, say).

Those first two boxes are **alternatives**, and behave like radio buttons: a
message that has already gone out carries whatever it carries, so re-reading the
other chat would only compose text nobody is going to send. Ticking either one
clears the other. Where the run stopped waiting on a reply, that's the box that
opens ticked — it's an observation about the chat rather than a preference about
it.

Plain **Resume** does the same thing with the defaults, which is usually what you
want. Neither is confused by other open chats: a run addresses a conversation by
its URL, so unrelated claude.ai tabs — including other workflows' — are invisible
to it.

**Running out of usage pauses the run.** Before each step, and every twenty
seconds while one waits, the run reads the meter it already keeps. At 100% of
either window — the 5-hour session or the 7-day week, since a weekly limit blocks
a fresh session just as firmly — it **pauses**, keeping its place, and says when
usage comes back.

It reads the **meter**, never the page. A reply that discusses running out of
usage must not be able to pause a healthy run, and the message text is the one
place that sentence is likely to turn up.

**And it picks itself back up when usage returns.** Nothing about a usage pause
needs deciding — the run stopped because the window was empty, and the window
refills on a schedule — so the pause carries the time it expects to be able to
go again and lifts itself then. The row says so while it waits: *carrying on by
itself when it returns at 3:14 PM*.

The **meter** decides that too, never the clock. The reset time a run recorded
when it stopped is only what the alarm is set by; a window can reopen early,
late, or at a time the meter had wrong, so a wake-up that arrives while usage is
still gone does nothing and leaves the run where it is. Every meter reading is
another chance, which is sooner and more reliable than any alarm.

Two consequences of that worth stating, because both are ways this could sit
there doing nothing:

- **A reading that has outlived its own window doesn't count as "you are out".**
  Usage is read by claude.ai's own pages, so a browser with no claude.ai tab open
  refreshes nothing. A run that ran out overnight would otherwise wait forever on
  a number that cannot change. A reading whose own reset time has passed, or one
  older than the window it measures, is treated as saying nothing rather than as
  saying no.
- **The gate and the resume ask the same question.** If the run's own check
  paused on a reading the resume then treated as expired, the two would take
  turns forever and never open a tab to find out. One predicate answers both.

**Stay paused**, on the run's row, is how you tell it not to. The run stays
exactly where it is and waits for you instead of for the meter — which is the
answer when a nine-step afternoon's work resuming itself at 3am is not what you
want. Pausing a run by hand means the same thing: a pause you asked for is never
lifted by anything but you.

Where the message had already gone out, the pause keeps the phase — so resuming,
by itself or by hand, waits for that answer rather than sending the same message
into a second turn. A turn already generating is left to finish; it's paid for.
What will never arrive is the reply that hasn't started.

**When things go wrong.** A run is driven through the real UI, so it needs your
browser open and logged in. If Claude is down it **waits mid-workflow** and picks
up where it left off (same gate, same 6-hour ceiling as a scheduled send). If the
service worker dies mid-step — which MV3 does routinely — the page keeps going
and writes the result to storage, and the worker takes the run back within 30
seconds. **The same watchdog covers a run that was told to go and never got
going**: arming a run drives it there and then, and a worker that dies in the
middle of *that* used to leave the run sitting at *Not started* with nothing
looking for it — a run set for a time has an alarm, a run set for **now** had
only the call that died. Now it is picked up on the next thirty-second sweep,
so being told to start and starting are the same thing. A step whose message has
already gone out is **re-attached to, never re-sent**, so nothing is ever posted
twice. A run that can't finish fails loudly (a notification, and the error on the
row) rather than going quiet.

**Several runs at once.** Each run keeps its own records, and each remembers
the tabs it opened for its chats. A step that has to be opened again closes the
tab it opened last time if that tab never got as far as posting (still on the
project page or */new*), instead of leaving it behind. A later step finds its
conversation by that tab even after the tab was moved into a window of its own
to be seen. A step that fails in its page with no worker left to hear it is
written on the run by the page and notified, and a step the watchdog has to take
back more than three times stops the run with an error rather than trying for
ever. Resume gives it three more.

### A run's window

**Off by default: a run opens its chats as background tabs in the window you
already have.** That is the plain reading of what a run is — work put behind
whatever you're doing — and a second window is something to find, move and close
rather than something you asked for. **Open this run in a window of its own** is
a workflow setting like every other, so a run inherits it and can change it for
that matter alone.

**A new chat joins the run's chats where they are now.** A run's tab can leave
the window the run started in: a page behind the tab you are working in is moved
into a window of its own to be seen, E-Court Suite moves a case's chat into the
case's window, or you drag it. The run's next new chat then opens in the window
holding its chats (the one it used last, if they are in several), and that
becomes the run's window, rather than going back to the window it started in,
which for a run in your own window is the one in front (`W.runChatsWindow`).
While the run's recorded window still holds any of its chats, nothing changes.

**A run for a case uses only the case's own window.** For a run set up from
PDF+ or by Next run, "where its chats are now" counts only when that window is
the case's own (`W.windowFitsCase`). Your everyday Claude window, with one of
the case's chats opened in it from a link or the sidebar, does not count. The
same test applies to Next run, which used to put the new run in whatever
window it was pressed in, and to **Open chats**. A window is the case's own
when it is one of these:

- the case's eCourt window;
- a window a run of the case opened;
- a window holding nothing but the case's chats (from any of its runs), fresh
  composers, the case's eCourt pages, extension pages and blank tabs.

A Claude conversation from anything else, or another site, rules a window out.
A conversation another case's run recorded (or a run for no case) rules it out
before anything else, even the case's own eCourt page there or a window this
case's run opened (`W.foreignConversations`). Without that, a case's eCourt page
sitting in another case's run window let the next run of that case join it. A
window recorded as one case's is never recorded as another's. A case is known by
its case number, then its folder, then its eCourt case (`W.runCaseKey`), so two
hearings of one case with folders named apart share a window.
Its chats already open elsewhere stay where they are and the run goes on in
them. Only a new chat is placed, in this order: the case's eCourt window, then
a window an earlier run of the case is in, then a new window. Diagnostics
records each choice (`window.pick`) and each window turned down
(`window.refused`).

**A run's chats sit in a tab group**, whichever window they open in — at run
start, as each step opens its conversation, and again when **Open chats**
brings them back. The group is named and colored **for the case**, the way
everything else is now: the key's own label titles it — the case folder it was
picked from, else its hint (`Rasho`) — the color seeds on
the run's key so **every run of one case wears the same color** (a keyless run
seeds on its own id), and a keyless run titles by its matter name. The
grouping is stateless — the run's next tab joins wherever its other chats
already sit, so a browser restart or a group you closed by hand just starts a
fresh one — a tab you grouped yourself is respected, a pinned tab is
never grouped, and any grouping failure is swallowed: it's furniture, and a
run never fails over furniture.

**A Cowork step is more patient, because it has to be.** A step normally settles
on a reply once the text has held still for six seconds — safe in Chat, where an
open response stream *proves* that a pause is a tool call rather than a finished
answer. Cowork shows the page no stream at all, so that proof is gone on exactly
the surface that runs tools between sentences and, on **Manual**, sits
still on purpose while it waits for you. Where nothing about the network is
knowable, the text has to hold still for **thirty seconds across twelve looks**
instead. The cost is seconds on a step that takes minutes; the cost of being
wrong is half an answer handed to the next chat as though it were whole.

The other end moves too. While the page still shows its **Stop** control, a step
waits out a silence for fifteen minutes before deciding the control is simply
stuck — **thirty in Cowork**, because there it is the last thing holding the
turn, everything stronger being absent, and a twenty-minute tool call is a slow
tool call rather than a stuck page.

**A Cowork session is renamed through its own menu.** There is no API for it —
renaming one by hand makes no HTTP request at all, on a page that renames a
regular chat with a plain `PUT` — so a run does what you do: opens the menu on
the session's name — `More options for <its current name>` — chooses **Rename**,
types into the box and confirms. That label is also how the rename is *checked*:
it carries the session's name, so when it comes round to reading the new one the
rename demonstrably took. A dialog closing would only have said the dialog
closed, which is as true of Cancel. Nothing unnamed is ever clicked; a menu with
no Rename in it is closed again and the run says which items it saw. A conversation inside a Cowork *project* is an ordinary
chat with an ordinary uuid and still uses the API, which is better where it
works — no menus, nothing to mis-click.

**A resumed step checks the name it owes.** Naming a conversation normally
happens twice — once when the send opens it, once after the reply lands, so
claude.ai's own auto-title doesn't win. A worker restart between send and reply
used to skip both: the resume payload no longer carried the title, and the chat
sat unnamed for however long the reply took. Now a chat the **run itself
opened** stays the run's to name across a resume (`ownsChatName` — the record
carries an `opened` flag the run's own send set), and a re-attached step checks
while it waits: if the conversation hasn't yet been given the run's name, it is
named right there, not an hour later. A chat you pasted in can never earn that
flag, so your own conversations are never retitled — including records written
before the flag existed, which fall on the safe side.

In a borrowed window a run gives up everything the isolated one provided for
free, and gives it up deliberately: nothing is resized (the window is yours), no
Options tab is pinned into it, **Close window** isn't offered — those tabs were
never the run's to tidy away — and Pause presses Stop only in the conversations
the run actually owns rather than in every tab, since most of them are yours. A
step also never reuses a tab unless it holds a conversation this run already
owns: a first step's address is `/new`, and matching *that* would hand the step
whatever new chat you happened to have open.

With the switch on, each run opens **its own Chrome window**, **maximized** but
**unfocused**, containing only that run's chats. The size is not cosmetic: claude.ai is
responsive, and below its breakpoint it serves a compact client that can't render
every block type, substituting *"This block is not supported on your current
device"* where the content should be. The copy box then copies that notice, and
the shell travels to the next chat as the material to work from. Filling the
screen puts the layout as far from that breakpoint as the display allows.

It is sized **once, when the run opens it**, maximized at creation where Chrome
will take that. Afterwards it is left alone unless it is genuinely too narrow for
the full client, because *sizing a window is a request to the window manager, and
window managers raise the windows they are asked to resize*. That is not what the
API documentation implies and it is what actually happens — a size check that ran
before every step put the run's window in front of whatever you were doing, over
and over, for the length of a run. The check now costs nothing on a window that
is already wide enough, and every call that can still raise one is bracketed:
note which window had the screen, and put it back if it moved. (Only when Chrome
had it. If you were in another application, "restoring" focus to a Chrome window
would be the very theft that guard exists to prevent.)

Nothing is ever activated or brought forward, so a nine-step workflow can grind
away for an hour while you work in your own windows — the run never takes the
screen, and its tabs never pile into whatever you're using.

**A run's tabs borrow the worker's clock.** Chrome throttles timers in a page
that isn't on screen: after a few minutes hidden, `setTimeout` is held to about
one wake-up a minute. A run's tabs are hidden by design, so every wait in the
send path — each of them a fraction of a second — was becoming a minute, and a
step looked like it was waiting for you to come and watch it. (It was masked for
a while by the window being re-maximized before each step, which raised it, which
un-hid the tab — the focus theft above.) So a hidden page asks the background
worker to time its waits: the worker is not a page and is not throttled. Capped
at 25 seconds a time and raced against the page's own timer, so a worker
restarted mid-wait costs a slow step rather than a stuck one. The step heartbeat
runs on the same clock, since a lapsed beat invites the worker to take over a
step that is still going.

**A new chat whose page stays blank is shown, then reloaded.** claude.ai draws a
page nobody is looking at late: a new chat opened behind your work took seven
seconds to show its message box in the usual case and over thirty at worst,
where one opened in view had it within a second, and a run could stop with "no
prompt editor on this page". So after ten seconds a blank page is made the
visible tab of its own window, unless that is the window you are working in.
Where another window covers that one whole, Chrome still counts it as hidden,
and then only the screen itself helps: with the popup's **Borrow focus** switch
on, it is taken for up to twenty seconds and given back. Otherwise the step goes
on waiting, a minute and a half in all (longer where Chrome itself had stalled),
then reloads the page and tries once more before the run stops. Nothing has been
typed by then, so nothing can be sent twice.

**A stalled computer is not a dead chat.** A step whose page stops reporting for
three minutes is taken back, and after four of those the run stops. Time in
which nothing was running (the computer asleep, Chrome stalled) no longer
counts, and one step is counted once every three minutes at most.

No Options page is put into the window. The run's controls are in its chats' own
panel, and the Options page a run was set up on (from PDF+ or Next run) closes
once the run has started: at once where the run's chats are in another window,
else when its first chat opens beside it.

**A step stays with its own conversation, wherever its tab goes.** A run's tab
is an ordinary claude.ai tab, and you can take it somewhere else while Claude is
writing: another chat from the sidebar, a link, or E-Court Suite gathering a
case's window. A step used to follow the page. It then read the other chat's
latest reply as its own, recorded that chat as the run's, and sent the next step
into it, so one case's run steps showed up in another case's chat. Now each step
is pinned to the conversation it was given, or the one its message landed in.
- **While waiting:** it reads only that conversation.
- **If the tab shows another conversation for more than a few seconds:** the
  step lets go without reading anything there. The run picks it back up in a tab
  of its own conversation, and the tab you took away is left alone.
  - If the message had already gone, the step waits for the reply in its own
    chat.
  - If it hadn't gone yet, it is sent there afresh, never into the chat you
    opened.

Runs from before this change keep whatever they recorded. A chat may still show
an older run's steps; that run's name in the panel says which matter it is.

**A chat whose conversation was deleted stops the run.** If you delete one of a
run's conversations from claude.ai's sidebar (its A, say) and keep the other,
the next step for that chat used to land on a fresh composer and send there. The
result was a new, untitled chat that took B's hand-off with none of A's draft,
and the run recorded it as its A from then on. Now that step is not sent. The
run stops with "“Drafting (A)”'s conversation is no longer on claude.ai
(deleted?)". It knows because the chat's recorded address opens a fresh composer,
or because claude.ai answers that the conversation is not found
(`W.expectedConversationGone`, `W.conversationGone`). Re-run it with fresh chats.

### Running several at once

Two runs going together stay out of each other's way, deliberately and at every
level:

- **Windows and tabs.** A run with its own window keeps its chats there, and a step looks for its
  conversation **only inside that window**. A chat you happen to have open
  elsewhere is yours; driving a message into a tab you're reading would be a
  nasty surprise.
  PDF+'s Claude button opens Options in a NEW window, never as a tab of the
  window in front, and a run created there keeps that window as its own (set
  when the run is made, `cum-wf-run`'s `pdfplus`), so the setup and the run's
  chats are one window. Only that new copy of Options acts on the request
  (`#workflows&pdfplus-run`); any other Options page that loads meanwhile, a
  run window's pinned one or a tab Chrome reloads, only shows the banner, so
  several cases launched one after another each get their own window. A run set up from PDF+'s Claude button always gets a window of its own (the
  box is ticked for it; untick it in the run's editor), unless the case's eCourt
  page is open in the case's OWN window (one holding only that case's eCourt
  pages and documents and Claude, `W.isCaseWindow`), in which case its chats
  open as tabs there, beside eCourt (`caseWindowUrl` on the run,
  `caseEcourtWindow`). A window that merely has the case open among other work,
  such as the main eCourt window, is never borrowed. There it is a guest:
  Close window takes only its own chat tabs, and Stop only presses in them.
  The other way round works too: PDF+'s eCourt link for a case names that
  case's run chats, and E-Court Suite puts the eCourt page into the window one
  of them is open in. A run window holding eCourt is shared from then on, so
  Close window takes only the run's chat tabs there as well (`inCaseWindow`).
  And from inside the run: every chat of a run set up from PDF+ for a case
  carries an **eCourt** button beside the run button (⇄), which opens the
  case's eCourt page without going back to PDF+. It stays in the window the
  chat is in: a tab there already showing the case (any of its sub-tabs) is
  brought forward, else the page opens as a new tab beside the chat
  (`cum-open-ecourt`, `W.caseEcourtTab`). The page comes from the run's own
  record (`caseWindowUrl`), so a run PDF+ gave no eCourt link, or one not set
  up from PDF+, shows no button.
  Beside it, **Next run** starts the case's next run without going back to
  PDF+ — see "Next run: a successive run from the chat" below.
- **Conversations.** A run addresses chats by URL, so even the same conversation
  open twice can't confuse it.
- **Signals.** The response-stream and clipboard hooks are page-scoped — a turn
  finishing in one run's tab can't release a step in another's.
- **Storage.** Each run is written under **its own key**, with its heartbeat
  under another. They were once a single shared array that every writer — the
  worker, each run's page, the options page — rewrote whole; with two runs going
  that's hundreds of chances for one to post a copy read a moment earlier and
  undo the other's progress. Separate keys can't collide, and a heartbeat can
  never carry a stale run back over a pause.

Runs started together are driven **concurrently**, not one after another, since
a run is hours long and the second matter shouldn't wait for the first. What
they do share is your Claude usage: two nine-step workflows are eighteen turns
against the same limit, and if it runs out mid-run the outage gate parks them
both until it resets.

If you close a run's window mid-run, the next step opens a fresh one rather than
scattering tabs into the window in front of you. When a run finishes its window
stays — the conversations are the point — and **Close window** on the run's row
disposes of it when you've read them.

**Open chats** brings a run's conversations back: it raises that run's window if
it still has one (adding back any tab you closed). If that window is gone but
one of its chats is open in another window (opened from PDF+'s Home, say), the
others open beside it in that window, and none twice (`showChatsPlan`) — for a
case's run, only if that window is the case's own (else the case's own window
gets them, or a new one); only if
none is open anywhere do they all open in a new window. A run that adopts a
window this way keeps using it for later steps. This is the only place a run's window is given focus —
everywhere else it stays behind what you're doing.

### Diagnostics: how a run went wrong

**Options → Diagnostics** keeps a record of what every run did, step by step,
for when one goes wrong:

- every change to a run, whoever made it: created, status, the step reached,
  **the conversation recorded for each chat** (and whether it replaced an
  earlier one), errors, the window it settled on;
- each step handed to a page: the tab and window it went to, what that tab was
  showing, and how the tab was chosen (the run's own, an open tab already on
  the conversation, or a new one);
- what the page found: the address it was on, the conversation it expected, and
  whether it pinned the step; how the send went (the send's own notes, timings
  included); where the message landed; where the reply was read from (the copy
  box, the conversation API or the page) and how long it was; a step that found
  its chat's conversation gone, or its tab moved to another;
- each step's result as the worker received it, with how long it took, and each
  Next run request.

**No real value from any pseudonym key, and no case name or number, is in it.**
That is enforced three ways (`src/diaglog.js`):

1. **By shape.** An entry holds ids, counts, timings, flags and claude.ai
   addresses reduced to their path (a conversation's id says nothing about a
   case). Fields that carry a matter's words by nature are dropped whatever
   they hold: a run's name, a prompt, a reply, a file name, a case folder, a
   title, an eCourt address.
2. **Scrubbed when written.** Every string that is kept, such as an error or a
   note, loses every case number (both LASC shapes) and every real value of
   every key in the library and the master key. Each word of four letters or
   more in a real value goes too, so a short form the key has no row for
   ("Burger King" of "Burger King, Inc.") is caught. So does every run's own
   name and case folder.
3. **Scrubbed again** when the card shows the log and when it is copied or
   saved, against the keys loaded at that moment. A key loaded after an entry
   was written still scrubs it.

Runs are identified by the first eight characters of their id. A case is told
apart from another by a salted hash of its folder, using a salt that never
leaves this browser, and the copy or file replaces each hash with "case 1",
"case 2". **Copy** puts the whole log on the clipboard as text, ready to paste
into a chat. **Download…** saves it as `Claude Extension Diagnostics <date
time>.json`. Each also carries a summary of the runs the log mentions: status,
step, run number and the conversation recorded for each chat, with no names.
The log keeps the last 4,000 entries, stored a hundred at a time so that adding
a line does not rewrite the rest. **Clear** empties it. Only the worker
writes it; pages send their entries there (`cum-diag`).

## Incognito recovery

claude.ai doesn't save an incognito chat — that's the point of one — so closing
the tab takes the work with it. While such a chat is open the extension keeps a
running copy, against exactly that accident. **Options → Incognito** lists them,
and each can be saved as Markdown through the same exporter the Save button uses.

**Kept for three days, then deleted.** A permanent record of a conversation you
asked not to be recorded isn't a recovery feature, it's a filing cabinet nobody
asked for. The sweep runs in the background worker rather than in a page, so it
happens whether or not you go back to claude.ai, and a record with no timestamp
at all is treated as stale rather than as immortal — "keep it if unsure" is the
wrong way for this particular doubt to fall. **Delete all now** empties it
immediately.

**Only incognito chats.** An ordinary chat is already saved by claude.ai, and
copying it here would duplicate what it holds. A chat is taken as incognito from
its URL — claude.ai writes the key bare, `/new?incognito=`, so what's checked is
whether it was explicitly turned *off* rather than whether it was turned on — or
from an `Incognito` / `Temporary` badge in the header — the **word**, not an
exact caption, since betting on one wording is how a fallback stops falling back.
That's safe because of what it's matched against rather than what it matches: a
leaf node, badge-sized, and **not inside a message**. Text in a message is what
someone *said* about incognito mode, which is not the same as being in it.

That flag rides the **composer** URL, and claude.ai navigates away from it the
moment the chat exists — so the answer is **sticky for the tab**: seen once, this
tab is on an incognito chat until it plainly isn't. Losing the mode at the exact
moment the first reply lands would make this miss the only thing it exists for.
Sticky isn't blind: a tab taken to a *different* conversation, with no flag and
no badge, stops being recorded. And the record is keyed to the **tab**, not the
conversation, because an incognito chat starts at `/new` with no id and acquires
one when it's created — a record keyed on that would split in two at exactly the
moment the first reply arrived.

It reads the rendered page, because there's nowhere else to read it from: the
conversation API has no record of a chat that was never saved. **Read, not
clicked** — this is a conversation you're driving by hand, and a script reaching
for the copy box under your cursor would be its own kind of accident. A reply
still being written is left until it's finished, and a turn caught twice replaces
itself rather than appearing twice.

A record that outgrows 2 MB drops its oldest turns and **says so in the saved
file**, rather than either refusing to grow or quietly looking complete.

## Saving a chat

**Save** sits in claude.ai's header beside Share, and writes the conversation to
a Markdown file — `2026-08-08 Smith v. Jones — MSJ.md`, dated first so a folder
of them falls into order on its own. The point is the *next* chat: a file it can
read is the whole of what the last one worked out, where a summary is whatever
you remembered to include.

It saves the conversation **payload**, not the page. claude.ai unmounts messages
that scroll out of view, so anything read from the DOM would save whichever part
you happened to be looking at.

Three decisions about what goes in, and the file states them so it can't
quietly claim to be more than it is:

- **Thinking blocks are left out.** They're Claude's scratch work rather than
  its answer, and a chat's worth of them would spend the next conversation's
  context on reasoning the conclusions below it already superseded.
- **Artifacts are included.** In this work they're often where the substance
  actually is — a ruling written into a document rather than into the reply —
  and they're fenced in backticks long enough to survive their own contents.
- **Attachments are named, not embedded.** Their bytes aren't in the payload,
  and a file the next chat can't see is better named than silently absent.

Where it goes is [the header slot](#the-header-slot), which it shares with the
table of contents' toggle.

## Getting back a file you uploaded

claude.ai hands you back a file it *produced* — every such reply carries a
download control, and [Auto-downloading what Claude
produces](#auto-downloading-what-claude-produces) exists to press it for you. A
file **you** uploaded has no control at all: the chip in your own message opens
a preview and that is the end of it. When the local copy is the one that has
gone — a folder cleared, a laptop swapped, a case worked on from somewhere else
— the chat is holding the only copy and holding it away from you.

**Files** sits in the tray beside Save. It lists what you uploaded to this
conversation, with a count on the button so you can see the chat is holding
files without opening anything, and gives each one the download claude.ai
never did.

The list is built from the conversation **payload**, not the page: claude.ai
unmounts messages that scroll out of view, so a list read from the DOM would
cover the last few turns and quietly shorten as you scrolled.

Three things it will not do, each of them a way of *appearing* to work:

- **It never hands over a thumbnail as your file.** claude.ai publishes a small
  copy beside the real one; saved under the uploaded name, that is a fraction of
  the picture you sent wearing its label. Thumbnails are excluded as a source —
  they are read only for what they reveal about where the full asset lives, one
  path segment away.
- **It never calls an extract the original.** A text file (`.txt`, `.md`,
  `.csv`) is stored with its text, and that text *is* the file. A PDF's or a
  `.docx`'s extracted content is not: it is the words with the document thrown
  away. Those come back as `brief.pdf.txt`, labelled in the row as extracted
  text, because a `brief.pdf` that no PDF reader will open is worse than an
  honest `.txt`.
- **It never fails quietly.** claude.ai's asset URLs are unversioned and move,
  so each file carries several candidates, tried in order; a row that couldn't
  be fetched says which URLs were tried and what each answered. What comes back
  is checked before anything is written — an HTML page returned with a cheerful
  `200` is the app saying "no such thing", and would otherwise land on your disk
  as a PDF. Where the bytes won't come but claude.ai kept the text, the row
  offers that instead rather than leaving you with a button that does nothing.

**Download all** takes the batch in order, spaced so the browser keeps up, and
says how many landed. Names are made unique across the whole batch — the same
document uploaded to two turns is the ordinary case, and two files called
`brief.pdf` is one file plus a rename you have to open to identify.

The fetch itself runs in the page's own context (`src/inject.js`), because it is
your claude.ai session that is allowed to read the asset; the bytes come back to
the extension to be written. Only claude.ai's own URLs are ever requested: a URL
that arrived inside a JSON payload is not somewhere the session's cookies may be
sent just because the payload put it there.

Two limits worth knowing:

- **An incognito chat has nothing to fetch from.** claude.ai never saved it, so
  the panel says that rather than showing an empty list as "you uploaded
  nothing".
- **Cowork is not confirmed.** Cowork keeps its uploads somewhere this has not
  been confirmed to read, so on a Cowork session an empty list says so out loud
  instead of claiming you sent nothing.

## Uploading a case folder into a chat

A run takes a case folder apart ([A case folder is taken apart, not
uploaded](#a-case-folder-is-taken-apart-not-uploaded)) and then does everything
else too — types the prompt, sends it, waits, hands the reply on. Most work
isn't a run. **Upload folder** is the first half of that on its own, for the
chats you drive yourself.

A folder holding a spreadsheet called **`LEAKS`** is refused whole here too,
before the folder is taken apart and before its key is read — see [A folder
marked LEAKS never uploads](#a-folder-marked-leaks-never-uploads).

It sits **in claude.ai's own composer row**, wherever there is a composer to put
papers into:

- **To the right of the permission-mode control** (Manual / Auto) on Cowork.
- **To the right of the Chat/Cowork toggle** on the composer home.
- **To the left of Send** in an ordinary chat conversation, which carries
  neither of those controls.

That covers a conversation that **does not exist yet** — `/new`, the home
composer, a project's own composer, and the same three on Cowork — **and one
that already does**, chat or Cowork session. Never Claude Code, and never a page
that is a list rather than a place you type. (A composer showing none of those
three anchors falls back to [the tray](#the-header-slot) with Save, the contents
list and Run.)

**Inside a conversation that already exists, two things differ and only two** —
the papers are the same papers:

- **It keeps its name.** Renaming a chat somebody has been working in is not
  what "upload this folder" asked for, and a title is not display: claude.ai
  stores it, syncs it to every signed-in device and searches it.
- **It keeps any key already on it.** A conversation with no key gets this
  folder's — that is the point of bringing the matter into it. One already on
  *this* case needs nothing. One already on a *different* case is left alone:
  swapping a key out from under an open chat re-reads every message in it under
  another matter's map, and a wrong real name over a fake is worse than the
  fake. The [key button](#the-key-button) switches it in one click for anyone
  who meant to.

Both are said out loud in the card rather than left to be noticed.

Everything it has to say goes in a small card, which hangs **above the button**
while you are still on the composer and stands on its own at the bottom of the
window once the send has navigated off it — because the naming happens after
that, and a report swept away by the navigation that caused it is no report.

Press it, pick the matter's folder, and:

- **Only what is under `Text Files` goes up.** The originals beside it — the
  filings as served, in the real names — are left exactly where they are, and
  the count is said out loud: *"Left 143 other files in the case folder alone."*
- **The text files go up as ONE combined file**, `combined-documents.txt`, with
  a numbered index at the top and each document between its own `BEGIN FILE` /
  `END FILE` markers — byte for byte the file a run builds (`W.bundleText`).
  Twelve attachments are twelve things claude.ai may or may not read; one
  labelled file is one. What isn't text — a PDF, a Word file — can't be
  concatenated and goes up on its own beside it (a PDF only once you have said
  yes to it — see [A PDF asks before it uploads](#a-pdf-asks-before-it-uploads)),
  and a single text file is already one upload, so nothing is combined with
  itself.
- **The `pseudonym_key.xlsx` is loaded, never uploaded.** It is parsed into the
  extension's key library under the case folder's name — the same entry the run
  editor's picker and the popup show — and attached to the conversation once it
  exists, so the chat [reads back in the real
  names](#pseudonym-translation), with the [fakes
  toggle](#the-fakes-toggle-beside-upload-folder) beside Folder at the bottom of
  it saying which way you are reading — the same as in a chat a run made. The
  spreadsheet itself never reaches the composer: it is barred from the upload twice over, by the plan and again by
  the list handed to claude.ai. A folder you have picked before finds the key
  it already loaded, without the `.xlsx` having to be sitting there again.
- **Nothing is typed and nothing is sent.** The prompt is yours to write and
  yours to send, which is the whole reason this is a button rather than a run.
- **The chat takes the folder's name when you send it** — through the matter's
  own key first, so `23STCV12345 Smith v. Jones` reaches claude.ai's sidebar as
  `24STCV99999 Marchetti v. Okonkwo`. A title is not display: claude.ai stores
  it, syncs it to every signed-in device and searches it, so the same rule the
  run's titles are held to applies here ([The title goes over
  pseudonymized](#the-title-goes-over-pseudonymized)). claude.ai auto-titles a
  new conversation itself, early, so the name is stamped again on a backoff over
  the first few minutes — and only where claude.ai's own has won. On your screen
  the sidebar still reads `23STCV12345 Smith v. Jones`: the key this button just
  attached translates the title back [for you](#the-titles-read-back-in-the-real-name),
  while the title claude.ai stores stays the fake. The same folder uploaded a
  second time is `… 2` — see [A name already taken gets a
  number](#a-name-already-taken-gets-a-number).

**Where the name can't go over pseudonymized, no name goes.** Not the real one
as a fallback — the note says which of these it was, and the chat keeps
claude.ai's own title:

| What happened | Why it holds |
| --- | --- |
| No pseudonym key came with the folder | There are no fakes to use, and a case folder's own name is the matter's real one |
| The key doesn't replace the case number | A case number is the whole case — unique, public, searchable — whatever the names were changed to ([A case number stops the run](#a-case-number-stops-the-run)) |
| The key library wouldn't read | "Couldn't tell" is not "there is nothing to protect" |
| The key that named this matter has left the library | Same answer: the swap can't be made |

Two more refusals, for the same reason each time — a conversation wrongly named
is worse than one left unnamed:

- **A conversation that was already going is never renamed.** From the address
  bar, one your send just created and one you clicked in the sidebar look
  identical on both surfaces, so the evidence is taken in order of strength and
  the first kind that answers wins: the conversation itself where it reads back
  (its turns and its stamp), and the page where it doesn't (this tab watched the
  composer become it, it holds one turn, the pick was recent). Anything short of
  a clear yes gets neither the name nor the key, and says so — including a
  conversation nothing could read back at all.
- **A folder whose name carries no case number is refused outright** — that is
  not a case folder, and this button will not take an ordinary folder apart on
  a guess.

### Chat and Cowork, by two paths rather than one assumption

[Cowork is not Chat with a different address](#cowork-sends-run-on-their-own-driver),
so the button reads the **surface** before it does anything and then uses that
surface's own plumbing. A Cowork address settles it; otherwise the page's own
Chat/Cowork toggle does; and where neither says — inside a project, say — the
answer is **Cowork**, because its confirmation covers both and Chat's would call
a perfectly good Cowork upload a failure.

| | Chat | Cowork |
| --- | --- | --- |
| Confirming the upload | the upload responses `src/inject.js` sees, chips behind them | what the composer **visibly carries** — chips or the filenames themselves — borrowed from the Cowork send driver rather than written again |
| Naming the conversation | the rename API, the way a run names a chat | the header's own rename control, driven (`C.renameCoworkSession`), retried while the session's page is still building |
| Confirming it's the right conversation | the conversation payload: its turns and its stamp | the same where the payload answers; **the page** where it doesn't — this tab watched the composer become it, it holds one turn, the pick was recent — and the note says when that weaker evidence is what carried it |

What is the same on both: the split, the combined file, the key, the title rule,
and every refusal above.

The decisions are `src/folderup.js` (no DOM, no `chrome`), tested in
`test/folderup.test.js`; the button, the picker and the wait around them are
`src/folder-upload.js`.

## A name already taken gets a number

The extension names conversations in two places — a workflow run's chats and
the Upload folder button's — and the name it would give is often one an earlier
conversation already has: the same folder uploaded twice, a second run under a
matter's name. Two sidebar rows that read the same say nothing about which is
which, so the later one is numbered. The first conversation with a name is 1
without saying so; the next is `Smith v. Jones 2`, then `Smith v. Jones 3`. The
number is the **smallest one free**, starting at 2, and a name too long for the
title limit loses letters from the name, never the number. Case, spacing and
punctuation don't make a different name: `smith v jones` is taken by `Smith v.
Jones`. A re-run's `(Run 2)` is part of the name, so it only gets a number if
another conversation already carries that whole title.

**What counts as taken** (`src/titles.js`):

- **Every chat's name**, read when the name is chosen from
  `chat_conversations_v2`, the list claude.ai's sidebar is drawn from. That list
  knows what has since been renamed or deleted, so a name you freed is free
  again. It is read in pages (`limit`/`offset`); a page that refuses those is
  read bare, and a page that ignores them ends the walk.
- **Every name this extension gave a Cowork session.** Cowork sessions aren't in
  that list, and no list of them has been confirmed, so the names the extension
  gave them are the ones it can vouch for. A Cowork session you named by hand
  isn't seen.
- When the chat list can't be read, the chat names the extension gave stand in
  for it, and the run's note (or the Upload folder note) **says the check was
  partial and why**.

**The choice is made once per conversation and remembered** (`cum_titles`, by
conversation id). A conversation is named several times over while claude.ai's
auto-title competes for it, and every pass has to land on the same name.
Without that, the second pass would find its own `Smith v. Jones 2` taken and
move on to `3`. The note says why a name was numbered: `named this chat
"Smith v. Jones 2" — an earlier conversation is already called "Smith v.
Jones"`.

## Copying just the ruling

A reply that contains a tentative ruling usually contains other things too: a
note about what was assumed, a question about a missing paper, an offer to
revise. Claude separates those from the ruling with a horizontal rule — which
you can't select on the page, but which the copy box copies as `---`, along with
everything on either side of it. What goes into a minute order is the ruling and
nothing else, so copying the reply means pasting it somewhere and then deleting
the bits around it, every time.

**Ruling** sits in a row of its own directly under the reply, with **Links**
beside it, and copies
the ruling alone: from **NATURE OF PROCEEDINGS** through the end of the
**CONCLUSION**, with the rules themselves dropped — including any *inside* the
ruling, since the point is text you can paste straight in. It copies the
**formatted** ruling as well as the plain text, so it lands in Word as a ruling
rather than as `**NATURE OF PROCEEDINGS**` — see [what lands on the
clipboard](#what-lands-on-the-clipboard).

**Always under the reply, never in claude.ai's action bar.** The buttons used
to go into the action bar beside claude.ai's own Copy control, and under the
reply only where no bar could be found. claude.ai now shows every reply's
action bar only while the pointer is over that reply, the newest one's too, so
buttons put in the bar were invisible until hovered, and the pair at the end of
the chat looked missing (the owner, December 2026). Both pairs now go in a row
of their own under the reply as soon as the ruling is finished, and stay there
(`T.rulingSpot`). Replies are found the one way `src/replycopy.js` writes down
(the outermost element only, never a link or button wearing the reply font,
`[data-is-streaming]` as the last resort).

It appears **only on a reply that has a ruling in it**, and not while one is
still being written. A second copy control under every answer in every chat
would be clutter, and half a ruling pasted into a minute order is worse than
none.

Because it reads the page, it copies **what the page is showing** — so on a
chat with a [pseudonym key](#pseudonym-translation) attached, the ruling
reaches the clipboard in the **real names**, ready for a minute order. That is
worth knowing before you paste it anywhere else, and the extension says so
every time: [A copy that carries the real
names](#a-copy-that-carries-the-real-names).

**It reads the page, not the markdown.** On the page a horizontal rule is an
`<hr>` — an element, which is why you can't select it. In text it's three
characters that have to be told apart from a setext underline, a table border
and a row of dashes someone typed. The page knows, so the cut is made there,
and the copy is a **selection copy**: the same thing as selecting exactly that
part of the answer and pressing ⌘C. That also means the write happens inside the
click that asked for it, which is what makes it reliable — see
[why it copied everything once](#why-it-copied-everything-once).

Where the boundaries come from, and why each is where it is:

- **The start is the heading**, not the top of the reply. Anything Claude says
  before the ruling is commentary, whether or not a rule separates it.
- **The end is the first rule after CONCLUSION.** Not the first rule after the
  start: a ruling of any length may well be ruled off between its own sections,
  and ending at the first one would hand back the first section alone. Not the
  last rule in the reply either, which would take the commentary with it.
- **Failing a rule, the first heading after CONCLUSION.** Claude doesn't always
  draw the line, and a ruling has no section after its conclusion — so a heading
  there belongs to whatever was written underneath. A short line set wholly in
  bold (`**Change report**`) counts as a heading here; one ending in a full stop
  (`**IT IS SO ORDERED.**`) stays in the ruling. The same line ends it when it
  sits *inside* the conclusion's paragraph: claude.ai draws a single newline as
  a line break, so `CONCLUSION`, the disposition and `**Change report**` written
  on consecutive lines are one paragraph on the page, and the copy is cut at the
  line rather than at the paragraph.
- **CITATIONS FOR PAGINATION is never copied.** The list of cites Claude puts
  under the conclusion for checking page numbers ends the ruling wherever it
  stands and however it is written — plain capitals, bold, a heading, with a
  colon, or sharing a paragraph with the disposition above it or the first cite
  below. It is named outright rather than left to the heading rule, which only
  sees a line set in bold.
- **CONCLUSION directly over its sentence is still CONCLUSION.** The page's
  plain text drops a line break, so a heading sitting on the line above a
  one-sentence disposition reads as `CONCLUSIONThe hearing is continued…`. The
  blocks are read with their line breaks kept, and the welded form is matched
  too — it once made the button say *no CONCLUSION* and copy the change report
  underneath.
- **CONCLUSION is looked for after the start**, so a "Conclusion" in Claude's
  own remarks underneath can't be mistaken for the ruling's.
- **A rule directly under a line of text is left alone.** In Markdown that's a
  setext heading rather than a break — `CONCLUSION` with `---` under it *is* the
  conclusion heading, and reading it as the end would cut off the disposition,
  which is the one line that has to travel.
- **The heading is matched however it was decorated** — `## NATURE OF
  PROCEEDINGS`, `**NATURE OF PROCEEDINGS**`, `NATURE OF PROCEEDINGS:`, or the
  words sharing a line with something else. claude.ai's wording varies and none
  of them is wrong. But a block that *starts* with the heading beats one where
  the heading shares its line with something ahead of it, which is taken only
  where there is no other.
- **What the page doesn't show isn't the ruling.** claude.ai labels every reply
  for screen readers — `Claude responded:` and the reply's first line — in an
  element clipped to nothing. A reply that opens with the ruling therefore
  carries the heading twice, the first time behind the label, and the label was
  taken for the heading: it went onto the clipboard, the ruling under it went
  whole with its change report, and the button said *no CONCLUSION*. Hidden
  text (the `sr-only` recipe under any class name, or `display: none`) is now
  skipped when looking for the heading, when reading the blocks, and when
  copying.

### What lands on the clipboard

Both forms of it are written out deliberately, because the browser's own answer
to each is wrong for a document you are about to paste into a minute order.

**As text**, every block is separated by **exactly one blank line**. Left to
itself the browser spaces blocks by their margins, so a heading and the
paragraph under it come back glued together where two paragraphs come back with
a line between them — and uneven spacing is the thing you then fix by hand,
which is the work this button exists to save. A **list** is one block, its items
a line each: a blank line between every bullet turns a four-item list into half
a page. A **hard line break** inside a paragraph survives as a line break, rather
than welding the words on either side of it together.

**As formatted text**, every block carries **one thing of its own**: a bottom
margin, so the paragraphs stay separated. Stripping claude.ai's styling takes
its paragraph margins with it, and a target whose own paragraph style has no
space after it — which a pleading template usually hasn't, being double-spaced
and indented instead — would then run every paragraph of the ruling into the one
below it. NATURE OF PROCEEDINGS is not the first line of the paragraph under it.

Otherwise it arrives in the document's own font. A clone taken off
claude.ai's page carries claude.ai's page with it — its classes, and whatever
Chrome bakes in from the computed style — so a paste would otherwise land in the
chat's fonts, line height and margins. Every attribute is stripped, and headings
become **bold paragraphs**: an `<h2>` pasted into Word is Word's own Heading
style, blue and sans-serif, which is not what a section heading in a minute
order looks like. What survives is the structure and the emphasis — the italics
on a case name, which is the formatting that carries meaning.

Nothing else is rewritten on the way: the words, the citations and the emphasis
are exactly as Claude wrote them.

### Why it copied everything once

The first version of this went through claude.ai's own copy box: click it, catch
what it wrote, cut the ruling out of the markdown, put that back on the
clipboard. Three things were wrong with that, and they compounded.

**The write happened after an `await`.** A clipboard write that lands outside
its own click can be refused, and when it was, the clipboard still held what
claude.ai had just put there — the whole reply. So the button looked like it
copied everything, which is exactly what it had done.

**What it produced was plain markdown.** Pasted into a minute order that is
`**NATURE OF PROCEEDINGS**`, not a heading.

**And it had to guess at the rules.** A run of underscores directly under a line
of text was being read as a setext underline rather than a break, so the end of
the ruling was missed and the material below it came too.

All three are gone: the cut is made on the page, and the copy is synchronous
inside the click. The markdown route survives only as a fallback for a message
whose shape can't be read — it is the one path that can leave the clipboard
holding the whole reply, and it now says `Couldn't copy — whole reply` when it
does, rather than reporting success.

The shapes it is checked against, in a real browser with a sentinel on the
clipboard so a stale copy can't pass for a fresh one: rules either side of the
ruling; no rules at all; the ruling wrapped a level deeper than expected; a rule
inside the ruling as well; a reply that opens with the ruling under claude.ai's
screen-reader label, wherever the label sits and however it is hidden; and a
reply with no ruling in it, which offers no button.

Two edges remain, and the button says both out loud rather than leaving you to
find them:

- A ruling with **no CONCLUSION heading** is copied to the end of its block and
  the button says `Copied (no CONCLUSION)` — it may have picked up a sentence
  Claude added underneath.
- Where the ruling **can't be found**, it says `No ruling found` rather than
  copying something else.

**A second Ruling button at the bottom of the chat.** When the newest reply
is not the latest ruling (you kept talking after it), that newest reply gets a
second **Ruling** button too, with its own **Links**, in a row under it. It copies
the **most recent** ruling higher up, exactly as that ruling's own button
would. Only a reply that actually **holds** a ruling counts: a block that opens
with NATURE OF PROCEEDINGS, or the all-caps heading sharing its line plus a
block that opens with CONCLUSION. A reply that only talks about one does not,
so a chat with no ruling gets no second button. There is only ever one second
button. It stays on the newest reply until a new response comes in, even when
claude.ai unloads the ruling's reply as you scroll away from it: the ruling is
remembered, and a copy of it is kept so the button still copies it.
`T.latestRulingCopy` keeps that state.

**Both buttons copy the names the page is showing.** With translation on, the
copy has the real names; with the fakes toggle on (or a run's hold), it has the
fakes. That holds for the kept copy too. It is stored as claude.ai wrote it and
translated at the moment of the copy (`CUMPseudoView.originalClone`,
`showLike`), so flipping the toggle after the ruling scrolled away does not
leave a stale set of names in it. Replies are recognised by claude.ai's own
text (`nodeOriginal`), so flipping the toggle does not move or drop the button.

**Links, beside both Ruling buttons.** One click opens every link in the
ruling, the way the pdf viewer's **Shift+Space** opens a selection's links.
They are taken in reading order, then the **cases** go first (a full cite, a
supra or a short form) and the code sections and other links after, so the
cases land as one run of tabs on the left and the rest to their right. Each
destination opens once: two links that differ only in a pin anchor are the
same case. Tabs open behind the chat, right after its tab, as **one tab group
named for the chat** ("Smith v. Jones MSJ Links", `T.linksGroupTitle`), so two
chats' groups are told apart and a group can be collapsed or closed as one
(`T.orderLinks`, `T.linkKey`; the worker re-checks with `T.linksToOpen`, at
most 120).

**Press again to close.** While the tabs a press opened are still open, the
button reads **Close links**, and pressing it (or the other Links button for
the same ruling) closes them. Only those tabs are closed, and only the ones
still open. Close them by hand and the button goes back to **Links** within a
few seconds. The worker keeps each set by the chat and the ruling, in session
storage, so it survives the worker restarting and is gone with the browser.

**Each Links button acts on one ruling.** A ruling's own Links opens that
ruling's links and no other ruling's. The bottom Links opens the most recent
ruling's, as the bottom Ruling button copies it.

Only the ruling's own links count, from NATURE OF PROCEEDINGS through the
CONCLUSION. The pdf viewer does not put its links in the reply: it paints them
in its own layer over the page, and only for citations on screen. So the
button asks the pdf viewer for its whole inventory instead, over a page event
(`cl-citations-request`, answered at once with `cl-citations`: every citation
in the loaded text, with its kind and where it sits; see the pdf viewer's
*Citation links on claude.ai* page). It keeps the citations lying over the
ruling, with no scrolling. A pdf viewer without that hook gets the old way:
the button scrolls the ruling through the view, half a screen at a time,
gathering the strips lying over it, then puts the view back. Ordinary links
inside the ruling count either way. The label says how many opened, or
`No links found`.

The bottom Links button, with the ruling scrolled far away and unloaded, does
not go looking for it. It already has the ruling's text (the kept copy, or
claude.ai's own copy of the conversation), so it hands that text to the pdf
viewer (`cl-citations-in-text`, answered with `cl-citations-in-text-result`:
each citation's link, kind and place in the text) and opens what comes back,
cases first. Only a pdf viewer without that hook gets the trip up to the
ruling.

**A ruling the page has not shown.** Open an old chat and go straight to the
bottom, and claude.ai may never load the ruling higher up. The extension asks
the conversation itself (the same cached fetch the contents list uses) whether
a reply above the newest one holds a ruling (`T.holdsRulingText`), and if so
the bottom buttons appear anyway. Pressed, they scroll up to that ruling
(matched to the payload by `T.textKey`), let claude.ai load it, copy it or
open its links, and put the view back: at the bottom if you were there,
otherwise with the same reply where it was. A copy needs the click that asked
for it, so if the trip up took too long the label says `Found — click again to
copy`, and the next click copies at once.

**No Ruling buttons on Claude Code.** Neither button appears on
`claude.ai/code/…` pages (`T.rulingPage`).

The boundary rules live in `src/tentative.js` (no DOM/`chrome` deps) and are
unit-tested in `test/tentative.test.js`; the button is `src/copy-ruling.js`.

## Pseudonym translation

PDF-Linker scrubs a case's filings and writes `pseudonym_key.xlsx`, the
real↔fake map; the exports that reach Claude carry only the fakes. This
feature closes the reading gap: the person who knows the case by its real
names shouldn't have to keep the key open in Excel to follow a draft.

**Loading a key.** From the [key button](#the-key-button), **Load key from case
folder…** picks the *matter's folder* and takes only the `pseudonym_key.xlsx`
out of it. Nothing else in that folder is opened, uploaded or looked at — the
papers are the [Folder button](#uploading-a-case-folder-into-a-chat)'s business
— and picking the folder rather than the file is the whole point: every case's
key is named `pseudonym_key.xlsx`, so the *file* can't say which matter it is
and the *folder around it* can. The key is called by that folder's name from
then on, everywhere a key is named. The popup's **Load pseudonym_key.xlsx…**
still takes a loose file, for a key that has no folder.

Either way it is parsed in the extension (`src/xlsxread.js` reads the workbook,
`src/pseudo.js` reads the map) and the parsed rows are stored in
`chrome.storage.local` — with the workbook itself kept beside them
(`src/keyfile.js`) so the panel can [hand it back](#the-key-button). Loading is
not uploading — the file goes nowhere. The key is read the way
`DeAnonymize.bas` reads it: columns found by **header name**, never position;
an operator keep (`no`, `never`, `[bracketed]`, `{braced}`) in the Replacement
cell is an instruction, not a pseudonym, and is skipped; an **alt spelling**
row is forward-only (its real still warns, its fake belongs to the canonical
row); and a fake claimed by two canonical reals is **retired from reversal
rather than guessed at** — the macro's own fail-safe.

**Which sheet the bindings come off is the macro's rule too, and it took a
fix.** PDF-Linker writes two tabs: `Pseudonym Key`, the bindings that were
applied to the exports, and `Pinned (never in text)`, bindings no export ever
carried — a party pinned so a later run reuses the same fake. `DeAnonymize.bas`
finds the first **by name**, falls back to the **first** tab that is not the
pinned one, and then STOPS — one sheet, never a set — and says why: a pinned
row can bind a real value the applied sheet also binds, *under a different
fake*, so loading both makes two rows claim one pseudonym and the ambiguity
guard retires **both**. Reading the pinned tab doesn't merely add dead rows —
it retires live ones. The extension had been reading every sheet with the
header on it, and that lands two different ways. A pinned row **on an applied
row's fake** retires both, and the applied party then reverses nowhere at all —
a chat title carrying it read back in the fake with nothing on the page able to
say why. A pinned row **on the same real** under its own fake retires nothing,
since the grouping is by fake; what it did instead was quieter, because the
forward map is first-seen and with the pinned tab first in workbook order a
title went out wearing a fake that appears in **no export** — readable, but
naming the case by something Claude was never shown, and putting a binding that
was never applied into the master key. Now the tabs are told apart, and the reversible rows come off **one sheet**,
which is the macro's rule and not a detail. Taking every tab that is not named
exactly `Pinned (never in text)` means a reserved tab under any *other* name —
a PDF-Linker that words it differently, an operator's own scratch tab — is read
as applied, collides with the live rows, and retires them. The macro cannot
have that bug, because it stops at the first sheet it accepts. Pinned rows
still ride along for the **warning** — a pinned party's real name is exactly
what must not be typed — and take no part in the reversal, in the ambiguity
grouping, or in naming the case. Where both tabs bind one real, the **applied**
fake is the one the cleaner and the title use, whatever order the workbook
holds the sheets in, because that is the one a reader can reverse.

The same fix corrected what counts as ambiguous. Two rows on one fake are
ambiguous **only where the reals actually differ**, which is the macro's own
test rather than a row count: a caption shouts its parties and the body does
not, so `GARDELLA` and `Gardella` are two rows against one fake that restore
identically (the swap recases from the matched text). Retiring those took the
caption's own parties out of the reversal — and a case folder's name is made of
exactly those.

**A key already in the library is re-read** when the reader changes, since the
library stores the parsed rows rather than the workbook and a fix would
otherwise heal nothing already loaded. The kept workbook (`src/keyfile.js`) is
parsed again on the worker's next start, under the same library id so every
chat and run attached to it follows, and the [master
key](#the-master-key-every-case-distilled) is re-distilled from the corrected
rows. A key whose workbook was **not** kept — too big, or loaded before that
store existed — can't be healed that way; it keeps translating by the rules it
was read under until its spreadsheet is loaded again. Nothing on screen says
which reader made a key.

The [master key](#the-master-key-every-case-distilled) follows the library, and
only the library. A case whose key is still loaded is re-distilled from the
corrected rows — the case entry is replaced outright, so nothing of the old
reading survives it. A case whose key has since **left** the library is kept
here (that is the whole point of the store) and has nothing left to distil
from, so a reader fix cannot reach it; loading that case's
`pseudonym_key.xlsx` once brings it up to date. No warning is shown for it.

**A possessive is the
same party** (PDF-Linker's own rule): a bare row covers the possessive —
`Zachary → John` turns `Zachary's` into `John's`, the `'s` riding across as
typed, straight or typographic apostrophe alike — and a possessive row
derives its bare form, so `Zachary's → John's` also maps `Zachary` to
`John`. This holds in every direction: display, the composer warning, the
typeahead swap (which offers `John's` when you typed `Zachary's`), and the
cleaner.

**Quote marks are one character in every spelling.** A straight apostrophe and
either curly single quote are interchangeable, and so are a straight double
quote and either curly one. The key holds what the spreadsheet typed, usually
straight; Word and claude.ai curl them. So a key row for `O'Brien` finds
`O’Brien` in a message, a draft or a title, and the other way round. The
swapped-in value takes the marks of the text it replaces. `D’Arcy` comes back
as `O’Brien` even when the key spells it straight, and a match with no quote
mark in it leaves the value as the key spells it. Two key rows that differ only
in their apostrophe are one name, not an ambiguous fake to retire. The macro
(`DeAnonymize.bas`) and PDF-Linker follow the same rule.

**A picker offers the three most recent**, newest first — plus whatever is
already attached to this chat (or carried by this run), however old, since a
select that can't represent its own current value silently reports a different
one the moment anything reads it back. The rest aren't gone: the library never
evicts, the count is said out loud (`… 9 older keys not shown`), and any of them
is one folder-pick away from being recent again. Reading an old case back needs
none of this — that's what the [master key](#the-master-key-every-case-distilled)
is for.

**Keys are case-specific, and several live side by side.** Every attachment
is per-conversation, and every tab resolves its own chat's key — so two chats
(or two tabs) can run two different cases' keys at once, each translating,
warning, and cleaning with its own map. Because every case's key file is
named `pseudonym_key.xlsx`, the library's identity comes from **content, not
filename**: loading a second case's key creates its own entry beside the
first, while re-loading the *same* case's key after a re-run (a key only ever
grows) lands on its existing entry, so every chat and run attached to it
follows onto the new rows.

**What a key is called** is the same answer everywhere it appears — the popup,
the run editor's picker, the key button in the chat, the tab group, the runs list:

1. **The case folder it came out of** — `23STCV12345 Smith v. Jones` — when it
   was picked as part of one ([A case folder is taken apart, not
   uploaded](#a-case-folder-is-taken-apart-not-uploaded)). That is the matter's
   own name in your own filing, and it is what the **run** is named after too,
   so the key in the picker reads as the same thing as the run in the list.
2. **The case hint** — the real value its exports used most — where no folder
   named it, which is what told two `pseudonym_key.xlsx` files apart before.

A key **keeps** the folder that named it: re-loading the same case's key from
the popup a week later refreshes the rows and leaves the name alone, because
the file itself has no way of knowing which folder it came out of. Picking it
out of a different case folder renames it to that one. All of it is local UI —
none of these labels is ever sent.

**A key attaches to a CONVERSATION, and only to one.** `/chat/<uuid>` and
`/cowork/cse_<id>` — never `/new`, `/cowork`, `/recents`, `/projects`, or a
project's own page (whose address carries a uuid that makes it look exactly like
a chat's; the path is what tells them apart). The identity the rest of the
extension uses falls back to a page's *path*, which is right for saying which
page you are on and wrong for attaching to: a key filed under `/new` is a key
every new page comes up wearing, so the next matter's blank composer arrives
carrying the last one's names. Both attach controls now decide it the same way,
and any attachment already stored against a page rather than a conversation is
swept on the next extension start.

**Attaching it.** Three ways, matching where work happens:

- **A chat** — open the conversation, open the popup, **Attach to this chat**.
- **Out of the case folder itself** — [Upload folder](#uploading-a-case-folder-into-a-chat)
  loads the key sitting beside the papers and attaches it: to the conversation
  the send creates on a new chat, or to the open one you pressed it in, so the
  matter arrives with its own key already on it. A conversation already reading
  in another case keeps that one.
- **A run** — the run editor (where the documents field is) has a
  **Pseudonym key** picker. The key is the matter's, like the papers, so it
  lives on the run: every conversation the run opens or returns to gets the
  translation, a re-run keeps it, and starting the template for the next
  matter clears it. It is *attached*, never uploaded — deliberately not a
  documents-field entry. Dropping the key file into the documents field
  **diverts** it here instead of refusing it (see
  [Related runs, run dates, and the list's order](#related-runs-run-dates-and-the-lists-order)
  — a spreadsheet can't be a run document at all). And a run in a
  **related-runs group** with no key of its own inherits a group-mate's. While
  that run is actually moving, its chats' **messages** show the fakes rather
  than the real names — see [While a run is working, the messages show the
  fakes](#while-a-run-is-working-the-messages-show-the-fakes); their **titles**
  keep reading in the real names throughout, while the title the run *sends*
  goes over in the fake name ([The title goes over
  pseudonymized](#the-title-goes-over-pseudonymized)). A run whose name carries
  a **case number** the key doesn't replace does not go out at all ([A case
  number stops the run](#a-case-number-stops-the-run)).

**What an attached key does.**

1. **Shows you the real names.** Every fake in the rendered messages is
   swapped for its real value — longest first, whole words only,
   case-insensitively, **and in the case the fake was written in** rather than
   the case the key happens to store: `John Doe` → `Zachary Coderre`,
   `JOHN DOE` → `ZACHARY CODERRE`, `john doe` → `zachary coderre`. See [Case
   comes across with the name](#case-comes-across-with-the-name). A case name
   in a **citation** reads back like everything else — see [Case names in
   citations read back like everything
   else](#case-names-in-citations-read-back-like-everything-else). The **key button** beside Save names
   the key and counts the swaps, so what you see is never silently different
   from what Claude sees — see [The key button](#the-key-button).
   **Display-only, and the boundary is structural**: the swap edits what this
   tab *renders*; everything that leaves the page — sends, workflow hand-offs,
   Save chat — reads claude.ai's own state or API, which still holds the fakes.
   **The clipboard is the exception**, and it is a wider one than it used to
   be: text you select and copy by hand carries what you are looking at, and so
   does [Copy ruling](#copying-just-the-ruling), which copies the *rendered* message rather
   than the markdown. That is usually exactly right — a tentative ruling is
   pasted into a minute order, and a minute order says the parties' real names
   — and it is catastrophic in one direction only, back into a chat. So a copy
   that carried real values **says so**: see [A copy that carries the real
   names](#a-copy-that-carries-the-real-names). The chat's **title** is translated the same
   way, in the header, the sidebar and the tab — see [The titles read back in
   the real name](#the-titles-read-back-in-the-real-name).
2. **Catches a real name as you type it — space autocorrects it, → swaps it
   too.** The moment the caret finishes typing one of the key's real values,
   a small prompt appears at the caret (`Rasho → Strangeways — space or →
   swaps · Esc to keep`). The **space bar** then swaps the just-typed name
   for its pseudonym and lands the space after it, as an autocorrect would;
   **ArrowRight** does the same swap without the space. Either way it is in
   place — longest match first, so a full name swaps whole; casing mirrored,
   so `HELEN RASHO` becomes `INGRID STRANGEWAYS`; and it goes through the
   composer's own typing path, so **Ctrl+Z brings the real name back**.
   Escape keeps the real name and stops asking at that spot.

   **With the draft showing real names (the default), nothing is typed
   over as you write.** The real name you type stays in the composer as you
   typed it, **highlighted** in the messages' mark colour to say it will be
   faked, and the prompt reads `Helen Rasho — sent as Ingrid Strangeways ·
   Esc to keep it as typed`. Space and → just type. The fakes go in **when
   you send**: Enter or the send button is held for the moment it takes to
   type the fake over every highlighted name (the same door as Accept), the
   draft is read back, and the send is pressed again for you. What leaves is
   still exactly what stands in the box, so the boundary stays structural;
   if a fake did not go in, **nothing is sent** and a notice says which
   names are still real. A name you pressed Escape on stays as typed and
   unhighlighted, and the banner and the send gate go on asking about it. So
   does a name inside a citation (a published party), and nothing in a Lexis
   or Westlaw report is faked. It is a switch of its own in the [key
   button](#the-key-button)'s panel, **Show real names in my draft; send
   their pseudonyms**, on by the owner's request (October 2026), since it
   types into the composer for you at the send (`P.sendSwaps` in
   `src/pseudo.js`). Switched off, the composer works as described next: the
   space bar and → type the fake in as you go, and Accept on the banner.

   The space bar holds back on one kind of name: a real that **opens a longer
   real in the same key** — `Helen` where the key also binds `Helen Rasho`,
   `Cross River Bank` beside `Cross River Bank, LLC`. A space there may be
   the middle of the longer name, so the prompt reads `press → to swap ·
   space types on`: the arrow still swaps the short form, and the space just
   keeps typing. Finish the phrase and it is offered whole — and the space
   swaps it. A word that *ends* a phrase (`Rasho`) opens nothing, so its
   space swaps it alone. The space swap does not wait for the prompt to draw:
   it reads the caret when the key goes down, so a fast typist's space still
   catches the name.

   The red **banner stays as the net** for everything the caret is *not* on
   — pasted text, a dismissed prompt — without ever doubling the value
   currently being offered. Each line carries an **Accept** button, and a
   banner with more than one name an **Accept all**: the fake is typed over
   every occurrence of that real name in the draft, in the case shape it was
   typed in and with a possessive kept, through the same door as the
   typeahead swap — so Ctrl+Z brings the real name back. The **✕** closes the
   banner for exactly the names it was showing; it stays closed while the
   draft carries those and no others, and comes back the moment a different
   real name appears, and it is never remembered past the tab. And while a real
   value stands in the draft the **send does not go** — Enter and the send
   button both stop, and the banner says so: see [A real name in the draft stops
   the send](#a-real-name-in-the-draft-stops-the-send). With the draft
   showing real names, the banner and the gate are about the names that would
   still go as written (one kept with Escape, a party in a citation); the
   highlighted ones go as their fakes, and the banner's Accept on a kept name
   highlights it again. Nothing else is
   rewritten without a keypress the composer would have taken anyway, apart
   from the fakes typed in at the send (above), which has its own
   switch: the composer is yours. A **right-click** on a name in the draft
   sends just that occurrence as typed, or removes the name from the key
   altogether. See [Right-click a name in the draft to unfake
   it](#right-click-a-name-in-the-draft-to-unfake-it). One declared exception: a draft that **begins** with a
   report the Workup Citation Cross-Opener extension copied out of Lexis+ or
   Westlaw is published law — always safe — and the warning stands down for
   that draft. Those are the four reports whose first line is `PINCITE CHECK —
   OFFICIAL REPORTER PAGE BREAKS`, `OPINION — FULL TEXT` (or `OPINIONS — FULL
   TEXT` for a collection), `CODE SECTION — FULL TEXT` or `CITE CHECK —
   SHEPARD'S REPORT`, and the header counts only when it is the whole first
   line and the report also carries its service's own `Source: Lexis+ — <url>`
   or `Source: Westlaw — <url>` line, so a heading typed over a draft of your
   own waves nothing through (`P.lawReportKind` in `src/pseudo.js`). And **ordinary English is never
   flagged**: a key row binding a bare "as"/"and"/"was" (a stray token, a
   one-word short form) is left out of the warning — and out of the cleaner
   below — because those words are what normal writing is made of. Multi-word
   values keep warning even when their words are ordinary ("Cross River
   Bank"). **A one-word real that PDF-Linker would not fake on its own is
   matched only where it is capitalised** — the warning, the typeahead, the
   cleaner, the paste and the title cleaner all leave `provision` alone when
   the key binds `Provision`, and still catch `Provision`. That holds for a
   bare-token row (Category `person-token`, `entity-token` or `short-name`,
   which PDF-Linker itself matches only in capitals) and for any one-word real
   on PDF-Linker's never-fake list: its dictionary (English, less surnames) and
   the hand lists its bare-token screen reads, copied here as `Never Fake
   Words.txt` and built into `src/neverfake.js` by
   `node scripts/never-fake-words.js` (`P.isCapOnlyReal`). Copy the list in
   again whenever PDF-Linker regenerates it; My-Macros and the pdf-viewer
   reader carry the same copy. **A word PDF-Linker never fakes alone is
   swapped and warned about only where capitalised**: a key row whose Status
   reads `full name only` (a word of a party's name PDF-Linker pruned as the
   papers' own prose, or refused as a bare name, like a surname that is
   also an English word) reverses word by word, turning a bare `Dawnfield`
   back into `Provision`. Because Claude writes a party by the bare fake
   surname whatever the exports did, the real word then shows on screen, so
   the warning, the typeahead, the cleaner, the send swap and the master
   key's warning all fake it back where it is capitalised (`Provision`,
   never `the provision`), whatever its Category. A key stored before this
   gets the same treatment from its `pairs` without being reloaded.
3. **Cleans text for pasting.** Open the [key button](#the-key-button) and
   type or paste text with real names into the top box; the bottom box
   shows it pseudonymized live — the same map run forward (real → fake),
   longest name first, alt spellings covered, keeps left verbatim — with a
   **Copy cleaned** button, so what lands in the chat is the cleaned version.
   It only swaps values the key knows, and says so; it never writes into the
   composer itself — pasting is your move, and the composer warning is still
   watching either way. The same panel holds the **peek toggle** —
   **Show the fakes in the messages / Show the real names again** — which pauses
   the *message* translation so you can see the body exactly as claude.ai
   renders it, then puts the real names back. The **titles** are outside the
   switch and keep their real names throughout. This tab only, never remembered (a peek that silently
   outlived the visit would be translation quietly off), and the button says
   plainly when it's paused. The composer warning, the
   typeahead and the upload guard stay on while paused — they're safety,
   not display. The same switch is also a **one-click button in the composer
   row**, with no panel to open — see [The fakes
   toggle](#the-fakes-toggle-beside-upload-folder).

**The key never rides an upload.** Independent of any attachment, on every
claude.ai page: a file picked, dropped, or pasted into a chat is checked, and
one that is `pseudonym_key*.xlsx` by name — or **any** `.xlsx` whose sheets
carry the key's Real Value / Replacement fingerprint, so a renamed copy is
still caught — is held back behind a dialog that defaults to **Keep it out**.
Uploading it takes the affirmative **Upload anyway**; other files in the same
batch pass through untouched. The check reads the file locally and decides
before claude.ai's own handlers ever see the event. The extension's **own**
pickers are not uploads and are not asked about — [Upload
folder](#uploading-a-case-folder-into-a-chat) reads a case folder locally
and parses the key into the library — but what that button then hands to
claude.ai goes through this guard like anything else. The same guard asks
about a **PDF**, by its own narrower rule — see [A PDF asks before it
uploads](#a-pdf-asks-before-it-uploads).

What you let through is **handed back and confirmed**, not merely re-fired.
The release goes through the same attach ladder the scheduled sends and the
Folder button use: claude.ai's file input first, watched briefly, then a drop
on the composer if the input took nothing at all, each step confirmed by the
upload responses and the chips (on Cowork, by its own driver's evidence). It
used to be one synthetic change event on the input, unconfirmed — and
claude.ai has been seen ignoring exactly that, so **Upload anyway** could
upload nothing and say nothing. Now a release the composer never confirmed is
said out loud in a dialog naming the file, what was tried, and what was seen;
a release that half-landed stops rather than dropping the files in a second
door on top (that would attach the taken ones twice) and says to look at the
composer before sending. A confirmed release says nothing — the chips are the
word. A file picked on a file input that is **not** the composer's — a
project's own upload, say — goes back to that same input instead, and only
there: the composer's ladder would have attached a project's file to a chat.

### A real name in the draft stops the send

The banner used to be a sign. It named the real value, offered the fake, and
left the send alone — and one Enter, the keystroke already in your fingers, was
all that stood between a draft with a party's real name in it and Claude having
that name. So the last inch is a **gate**:

**While a real value from the key stands in the draft, the send does not go.**
**Enter** does nothing, the **send button** does nothing (Cowork's **Start
Task** included), and the banner comes back as the reason — headed *Not sent — a
real name is still in your draft*, with the names, their fakes, and a line
saying what each way out does. A second Enter against the same hold flashes the
banner, so a keystroke is never answered by nothing at all.

Two things open it, both of them already on the banner and both your own move:

- **Accept** (or **Accept all**, or the caret prompt's **space** / **→**) types
  the fake over the real name. The name is gone, so there is nothing left to
  hold, and the next Enter sends.
- **✕** closes the banner for exactly the names it was showing — and closing it
  **releases the hold** for those names: the next send goes as written, real
  name and all. The ✕ never sends by itself. Releasing a hold and pressing send
  are two decisions, and the second one stays yours.

What it deliberately does not do:

- **It never times out.** Every other gate in the extension has a ceiling,
  because the thing it holds is work that has to happen eventually; the thing
  this holds is a real name reaching Claude, which must never happen by
  default. The ✕ is the ceiling, and it is one click from the held send.
- **It never rewrites the draft to let a send through.** The composer is yours,
  which is why Accept is a button and not an autocorrect. The fakes typed in at
  the send, with the draft showing real names, are a different thing: they are
  the names the composer has been highlighting as going over faked, and their
  own switch. The gate judges only what would still go as written once they
  are in.
- **It never holds a send the extension itself made** — a scheduled send, a
  workflow step, the Folder button's own first message. Those prompts are
  machine-composed and travel their own path, and a gate that silently wedged a
  run would be the failure this repo forbids outright: an automation that does
  not act and does not say so. Only a real keystroke or a real click is held.
- **It never holds a Lexis or Westlaw report** (a draft beginning with one of
  the Cross-Opener's pincite, opinion, code-section or Shepard's reports), for
  the same reason the banner stands down for one: published law is declared
  safe.
- **It holds the composer only.** An Enter in a search field, a rename, a
  dialog is not a send and is not touched.

It fails **open** by construction: every input comes from the key's own
matcher, so a page with no key attached — or a key that would not parse, or a
module that never loaded — finds no real names and holds nothing. A composer
wedged shut by the extension's own failure would be worse than the warning this
replaced. The decision is `P.sendHold` in `src/pseudo.js` (tested); the wiring
in `src/pseudo-view.js` catches the two ways a person sends, in the capture
phase, before claude.ai's own handlers see them.

### Right-click a name in the draft to unfake it

A key sometimes fakes something that is nobody's name: PDF-Linker bound
`Case Management Conference` to a pseudonym, and from then on every draft
that says it goes out faked. The text reader answers that with a keep. The
composer answers it with a **right-click**. Right-click any real name the key
knows, in the composer, marked or not, and a small menu of the extension's
own opens in place of the browser's:

- **Send this one as typed**: that occurrence, and only that one, goes to
  Claude as you wrote it. It is not faked at the send, not warned about by
  the banner and not held by the send gate. Every other occurrence of the same
  name is treated as before. The kept one keeps a **dotted orange underline**
  in place of the mark, so the keep stays visible, and hovering it says
  `Sent as typed`. The keep follows the text as you type around it. An edit
  *inside* the name, or deleting it, ends the keep, and the name is marked
  again. It belongs to this draft only. Right-clicking a kept one offers
  **Fake this one again**.
- **Remove "…" from the key**: every row binding that real value comes out
  of the attached key in the library, along with its possessive (`Case
  Management Conference's`). Longer names that merely contain it are left
  alone. From then on it is not faked at the send, not marked, not warned
  about, not offered by the typeahead, not swapped by the cleaner, and its
  fake is no longer read back in the messages. That holds in every tab and in
  every chat on that key. A notice says what happened and has **Undo**, and
  the [key button](#the-key-button)'s panel lists every name removed this way
  under *This conversation*, each with **Restore**. The spreadsheet is not
  touched: **Download key file** hands back the workbook as loaded, row and
  all. Loading the same case's key again (a refresh, a re-read under a newer
  reader, or the Folder button) **keeps the removal**, because every loader goes
  through `P.keepKeyFacts`, which takes the removed rows out of the fresh
  parse. The master key is re-distilled from the edited rows. A name cannot be
  removed from the master key itself, since that key is distilled from many
  cases, so the item is disabled there.

The same right-click works on a **translated name in the chat's messages**.
There the menu offers only **Remove from the key**, since a message has no send
to keep one occurrence out of. The real value it removes is the key's own
spelling behind the fake Claude wrote (`P.realForFake`), possessive left off,
so it takes the same rows as removing it from the draft. Once it is out, the
messages show what Claude wrote (the fake) again, and you can type the real
value and send it as itself.

**Shift + right-click** is the browser's own menu, and so is a right-click
anywhere that is not on a real name (or, in a message, on a [selected
pseudonym](#select-a-word-in-a-message-to-mark-it-as-a-pseudonym)). A Lexis or Westlaw report in the draft
gets no menu, because nothing in it is faked. The decisions live in
`src/pseudo.js`: `P.unfakeKey`, `P.refakeKey` and `P.keepKeyFacts` for the key, and
`P.shiftSpots`, `P.maskSpots` and `P.spanAtOffset` for the occurrence
(`test/unfake.test.js`). The menu is in `src/pseudo-view.js`.

### Select a word in a message to mark it as a pseudonym

Claude often shortens a party's fake the way a brief shortens the real name:
the key binds `Burger King, Inc.` to `Whopper Corp`, and the reply says
`Whopper argues…`. `Whopper` alone is in no row, so the chat shows it as
written and nothing tells you it is Burger King. **Select the word in the
message and right-click it.** The menu reads what you selected against the
attached key's fakes, and when it is a piece of one, it offers the matching
piece of the real name:

- **Mark "Whopper" as the pseudonym of "Burger"**, with *Part of "Whopper
  Corp", the pseudonym of "Burger King, Inc."* beneath it. One click adds the
  pair to the key. The piece is taken by position: a fake with as many words
  as its real name gives the same words (`Whopper` → `Burger`, `Delta
  Freight` → `Acme Shipping`); otherwise the first word gives the first word
  and the last gives the last. A trailing comma and a possessive are left
  off. Several fakes can contain the same word, so up to three guesses
  are listed.
- **…of another name** (or **Mark "…" as a pseudonym…** when no fake
  contains it) opens a box to type the real name yourself.
- **Copy**, since the menu replaced the browser's.

From then on the messages show `Burger` where Claude wrote `Whopper`, `Burger`
typed in a draft is faked as `Whopper` at the send, and the send gate warns of
it like any other real name. A one-word real name is faked only when it is
capitalised, as the key's own one-word names are, so `burger` in a sentence
is left alone. The notice that confirms the mark has **Undo**. The selection
must sit on one line of one message and be at most six words, and nothing is
offered for a word the key already knows, a word that is itself a real name,
or the master key (distilled from many cases, it takes no hand edits).

The pair lives on the library entry (`added`), not in
`pseudonym_key.xlsx`: loading the same case's key again keeps it, because
`P.keepKeyFacts` lays the hand-added pairs back over the fresh parse before
it takes the hand-removed names out. The [key button](#the-key-button)'s
panel lists them under *Pseudonyms added here by hand*, each with
**Remove**. The decisions are `P.fakePartGuess`, `P.markablePseudonym`,
`P.addPseudonym` and `P.unaddPseudonym` in `src/pseudo.js`
(`test/pseudo.test.js`); the menu is in `src/pseudo-view.js`.

### A long paste is read before it lands

claude.ai turns a long paste into an **attachment** — a card above the draft
rather than text in it. The banner and the send gate above read the *draft*,
so a paste that became an attachment used to carry a party's real name to
Claude without either of them ever seeing it, and with no text in the draft to
type a fake over.

So **the paste itself is read**, in the paste event, before claude.ai decides
what shape it takes. A paste into the composer carrying a real value from this
chat's key is held.

**With the draft showing real names (the default), nothing is asked.** The
held paste goes into the draft as **typed text**, through the same door the
typeahead and Accept use, so claude.ai takes it as typing and never turns it
into an attachment. Its real names stand in the draft highlighted, like names
you type, and the send types their fakes over them. That is what the old
question's two answers came to anyway: **Paste as is** put the real names in
the draft to be faked at the send, and **Paste with the fakes** put the fakes
in, which showed the fakes in the composer. The composer must never do that
for a name you wrote. The paste goes in as plain text, so its formatting is
dropped, and a long paste stays in the draft rather than becoming an
attachment. If the editor will not take the text, the question below is put
after all, so a paste is never silently lost.

**With that switch off**, a dialog names each real value with the fake the
chat should say instead. Three ways out:

- **Paste with the fakes** — every real value swapped for its fake, the same
  translation the key button's cleaner makes, and handed to claude.ai as the
  paste, in plain text, since the formatted copy still holds the real names. claude.ai still decides whether it becomes an attachment. Focus starts
  here. It is offered only when the cleaned text has no real value left in it;
  a half-cleaned paste is not "with the fakes". It is never offered under the
  master key, which knows the parties but not the whole case.
- **Paste as is** — the paste exactly as it was, formatting included. That is
  the same decision as the banner's ✕, so a short paste that lands in the draft
  is not warned about and held all over again for the same names.
- **Don't paste** — nothing goes in. Escape and a click outside mean this too.

**Every** paste carrying a real value is asked about, not only long ones. Which
pastes become attachments is claude.ai's call and its threshold isn't
published; a guessed one that turned out lower than claude.ai's would be a
paste going into an attachment unread, which is the gap this closes.

The hand-back is confirmed: it counts as landed when claude.ai's editor took
the paste, or when the draft or the attachment row changed. If it did not land,
a notice says so. For the cleaned text, the notice has **Copy the cleaned
text**, which pastes straight through because nothing real is left in it. For
Paste as is, pasting again sends the same text through without the question,
once and for two minutes.

Same boundaries as the gate: the composer only, in a chat with a key attached;
never a paste the extension made itself; never a Lexis or Westlaw report;
never a file
paste, which [the upload guard](#a-pdf-asks-before-it-uploads) judges. With no
key attached nothing is held. The decision is `P.pasteHold` in `src/pseudo.js`
(tested); the wiring is in `src/pseudo-view.js`. On Cowork, the capture is the same
generic mechanics as on Chat but unconfirmed there.

### The titles read back in the real name

The title that went out is the fake, and it stays the fake — that is the whole
point of [The title goes over pseudonymized](#the-title-goes-over-pseudonymized):
claude.ai stores a title, syncs it to every signed-in device and searches it. But
a sidebar of `8.11.26 Strangeways MSJ` is a list you cannot navigate, so the
title is translated back **for you**, the same way the messages are and with the
same map:

- **The chat's own title** in the header of the conversation you're in.
- **Every chat in the sidebar**, in recents, and in search results.
- **The Recents page, a project's own page, and the Chats and Tasks margin** —
  the lists a case actually gets *found* in. Those rows are not always links to
  a conversation (a row can be a button, or a div with a click handler), so
  they are reached by a different route: see [Lists reached the other
  way](#lists-reached-the-other-way).
- **The browser tab**, with claude.ai's own ` - Claude` tail left as written.

Nothing is written back to claude.ai. The swap is this tab's rendering, exactly
like the message translation — and the two places the extension *reads* a title
to **name** something (**Save chat**'s filename, the scheduler's "This chat")
read what claude.ai wrote rather than what you are looking at, so a display swap
never becomes a name that leaves the browser. The one thing it does reach that
the message swap doesn't is the **browser's own tab title**, which means your
local history and a bookmark of that page pick up the real name — the same
trade the translation already makes with the screen itself.

**Each title is translated by its own chat's key**, not by whichever key this
tab happens to be showing. The sidebar is a list of *different matters*:

1. **A key attached to that chat** — through the popup, or riding a run — wins
   outright. It's you saying which case that conversation is.
2. **Otherwise, the one key in the library that claims the title.** A key
   claims it by having a *distinctive* fake standing in it: a full name, a case
   number, or an invented surname long enough not to read as an ordinary word —
   or two of its shorter fakes at once, which is a caption rather than a
   coincidence. A bare `Park` is a pseudonym in someone's key and also a word a
   chat can be called, so on its own it claims nothing.
3. **Two keys claiming it differently gets neither**, and the title keeps the
   fake. A *wrong* case name over a chat is worse than the pseudonym it
   replaced.
4. **Failing all of those, the [master key](#the-master-key-every-case-distilled)** —
   every case, distilled automatically out of every key you have ever
   loaded, so a case whose spreadsheet is no longer in the library still reads
   back by name.

**A key that is attached and matching nothing says so.** The button lights for
the attachment as well as for a swap — the key is a fact about the chat, not
about what happens to be rendered in it — which means a chat where the key is
working and a chat where it matches *nothing* look identical from the outside,
and the second is a translation silently not happening. So when a key is
attached and the page's count is zero, the panel says which of the three it is:
nothing carrying a name yet (ordinary), a key with **no reversible rows** at all
(its warning side and cleaner still work, but nothing it mints can be put back),
or the **wrong case attached**. It names **which tab** the bindings were read
off, since every key file is called `pseudonym_key.xlsx` and every one of them
has more than one tab in it; for the wrong-case reading it prints three of that key's own
pseudonyms, since a fake is what claude.ai already holds and seeing another
matter's names there settles it in one glance.

The key button counts titles beside names, and **lights up for titles alone**
on a page where no chat has a key attached — a sidebar reading in real names is
still translation, and it never happens without something on screen saying so.

**The titles never stand down.** Not for a run's hold, and not for the peek
either: the peek puts the fakes back in the **messages**, and a title reads in
the real names in every state there is. Both halves come from the same fact —
what a stand-down protects against is a real name being *carried* somewhere,
and a title is never carried. No hand-off has ever read one off the screen: the
Chat rename asks the conversation API what the conversation is called, the
Cowork one reads an aria-label that is never translated, Save chat and the
scheduler read what claude.ai wrote rather than what you are looking at, and
the title a run *writes* is its own name run through the key first. So holding
the titles buys nothing, and it costs the one line telling you which case you
are looking at — in the very minutes a run is working it, and again the moment
you glance at what claude.ai actually holds in the body. A sidebar in fakes is
a sidebar you cannot find your way back out of.

### The fakes toggle, beside Upload folder

The peek is a switch used **mid-read** — *am I looking at the real names in
this message, or at what claude.ai actually holds?* — and reaching it in the
panel is a click to
open, a click to throw and a click to close. So it has a second home: a
one-click button in claude.ai's own composer row, immediately **to the right of
[Upload folder](#uploading-a-case-folder-into-a-chat)**, with no panel of its
own.

It is the *same switch*, not a second one — one `paused` flag — so pressing
either moves both and the two can never disagree about which way the page is
being read.

It says which way that is, in a word, and keeps the key button's rules because
they are claims about the same page:

| The button | What is on screen |
| --- | --- |
| **Real names**, lit | The key's real values in the messages, in place of the fakes |
| **Fakes**, italic | The messages exactly as claude.ai renders them |
| **Held**, italic, unpressable | The messages in the fakes, because [a run is working](#while-a-run-is-working-the-messages-show-the-fakes) — pause the run, not this |

In all three, the **titles read in the real names** — they are outside this
switch entirely, and every one of the button's tooltips says so, because a
control saying "showing the fakes" beside a sidebar full of real names would
have lied about the half it doesn't govern.

**Lit if and only if real names are in the messages**, in the key button's own
colour: a peek and a run's hold are monochrome, because in both of them the
body *is* showing the fakes, and they are told apart by the word rather than by
a second colour that would dilute the first.

It appears only where there is a switch to throw — a key translating this page,
or a peek to come back from — and it **follows the Folder button** rather than
claude.ai's furniture, so "to the right of Folder" holds in all three of that
button's homes and stays one edit in one file.

**A row that shows nothing gets a second ask, and then a corner.** Inserted and
visible are different things, so the button is measured once it is docked — and
a composer row with nothing left to give measures exactly like one that has not
laid itself out yet. Those are not the same fact, and the difference was costing
this button the conversations it is most for: **Upload folder's own send creates
a conversation and the tab that sent it watches claude.ai build the new row**, so
the first measurement lands mid-render and read as "no room" for the rest of the
visit. A chat you merely *open* — a run's, one clicked in the sidebar — is
settled before anything measures it, which is why the toggle was there in a
run's chats and never in the ones the Folder button started. So the row now gets
a **twelve-second window** to lay itself out in, asked again on the tick rather
than concluded on one frame; while it is being asked the peek is in the panel,
where it has always been. A row still refusing at the end of that window is a
row with no room, and the button then stands **on its own at the bottom left**,
above where the Folder button's own corner would be — a switch that vanishes is
a translation with nothing on screen offering to turn it off. A window resize
asks the row again, and a row that has already refused answers on the spot
rather than taking the button off the screen for another twelve seconds a drag.

And what it does **not** switch is in its tooltip, because a control that looks
like it turns the feature off has to say so: the composer warning, the typeahead
swap and the upload guard stay on either way. Faking is display.

The decision — the word, the colour, whether it may be pressed — is
`src/faking.js`, pure and tested; `src/fake-toggle.js` is the button and the
docking.

### The master key: every case, distilled

Rule 2 above needs the case's `pseudonym_key.xlsx` to be **in the library right
now**, and rule 3 gets stricter the more keys are in it. Neither holds for long:
keys get replaced, cleared out, and left behind on the machine you loaded them
on. So underneath both sits a standing digest.

Every pseudonym key that passes through the extension — loaded from the popup,
picked in the run editor, or found beside the papers by [Upload
folder](#uploading-a-case-folder-into-a-chat) — is **automatically distilled
down to what a title needs**: the case's real **case number** and its
**parties**, and nothing else. **Every case is kept**, newest first, filed by
real case number; none ever falls off, and a case leaves only when you forget
it or empty the store. (It used to keep just the last twenty, because
generated fakes could collide across cases and every extra case made the
matcher likelier to retire a name two matters disagreed about. Fakes are now
minted **unique across cases**, so the collision the cap guarded against
cannot happen on new keys and the cap only ever threw real case names away.)
There is nothing to upload and nothing to download: load a case's key **once,
for anything**, and its chats read back by name in Recents from then on.

Filed by the **case number** because that is what makes two cases two cases —
the folder gets renamed and the parties get spelled three ways, but the number
does not. A key with no case number anywhere in it is not filed at all; it has
nothing to be unique by.

Three deliberate limits, and each one is why this can be switched on without
taking anything away:

- **Titles only, never messages** — but *every* title, including the list rows
  that aren't links at all ([Lists reached the other
  way](#lists-reached-the-other-way)). A distilled key knows four names out of a
  key that had hundreds. Run over a brief it would swap the caption and leave
  every declarant, witness and address in the fakes — a document half in one
  language and half in the other, with nothing on screen saying which half you
  are reading. A caption is short enough to come out all-or-nothing, and that
  is the only place this is allowed to speak.
- **Last, never instead.** Where a real key claims a title it wins outright, so
  adding this can only ever *supply* a translation, never change one. And the
  same one-claimant rule applies here: a fake that isn't distinctive still
  claims nothing.
- **No cleaner behind it.** The cleaner is a write-side tool — you type a
  paragraph and paste back what it hands you — so it only ever runs on a key
  that knows the whole case. A distilled key would swap the parties, return
  everything else verbatim, and *look* cleaned. The key button says so and
  offers no cleaner at all.

**It outlives the keys it came from**, which is the point — and which means real
case names sit in this browser's storage after the spreadsheet is gone. So the
popup shows what it holds and has one control, **Empty the master key**. That
emptying **sticks**: the library those cases came from is still sitting there,
and a store that quietly refilled itself on the next restart would be a button
that appeared to work. Loading a case's key again after emptying is you asking
for that case back, and brings it back.

### The key button

Everything the pseudonym feature does on the page is behind one control: a
**key**, first in the button row beside claude.ai's own sidebar toggle, to the
**left of Save**. It is an alternative to reaching for the extension popup, not
a replacement — the popup keeps all of it, and is where you go when the page
itself won't load.

It replaced the floating badge outright. That badge said the right things and
said them from a draggable lozenge sitting over claude.ai's page: one more
thing to move out of the way of the thing you were reading.

**The button carries the count**, and that is not decoration. The badge existed
for one invariant — *a real name on screen always has something on screen
saying why* — and a panel that has to be opened would have quietly ended it. So
the button shows how many values are restored right now, goes quiet when
nothing on the page is translated, and says `held` or `fakes` when a run or a
peek has the messages standing down. Its tooltip is the whole sentence — and in
those two states it names the titles, which are still on.

**And it is lit if and only if real names are in the messages** — black and
white the rest of the time. That is the same invariant turned into something
you don't have to read: colour means the body is *not* saying what claude.ai
says. A [peek](#pseudonym-translation) and a [run's
hold](#while-a-run-is-working-the-messages-show-the-fakes) are monochrome like
the off state, because in both of them the messages are showing the fakes; they
are told apart by the word on the button, not by a second colour that would
dilute the first. The titles never go down, so they are never what the colour
is about — the button being *there*, with its count and its sentence, is what
says they are on.

**A key that is merely *available* lights nothing.** Two things light the
button — this conversation having a key **attached**, or real names being on
screen **now** — and the [master key](#the-master-key-every-case-distilled)
standing by is neither. It stands by on every page in the browser, so a blank
composer, which has no conversation to attach a key to at all, was lighting
both this button and the [fakes toggle](#the-fakes-toggle-beside-upload-folder)
and naming a case, while the panel one click away said *this page is not a
conversation*. Both statements were true and together they were a
contradiction; the button is the half people read.

So: nothing translated and nothing attached is **quiet**, whatever keys the
library holds. And where the master key *is* reading the chat names in the
lists back — which is real names on screen, and lights the button properly —
the button says `(not attached here)` and the tooltips say **no key is attached
to this page**, because a key on this conversation and a key on the names in a
list are different facts and only one of them can be true on a page that is not
a conversation.

The panel under it holds, in order:

- **What is translating, and what it is doing** — the case this page is being
  read in, how many names and titles are restored, and the **peek toggle**.
  Where a run is holding the messages the toggle is disabled and says which run
  and what ends it ([While a run is working](#while-a-run-is-working-the-messages-show-the-fakes)).
- **This conversation** — attach a key to it, or detach. Attaching in a chat
  that belongs to a **run** re-keys the whole case, exactly as the popup does:
  the run, its group, and their chats all follow. The names [removed from the
  key](#right-click-a-name-in-the-draft-to-unfake-it) with the composer's
  right-click are listed here, each with **Restore**.
- **The key library** — load a key by picking the **case folder** it lives in
  (only the `pseudonym_key.xlsx` is read; parsed here, never uploaded — and the
  [upload guard](#pseudonym-translation) leaves this one picker alone, since it
  is the door keys come in by), **download the key file** again, or forget one,
  which detaches it everywhere it was attached and drops the stored file with
  it. The picker offers the **three most recent** keys and says how many older
  ones it isn't showing; the download and the two buttons beside it all act on
  whichever key that picker is showing.

  **Download key file** hands back the workbook that was loaded — the same
  bytes, under the same name, so it still round-trips through `DeAnonymize.bas`
  — and it is the *bytes*, deliberately. What the library stores is the rows
  the parser could read, which is less than the file was: keep rows and
  ambiguous fakes are dropped on the way in ([Loading a
  key](#pseudonym-translation)). A workbook rebuilt from those rows would look
  like the original while quietly holding less than it, so this hands back what
  was loaded or it says it cannot. A key loaded before this started keeping the
  file has nothing to hand back: the button is disabled and the line above it
  says so, and loading that key once more is what fixes it. The file is kept
  beside the library rather than inside it (`cum_pseudo_keyfiles`, read only
  when the panel is open), the twenty most recent, nothing over 8 MB. Every
  door a key comes in by keeps it — this panel, the popup's loose-file load,
  the [Folder button](#uploading-a-case-folder-into-a-chat) and the run
  editor.
- **The master key** — what its [cases](#the-master-key-every-case-distilled)
  are, and the one control that empties it.
- **The cleaner** — type real names, read out the fakes, **Copy cleaned**. It
  appears only where the key knows the whole case: a distilled master key would
  swap the parties, hand back everything else verbatim, and look cleaned.

One name, one scope. The display sweep's `swapIn` and the typeahead's were
both declared at the top level of this file's single IIFE, a year apart, and a
function declaration does not scope to where it is written: the later one
simply replaced the earlier for every call site in the file. So every sweep
called the typeahead's with a compiled matcher where it wanted a hit, threw on
the first turn, and **the whole display translation stopped** — no messages, no
titles, no tab title, on every page — while the key button went on lighting for
the attachment and reporting that nothing had matched. Nothing in the suite
could see it: every module still loaded and every pure decision was still
right. `test/load.test.js` now fails on a module-level name declared twice in
one file, which is the only place this class of bug can hide.

The decisions it renders live where they always did. `src/pseudo-view.js` owns
the keys, the sweep and the peek and publishes them; `src/pseudo.js` owns what a
key is; `src/masterkey.js` owns the distilled cases. The panel is the button and
the storage writes, written against the same keys the popup writes, so a change
made in one is the same change as a change made in the other.

### A copy that carries the real names

On the clipboard, the real names and the fakes are indistinguishable — and
every copy off a translated page takes the real ones: ⌘C, right-click Copy,
and [Copy ruling](#copying-just-the-ruling), which copies the rendered message rather than
the markdown. Pasted into a minute order that is what you want. Pasted back
into a chat it is the one thing the pseudonymization exists to prevent.

So a copy that carried real values raises a banner naming them, the case they
belong to, and which direction the copy is safe in. It is read off the
**selection** rather than the clipboard — at that moment a copy event's
clipboard data is still empty, and a handler about to write its own hasn't run
— so the extension's own button and a plain ⌘C are judged on exactly the same
thing.

**Warn, never rewrite.** The clipboard is yours, the same way the composer is:
the banner says what went onto it and gets out of the way. It replaces itself
on the next copy, clears when you copy something with no real names in it, and
has a ✕. A [peek](#pseudonym-translation) stands it down — no message text is
swapped, so nothing swapped can be copied out of one — and so does a run's
hold, for the messages it covers.

**And the run forms refuse to paste it.** The paste that matters is the one
into a **run's prompt**: a final run's step filled from the last tentative.
The extension sends a run's prompts as written, so nothing at the composer
ever reads them. So a copy that raised this banner is remembered, with the
real names it carried (`cum_pseudo_lastcopy`, `P.lastCopyRecord`). A paste
carrying any of those names is then **refused** in every text field on the
options page, in the scheduled-send form on claude.ai and in the run margin's
step editor. A notice names the names, and **Paste with the pseudonyms** puts
the same text in with the fakes instead. The refusal goes by the
**names**, not by the clipboard being the same text. So a paste from Word
that carries them is refused too, and one that does not goes through. A later
copy on claude.ai that carries no real names clears the record, and so does a
copy made during a peek. The composer is not this guard's: it has its [own
paste check](#a-long-paste-is-read-before-it-lands). Neither is the key
panel's cleaner, where pasting real names is the point. The decision is
`P.copiedPasteHold` in `src/pseudo.js` (`test/copiedpaste.test.js`), and the
wiring is `src/paste-guard.js`.

### Nothing is pasted into a workflow without a key

A workflow's prompts, its matter's name and the documents pasted onto it go to
Claude as written, so **a paste into a workflow needs a pseudonym key first**.
For a **run**, that is the run's own key, picked under **Pseudonym key** in the
editor on the Options page or on claude.ai — or, left at None there, the key its
related runs share, since a group is one case (in the run margin's step editor,
the key the run itself carries). For a
**template**, which belongs to no case, any key loaded in the popup will do.
Until there is one, every paste is refused, text and files alike, with a notice
saying where to attach the key.

With the key, the paste is read against it. A paste carrying any of its real
values is refused, naming them, and **Paste with the pseudonyms** puts the same
text in with the fakes. Each flagged value is listed with **Not a real name —
remove from key**, for a value the key flags in error. It is taken out of the key
the way the composer's right-click takes one out (`P.unfakeKey`, kept on the
library entry, so reloading the workbook does not bring it back), the paste is
judged again, and it goes in once nothing else holds it. **Undo** puts the value
back in the key; what was pasted stays. A key emptied this way is still a key.
Beside it, **Keep as pasted** is for a value that is right in the key but wrong
in this paste — an unrelated appellate case that shares a party's real name. It
lets that value through as pasted for this paste only: it is not refused, the
pseudonym version leaves it as written, and the key is not touched
(`P.keyLettingThrough`, in memory). The rest of the paste is judged as before,
and the last-copy check does not refuse that value again.
A run reads against its own key only. A template reads
against every key in the library, because a real name from any case does not
belong in a template. The master key is left out of both. The guard covers every
box in the workflow editor, text pasted onto the editor to become a document,
and the run margin's prompt and matter-name boxes. The last-copy check above
still runs after it. A paste made before the library has been read waits for
the read instead of slipping through. The decision is `P.workflowPasteHold` in
`src/pseudo.js` (`test/wfpaste.test.js`), and the wiring is `src/paste-guard.js`.

**The run's chats follow the same rule.** A claude.ai chat that a run opened
belongs to the workflow, so its composer refuses every paste, text or files,
until the run has a key (its own or its group's). With the key, a paste carrying
the key's real values is **held** and listed, each value with the same **Not a
real name — remove from key** and **Keep as pasted**. Removing or keeping the
last flagged value lets the paste in. A value kept as pasted stays in the key; its
occurrences in the pasted stretch go into the draft kept as typed, the same as the
right-click's **Send this one as typed** (`P.pastedSpots`), so they are neither
faked at the send nor held by the gate. The same name typed elsewhere in the draft
is still faked.
The way through with the names still flagged is **Paste — faked at the send**:
the real names go into the draft as typed text, marked, and their fakes are typed
over them at the send, as [a long paste](#a-long-paste-is-read-before-it-lands)
already does. A chat never offers "Paste with the pseudonyms", because the
composer must never show the fake for a name you typed. A Lexis or Westlaw
report is not held, and a file paste with the key goes to the upload guard. The
decision is `P.runChatPasteHold`; the wiring is in `src/pseudo-view.js`, which
runs it ahead of the composer's own paste check and borrows the editor's notice
from `src/paste-guard.js`.

### Swapped names are marked

The same marking the PDF viewer's text reader uses: every real name the display
swapped in is **lightly highlighted**, and **hovering** one shows the pseudonym
underneath — `Pseudonym: Ingrid Strangeways` — which is what Claude saw in its
place. A name in a [citation](#case-names-in-citations-read-back-like-everything-else)
is swapped and marked like any other, so what is marked is exactly what was changed.

The controls are in the [key button](#the-key-button)'s panel, under the status:
**Mark pseudonyms** turns the highlight and the hover off, and the swatch and
slider beside it set the **colour and intensity** (the reader's defaults, a
light cyan at 0.18). They are written the moment you choose them and every
claude.ai tab follows. The messages and the chat titles are both marked — the
same swaps the badge counts.

**The composer is marked too**, the reader's way. The real name you type
stays in the text box as you typed it and wears the same mark, which says it
will be faked; hovering one says `Sent as: Ingrid Strangeways`. claude.ai
sends what is in the box, so the fakes are typed over the marked names at the
moment you send (see [Pseudonym translation](#pseudonym-translation)), never
before. A name you kept with Escape, a published party inside a citation and
a Lexis or Westlaw report are not faked and are left unmarked
(`P.sendSwaps`). The mark follows your typing and the same Mark pseudonyms
switch; the faking itself has its own, **Show real names in my draft; send
their pseudonyms**, and with that off nothing in the composer is marked.

**Nothing in claude.ai's page is changed to draw them.** The marks are painted
with Chrome's CSS Custom Highlight API over the swapped text rather than by
wrapping each name in an element, which on a React page is the edit that
breaks a streaming reply. It also means a copy — ⌘C or [Copy
ruling](#copying-just-the-ruling) — carries the text and never the mark. The
settings and the hit-test live in `src/pseudomark.js`.

### Case names in citations read back like everything else

Every fake on the page is shown as its real value, marked, wherever it stands —
a case name in a citation included (the owner, November 2026: "Every real value
should be shown highlighted where the fake value actually is").

The messages used to leave a case name in a citation exactly as Claude wrote it
(a short italic run, or a name before a citation's tail), on the theory that a
case Claude cites is a published case whose party merely shares a word with a
fake. But PDF-Linker fakes **inside** case names: both parties of a trial-court
case (`Doe v. Roe (Super. Ct. Orange County, 2019)`), this case's own prior
appeal and its short cite, your party in a related federal cite, a writ's real
party in interest. Claude reads those in the fakes and writes them back in the
fakes, italicised like any case name, and each stood on the page as a stand-in
with nothing over it. No test of a citation's shape can tell those from a
published party; the key says what was faked, and what was faked is shown.

**What is given up.** A published party whose name really is one of this case's
fakes — `Stockton v. Superior Court`, where `Stockton` is your plaintiff's fake
— now reads as your plaintiff, marked like every other swap; the hover names the
pseudonym under it. PDF-Linker keeps the authorities a folder cites out of its
fake pools, so this takes an authority Claude cited from memory. Word's
DeAnonymize macro reverses the same word the same way.

**The way out is unchanged.** A real name you type in the composer inside a
citation's case name is a published party and is still not faked at the send;
the banner and the send gate ask about it as before. Chat titles, the cleaner
and the composer warning are unchanged.

### Lists reached the other way

The four rules above find a title by being **told where one is**: the header
controls, and links whose `href` *is* a conversation. That covers the chat
you're in and a sidebar row that happens to be an anchor — and it misses every
list claude.ai builds some other way. The **Recents** page, a **project's own
page**, the **Chats and Tasks margin**: a row there can be a button, a div with
a click handler, or a link to somewhere that isn't `/chat/`. Those are exactly
the lists a case gets found in, and they were the ones still reading in the
fakes.

Naming those shapes would be guessing at unversioned markup and would go stale
the same way. So the **rest of the page is swept as a whole**, with the
[master key](#the-master-key-every-case-distilled) — which is the one matcher that
doesn't need to know which row belongs to which case, because it holds every
case at once and each row comes out in its own case's real name from a single
pass.

Four limits keep a page-wide pass honest:

- **One claimant per row.** The targeted rules get that from the key library;
  here it is asked of each **text node**, which in a list *is* a row. Without
  it a case binding the fake `Doe` would rename a chat called `Doe hours` that
  has nothing to do with the matter.
- **Rendered turns are pruned** — every shape of turn a run can *find*, not
  just the ones the message sweep translates. The two lists are one list, kept
  in `src/pseudo.js` and held together by the test suite, because what a
  hand-off can read is exactly what this pass must never touch. A message
  belongs to the message sweep under that chat's own full key; a distilled key
  never gets near one.
- **Title-length text only.** A chat title is capped at 100 characters and a
  paragraph is not, so the ceiling keeps this about names in lists rather than
  prose a turn selector happened to miss.
- **It never stands down**, because it is a title pass and titles never stand
  down. It used to go down with the messages, on the reasoning that this pass
  only *believes* it has a title while the targeted rules can *prove* it. What
  that cost was half your sidebar: mid-run, a chat drawn as a link read back in
  its real name and the chat beside it, drawn as a row in Recents or a
  project's page, sat in the fake, decided by nothing but which of the two
  passes happened to reach it. A hand-off reads **turns**, and turns are what
  the prune above covers by the run's own reckoning.

The library isn't merged in beside the master key, and doesn't need to be:
every key you load is folded **into** the master key already, so the
cases here are the library's own plus the ones whose spreadsheets have since
gone.

### While a run is working, the messages show the fakes

A workflow run drives a conversation by machine: it sends, waits for the answer,
takes the reply and pastes it into the next chat. It takes that reply from
claude.ai's own copy control wherever it can — but where the copy control gives
nothing usable, its fallback is **the rendered message**, and the rendered
message is exactly what the translation above rewrites. Left on, the run's
hand-off could carry a real name into the next chat, which is the one thing the
pseudonymization exists to prevent.

So the message translation stands down by itself while a run is **moving**, and
the conversations it has **recorded** — the chats it is driving — show the fakes
exactly as claude.ai wrote them. Nothing else is held: not another matter's chat
in the next tab, not your own chats on the same case, and not a finished run's
chats while a different run on that case keeps working.

There used to be a second arm: **every chat on the run's key**, meant to cover
the chat a run opened a beat ago and hadn't recorded yet. It protected nothing.
A conversation gets a key only by being attached to one directly or by a run
recording it, so a run's unrecorded chat has no key and nothing translated to
hold back. What it did reach was every other chat on the case, which kept
showing the fakes for as long as any run on that case was moving — after the
run you were looking at had finished.

**The chat titles are not held.** The hold is about what a
hand-off can *pick up*, and a title is the one thing on the page nothing reads:
the Chat rename asks the conversation API what a chat is called, the Cowork one
reads its control's `aria-label` (which is never translated), and the title a
run *writes* is its own name run through the key before it is sent ([The title
goes over pseudonymized](#the-title-goes-over-pseudonymized)). So a run working
this matter leaves you the one line saying which case you're looking at, and
the [title translation](#the-titles-read-back-in-the-real-name) carries on
underneath it.

**A pause or a failure brings them straight back**, without anything being
switched on again: whether the display translates is only ever a *reading* of
the run's own status, so a run that you pause, that an outage holds, that fails,
that is canceled, or that finishes, is a run showing you the real names again a
moment later. There is no stored "off" that could be left behind — and if the
run starts moving again, the fakes come back with it.

**And the hold can't outlive the automation that asked for it.** A run still
claiming to be running whose driver has gone quiet — tab closed, worker died
mid-step — is a failure like any other: past **five minutes** with no heartbeat
and no progress, the real names return. A run genuinely waiting an hour for a
long answer keeps beating every twenty seconds, so it keeps its hold.

The key button says which state it is in, and while a run holds the messages
the **peek toggle** is disabled and says why — the peek and the hold stand the
same thing down, so there is nothing left for it to do; pausing the run is one
click, and pausing the run is exactly what this rule is waiting for. The
**titles keep their real names** throughout, and the panel's line says so by
name and count, because a run working the matter is exactly when you need to
know which case you are looking at. Everything that is *safety* rather than
display stays on throughout: the composer warning, the typeahead swap, the
upload guard, and the cleaner box.

### The title goes over pseudonymized

A run is named for its matter, because that is what tells one run's chats from a
year of others' — and a matter is named for the case, in the real names. A chat's
title is **not** display: claude.ai stores it, shows it in the sidebar, syncs it
to every device that account is signed in on, and searches it. So a run that
titled its first conversation `8.11.26 Rasho MSJ` would have handed Claude the
real case name in the very run whose every uploaded paper was scrubbed of it.

So where the run has a [pseudonym key](#pseudonym-translation) — its own, or its
related-runs group's, a group being one matter and one matter having one key —
**the title is run through that key before it is sent**, in the cleaner's own
direction (real → fake), and the case comes across in the case it was typed in:

| The run is called | The chat is titled |
| --- | --- |
| `8.11.26 Rasho MSJ` | `8.11.26 Strangeways MSJ: Drafting (A)` |
| `8.11.26 RASHO MSJ` | `8.11.26 STRANGEWAYS MSJ: Drafting (A)` |
| `Cross River Bank, LLC demurrer` | `Zenith Holdings, LLC demurrer: Drafting (A)` |

The chat's own name goes through it too — a step called `Rasho depo (B)` is as
much of a leak as the matter is — and the swap happens **before** the title is
cut to fit, since the fakes are a different length from the reals and a title
trimmed around a real name would fit the fake one badly.

**Only what the key knows is swapped**, which is the same promise the cleaner
box makes: a party the key has never heard of passes through as typed. And where
the matter has **no** key, nothing is swapped — there are no fakes to use, and
there is nothing there to protect.

**Where it can't be done, the chat is left unnamed and the run says so.** If the
matter has a key but the swap can't be made — the key library wouldn't read, the
key isn't in it any more — the run does not fall back to the real name. It sends
no title at all and writes the reason into its notes, so a conversation sitting
under claude.ai's own auto-title is never mistaken for the naming switch being
off. A title that quietly went over with the real name in it is the one outcome
this must not have.

### A case number stops the run

A party's name reaching claude.ai is a leak. A **case number** is the whole
case: unique, public and searchable, so one of them turns a pseudonymized draft
back into the matter it came from whatever the names were changed to. It is the
one value worth refusing to run over.

So before a run goes out — and again at every step, since a run's name can be
edited mid-flight — the names it could write into a chat title are read for a
case number: **the matter's own name, the template's** (which stands in for the
matter on a run nobody named) **and each chat's**. Two shapes are recognised:

| Shape | Example | What it is |
| --- | --- | --- |
| `NN` + location + case type + `NNNNN` | `23STCV12345`, `22SMCV01234`, `24STLC00987` | The modern LASC number: filing year, court location code, case-type code, sequential number |
| Two letters + six digits | `BC123456`, `EC098765` | The pre-2018 numbers the court still carries |

**Finding one makes the key mandatory.** The run goes out only if the matter's
[pseudonym key](#pseudonym-translation) — its own or its group's — actually
**replaces that number**. Not "mentions it somewhere": the test is the swap
itself, run through the same cleaner the title goes through, so a key row
reading `Case No. 23STCV12345` (which would not replace the bare number, and
would not replace it in the title either) does not satisfy the gate. A number
the key covers passes and is titled in its fake, like any other value.

Anything else stops the run **before it opens a tab**: no key attached, a key
that doesn't carry the number, or a key library that wouldn't read. "Couldn't
tell" is not "the key carries it" — the point of the gate is that nothing goes
out on an assumption.

**It refuses; it never waits.** A run stopped here says so where it lives — an
error on the run and a notification — and the message names the number and both
ways out: *load a key that carries that number, or take it out of the run's
name*. Pressing Start on a run that would be stopped tells you at the door
rather than an hour later; a **queued** run is left alone at creation on
purpose, because a run's key is attached in the run editor after the run
exists — the gate still stops it when its moment comes.

A name with no case number in it is not this gate's business at all: the
[title cleaner](#the-title-goes-over-pseudonymized) handles names, and a matter
with no key and no case number in its name runs exactly as it always did.

### Case comes across with the name

A key stores its real values the way they were typed into a spreadsheet — often
shouted, because that is how a caption reads: `ZACHARY CODERRE`. That is not how
the name should read in the middle of a sentence, and the fake standing there is
what says so. **The case of the fake wins**, every time: the shape is read off
the fake as it appears and written onto the real name that replaces it. The key's
own spelling of the real value never decides how it reads — not even when the
fake has capitals of its own (`McAllister`, `Zenith Holdings, LLC`) or a small
word in it (`Bank of Calderon`). That is still ordinary prose, and the real name
comes back as ordinary prose.

| In the chat | The key holds | You see |
| --- | --- | --- |
| `John Doe filed a motion.` | `ZACHARY CODERRE` | `Zachary Coderre filed a motion.` |
| `JOHN DOE, Plaintiff,` | `ZACHARY CODERRE` | `ZACHARY CODERRE, Plaintiff,` |
| `john doe` | `ZACHARY CODERRE` | `zachary coderre` |
| `John Doe's motion` | `ZACHARY CODERRE` | `Zachary Coderre's motion` |
| `JOHN DOE'S MOTION` | `ZACHARY CODERRE` | `ZACHARY CODERRE'S MOTION` |
| `Quenby McAllister moved.` | `ZACHARY CODERRE` | `Zachary Coderre moved.` |
| `Zenith Holdings, LLC answered.` | `CROSS RIVER BANK, LLC` | `Cross River Bank, LLC answered.` |
| `Bank of Calderon paid.` | `BANK OF AMERICA` | `Bank of America paid.` |
| `QUENBY McALLISTER, Plaintiff,` | `ZACHARY CODERRE` | `ZACHARY CODERRE, Plaintiff,` |
| `SILVERGATE., Inc. moved.` | `U.S.A., INC.` | `U.S.A., Inc. moved.` |

Both directions run the same rule — the display swap and the cleaner's real→fake
pass are one engine — so typing `ZACHARY CODERRE` into the composer offers
`JOHN DOE`, and typing it in a sentence offers `John Doe`.

**What titling leaves alone is what was written deliberately.** Shouting and
quieting a name are unambiguous; putting one back into ordinary prose is where
capitals can be destroyed, so:

- **A real value with both cases in it is already prose** — `McDonald`,
  `OneWest Bank`, `Cross River Bank, LLC`, `IBM Credit Corp`, `Bank of America`.
  Titling leaves it exactly as written.
- **…unless most of its capitalised words are shouted.** A caption's spelling
  often has a small letter or two in it — `CHRISTOPHER McALLISTER`,
  `JOHN SMITH, Jr.`, `JANE DOE, an individual` — and one small letter used to be
  enough to read the whole value as prose, so the shouted name went into the
  sentence as the key stores it. Now the shouted words are titled and the rest
  kept as written: `Christopher McAllister`, `John Smith, Jr.`,
  `Jane Doe, an individual`. An acronym is no evidence either way, so
  `IBM Credit Corp` and `NASA Ames` are still left alone.
- **Only a value in one case throughout is re-cased**, word by word. Small words
  after the first stay small (`of`, `and`, `the`, `for`, `in`, `on`, `at`, `to`,
  `by`, `or`), so `BANK OF AMERICA` reads `Bank of America`; a `Mc` name
  capitalises after the prefix, so `MCDONALD` reads `McDonald` (not `Mac`,
  which is as often `Mack`).
- **Abbreviations inside a shouted value keep their capitals — only the listed
  ones.** A fixed list of entity forms and professional suffixes (`LLC`, `LLP`,
  `PC`, `LTD`, `INC`, `ESQ`, `MD`, `DDS`…), companies known by their letters
  (`PNC`, `IBM`, `CVS`…), agencies (`IRS`, `FBI`, `EEOC`, `LAPD`…) and
  generational suffixes (`II`, `III`, `IV`…). Every other word is titled,
  however short: `ED SMITH` reads `Ed Smith` and `LY NG` reads `Ly Ng`, where a
  guess that read any two-letter or vowel-less word as an abbreviation once left
  them shouted. So `JOHN A DOE, DDS` reads `John A Doe, DDS`, `PNC BANK` reads
  `PNC Bank`, and `CROSS RIVER BANK, LLC` reads `Cross River Bank, LLC`. An
  abbreviation missing from the list comes out titled (`Xyz`); add it to
  `KEEP_UPPER` in `src/pseudo.js`. The same list is in My-Macros
  (`DeAnonymize.bas`, `IsKeptAbbrev`), so Word and the browser agree.

A caption's `McALLISTER` — the `c` of the prefix still small — reads as a shout,
not as prose, and titles with its prefix as written (`MacDONALD` → `MacDonald`,
`DeMARCO` → `DeMarco`). A generational suffix keeps its capitals
(`JOHN SMITH III` → `John Smith III`), a one-letter prefix and apostrophe
capitalise the name after them (`O'BRIEN` → `O'Brien`), and accented letters are
letters (`JOSÉ GARCÍA` → `José García`, where it once read `JosÉ GarcÍA`).

**A shout the key pairs with a word in prose case is the key's typo.**
PDF-Linker cases each word of a fake like the real word it stands for, so a real
acronym's fake is in capitals too (`ABC Supply Company` goes out as `TRUENORTH
Hartland Company`). A key reading `ACME Cobalt Company` for `Meadowgate Cobalt
Company` is therefore a spreadsheet's spelling, and `Meadowgate Cobalt Company`
in a sentence reads `Acme Cobalt Company`, not `ACME Cobalt Company`. Only where
the key's own fake word, and the word in the text, are both out of capitals; a
listed abbreviation (`PNC Bank` for `Meadowgate Bank`) still keeps them
(`P.keyCase`).

**A word the fake shares with the real name is spelled the way the fake spells
it**, whatever the rules above would have made of it. The text has already said
how it writes that word: `SILVERGATE., Inc.` for a key's `U.S.A., INC.` reads
`U.S.A., Inc.`, where titling alone would have kept `INC` as an abbreviation.

The list is the one soft edge: a real value that is a **bare acronym with a vowel
in it and isn't on the list** — stored all-caps, standing alone — comes back
title-cased. Adding it to `KEEP_UPPER` in `src/pseudo.js` fixes it for good, and
so does storing it in the key with any lowercase beside it (`Acme AOL Group`),
which makes its capitals deliberate.

The `'s` is cased with the sentence rather than read as part of the name, which
is why `JOHN DOE'S` is one shout and `John Doe's` is ordinary prose — never
`John Doe'S`.
The same holds when the key carries the possessive as a row of its own
(`ZACHARY CODERRE's` → `John Doe's`, the way PDF-Linker writes it from the
papers): the name is cased from the fake and the `'s` is the text's, so
`John Doe's motion` reads `Zachary Coderre's motion`, not `ZACHARY CODERRE's`.

**Cowork caveat** (the standing rule): the translation and the composer
warning are generic DOM mechanics and should hold on both surfaces, but the
upload guard is **confirmed on Chat only** — Cowork's upload traffic runs in a
worker no page hook sees, so treat the guard there as best-effort until it has
been seen working.

## Table of contents

A nine-step run leaves a conversation you'll want to read back through, and a
long chat offers nothing to navigate by but its scroll bar. The panel lists
**your own messages** — the questions, not the answers — and jumping to one puts
the **end** of that prompt near the top of the view, which is where Claude's
answer to it begins. That's the position you actually want when you're reading
back through what a conversation did.

Each entry also carries **when it was sent**, and — where a **workflow** sent it
— **which step it was**: `Step 2B` beside the time, with the run's name on hover.
A run's message is its step's prompt with the carried material pasted under it,
so a turn that begins with a step's prompt is that step; steps are claimed in the
order they ran, so a chat asked the same thing twice gives the second occurrence
to the second step rather than both to the first. Messages you typed yourself
keep their place in the numbering and are simply unmarked. That answers the
question you actually have when reading back through a nine-step run — *which one
is the second devil's advocate pass* — where the prompts on their own all look
alike.

It **starts minimized**: a chat you're only reading shouldn't have a panel over
it. Its `☰` toggle sits in [the header slot](#the-header-slot) beside **Save**,
carrying the number of messages in the chat; the panel it opens free-floats, is
dragged by its own header, and remembers where you put it — the same treatment
the meter gets, for the same reason. Whichever entry you jump to is briefly
outlined, since landing silently in a wall of text leaves you wondering whether
the click did anything.

Two details in the labelling, both about a list that would otherwise distinguish
nothing:

- **An opening every prompt shares is stepped over.** A workflow's prompts all
  begin `Use the devils-advocate skill.`, and a list of nine identical rows is
  no list at all — so the label is the first line that says something
  particular, unless the shared opening is all there is.
- **Markdown decoration isn't part of what a line says**, so headings, bullets,
  quotes and emphasis are stripped before labelling, and a long line is cut at a
  word rather than through one.

**The list is the conversation, not the page.** claude.ai unmounts messages that
scroll a long way out of view, so a list rebuilt from what's rendered loses
entries behind you as you scroll — the exact opposite of what a table of contents
is for. So it's built from the conversation payload, the same one
[Save](#saving-a-chat) writes out, and re-read when a prompt appears that the
list doesn't know about, which is how a message you just sent joins it.

Where there's no conversation to read — an incognito chat is never saved — the
page is all there is. Those views are **merged** rather than replacing one
another: what's mounted is a contiguous window onto the chat, so each new window
either sits inside what's already listed or overlaps one of its ends, and the
union is recoverable either way. A chat that repeats itself ("continue", twenty
times) can align ambiguously, which costs a duplicated entry at worst — where
rebuilding costs entries for certain.

Because the list outlives what's rendered, **an entry you click may not exist on
the page**, so there's nothing to scroll to. It's aimed instead: scroll to about
where that entry should be, see which message actually turned up, and correct
from there — a few passes, each landing closer, then the usual jump to the end of
the prompt once the real message is mounted.

## The workflow's own contents

The contents list indexes the conversation you are in. In a chat a **run** owns,
a second button beside it — `⇄` — indexes **the run**: every step of it, in
order, across all of its chats.

That is the thing a multi-chat workflow otherwise makes hard. *"What did the
advocate actually say about this paragraph"* is a different tab, and finding it
by hand means remembering which one. Here it is a click: the step you pick is
opened **and scrolled to**, not merely opened.

Each row is a step — its number (`2B` where steps ran at once), the first line of
its prompt that says something, the chat it ran in, and when it landed. The step
you're reading is marked, and so is the one the run is currently on; those are
different facts, and the panel says both. A step whose chat the run hasn't opened
yet has nowhere to send you and says so rather than doing nothing.

**Moving between chats** is the worker's job, since it owns the tabs: it finds
the conversation that step ran in, brings it forward, and tells it which message
to scroll to — retrying, because a tab that has only just opened has no content
script listening yet and no page to scroll. This is the one place a run's window
is deliberately given focus. You clicked a step in order to go and read it;
leaving you where you were would be the bug.

**It works after the run has finished**, which is when you mostly want it —
nothing here asks whether the run is still going. The one difference: a
conversation that has since been closed is reopened **in the run's own window**
while the run is live, keeping its chats together, and **beside whatever you're
reading** once it isn't, because by then it's ordinary browsing. Runs are kept
until you delete them, so the index outlives the work.

## Timestamps

claude.ai shows one relative time per conversation — *"1 hour ago"* — and keeps
the real one behind a hover. Reading back through a day's work that is the least
useful form of the fact. So every turn, yours and Claude's, carries a line under
it:

```
2:31 PM · 17m later
```

The clock time it was sent, and **how long after the previous turn it landed** —
which is how long that turn actually took, visible without doing arithmetic on
two hover tooltips. The date appears only where it says something: on a turn that
crossed a day, and on the first turn of a conversation that didn't happen today.

The times come from the **conversation payload**, not the page — the page doesn't
hold them in any form worth parsing. Two consequences worth stating: a chat
claude.ai has no record of (an incognito one) gets no stamps, because the honest
alternative would be inventing them; and a turn is only stamped where the payload
and the page agree about what that turn is, matched on its text with the mounted
window's offset breaking ties, exactly as the contents list does it. A time under
the wrong message would be worse than no time.

The payload is fetched **once and shared** (`src/conv.js`): the contents list
wants the same thing, and two copies asking separately is two fetches of one
conversation every few seconds.

## Never on top of claude.ai's own buttons

Everything this extension floats over the page — the tray beside the sidebar
toggle, the meter in the bottom-right corner, the workflow pill in the
bottom-left, and the loose fallbacks of the tray's buttons — sits at a fixed
spot, and claude.ai puts its own controls in those same places at some widths
and in some states: Share and the chat's menu beside Cowork's sidebar toggle
(the tray anchors to the toggle, so it covered them), the account button at the
foot of the left sidebar, the composer's send row in a narrow window. Fixed above
the page, ours covered theirs.

So once a second (`src/dodge-run.js`; the decisions in `src/dodge.js`), each one
asks the page what of claude.ai's is under it, and if a control is, it moves —
as a whole, with the CSS `translate` property, so nothing that otherwise places
it changes — just far enough to clear all of them, plus a small gap:

- **The tray** never leaves its row over the header — it never drops onto the
  conversation. It slides left past the native controls under it, and where a
  short slide is not enough it **squeezes**: first to icons only (the words
  Save, Key, Files, Folder, eCourt dropped; hover still names each), then
  **folded to one "⋯" button**. Press "⋯" and the buttons open as a list under
  it; a click elsewhere, Esc, or a button that has done its work closes it. A
  button whose panel is open stays out beside "⋯". Only when nothing fits
  nearby does it slide further, up to the window's left edge. The moment its
  own spot is clear again it goes back to its full size there.
- **The meter** goes up, over the composer's send row.
- **The workflow pill** goes up, or right of the left sidebar's account button.
- **A loose fallback** at the top goes only sideways, as the tray does; one at
  the bottom goes up first.

A spot that was found stays while it is still clear, so a conversation scrolling
under it does not make it jump about (a fallback spot is looked at again every
second, so it gives way to the preferred direction once that has room), and each goes back the moment its own place
is clear again. No direction clears within its limit: it stays put rather than
guess at a half-way spot that would cover something else. A native **menu,
listbox, tooltip or modal** over one is different — those open and close and
must be usable while open — so there ours is hidden until it closes. Only what
claude.ai shows counts: a control faded out until hovered (a reply's action bar)
is not in the way, and neither is anything of ours.

## The header slot

**Save** and the contents `☰` both belong in claude.ai's own header, in with the
file and share controls, so they live in one slot the two of them share
(`src/headerslot.js`) rather than each hunting for its own anchor and finding a
different one.

Three rules, each of them the answer to a way this went wrong.

**Only claude.ai's own controls count.** Other extensions put buttons on this
page too, and they attach them to `<body>` rather than into claude.ai's app
root — so the search is scoped to that root and their buttons stop being
candidates at all. Anchoring to another extension's button is how ours ended up
travelling with it, wherever it went.

**Name first, shape second.** `Share` is the one control here worth matching on
what it is called, and where it is found there is nothing left to infer: the slot
joins the run of controls that touch it. Only when it isn't found does this fall
back to the picture — a tight cluster at the top right, found by walking left
from the rightmost control while they keep touching, so a gap ends the cluster
before it can swallow the *chat dropdown* (which is what an earlier selector list
matched, and why the buttons once sat well to the left of where they belong). The
slot goes in at the cluster's left end, as a sibling of the controls as they were
laid out rather than wedged inside one button's own wrapper. Where neither a
Share button nor a cluster of at least two can be found, it places nothing at
all — a half-rendered page offers a lone button somewhere, and a guess made in
the first second would be lived with, because of the third rule.

**Once placed, it stays.** The check runs every second and a half, and
recomputing the anchor each time meant any flicker in the page — a control that
hadn't rendered yet, another extension arriving late — moved the buttons. A slot
sitting in a row that is still in the document and still visible is now left
exactly where it is, and the second button to ask can't move the first one. It
re-anchors when the row genuinely goes, which is what a navigation does.

**Inserted and visible are different things.** A container that clips, or a flex
row with no room left, puts a button in the page and nowhere on the screen —
which is how a button goes *missing* rather than moving. So every insertion is
measured afterwards, and one that can't be seen is taken back out. The row that
rejected it is remembered, or the header would take the button, fail the check,
hand it back and be offered it again on the next pass — a button flickering
between two places forever. The SPA builds a new header on every navigation, so
that memory clears itself.

Failing all of that, the buttons dock into the meter's own indicator stack, which
is the extension's and so can't be sitting on top of anything of claude.ai's, and
failing even that they float at the bottom left. Never loose at the top right:
that's where Share lives, and a Save button covering Share is worse than no Save
button at all.

## Recents, by repo

Recents on Claude Code is a list of **titles**. A title says what a session was
about; it does not say what it **touched**, and *which conversation last edited
this repo* is a question that list cannot answer however long you read it.

So the list gets a switch. Beside claude.ai's own **Recents** heading sits a
small **Repos** button:

- **Off** (the default) — the list is claude.ai's, untouched. The button reads
  `Titles`, because the word names what is on screen rather than what pressing
  it would do.
- **On** — every row says its **repo** (`owner/name`) in place of its title.
  The button reads `Repos` and is coloured, the way the fakes toggle is
  coloured: colour means this page is not saying what claude.ai says.

The switch is remembered across pages and tabs, and nothing is written back to
claude.ai — this is your tab's rendering of a list, like the pseudonym
translation, and the titles come back the moment you press it again.

### The owner it leaves off

A dozen rows on `zrcoderre-ux/…` spend their first eleven characters saying
nothing, a dozen times. So the owner **the list is mostly on comes off**, and
those rows read `Claude`, `notes`, `usage-meter`. A row on any *other* owner
keeps its owner (`anthropics/claude-code`) — that is the row you need to see is
different, and hiding what makes it different would be the one thing this
switch must not do.

Two rules keep it from being arbitrary: an owner has to hold **at least two**
rows to be dropped (one repo has no repetition to hide), and a **tie is left
alone** rather than settled by whichever came first, so the list does not read
differently on each render. The button's tooltip names what came off — `Rows on
zrcoderre-ux/ are shown by name alone` — so a bare `Claude` never leaves you
wondering whose.

### Where the button appears

Not at an address — on **evidence**: a `Recents` heading with at least one
Claude Code session link (`/code/<id>`) under it. claude.ai moving that list
somewhere else keeps working, and a Recents heading with no sessions in it
(Home's own) never gets the button. Rows that aren't links have no session to
name and are left exactly as drawn.

**Recents is a disclosure**, and the word is the label of its caret — so a
button beside the word is a button inside the control that collapses the list,
and pressing it hid the very thing it was for. Two answers, both in place: the
button is put **after** that control rather than inside it wherever that still
leaves it on the same line as the word, and the press is taken at the **top of
the event path**, so nothing in the page sees it however the collapse is
wired — a handler in the capture phase included, which fires before anything
on the button itself could stop it. claude.ai's own caret still collapses
Recents exactly as it did.

### How a session's repo is known

There is no documented place to read one from, so three sources are tried, in
the order they are trusted:

1. **The page's own API.** claude.ai fetches its session list as JSON, and the
   MAIN-world interceptor already watches that traffic for usage and projects.
   A record counts when it has a **session id and a repo *named* beside it** —
   under a key that says repo (`repo`, `repository`, `full_name`, an
   `owner`+`name` pair), or a github address under a key that merely might
   carry one. Keys that name a **branch** are refused at any depth, even inside
   the repo's own object.
2. **A session you opened.** Its repo is on screen — a github link, or the
   control claude.ai labels as the repository (never one that mentions a
   branch) — so every session you visit teaches its own row, and the map fills
   as you work.
3. **The row's own text**, and only where it names a repo **already learned**
   by the first two.

What each source learns goes into one map of session → repo, capped at 500 and
oldest-out, and a list render that learns nothing writes nothing.

### The trap this feature is built around

A Claude Code branch is `claude/some-slug`, which is **exactly** the shape of
`owner/name`. A row labelled with its *branch* under a toggle that says *repo*
is a wrong answer wearing a right answer's clothes — and worse than no answer,
because you would act on it.

**The shape of a value never says what it is; only where it came from does.**
That one rule is written in three places, because it was got wrong twice and
rows came back named after the branch they were running on:

- The **API reader** takes a repo only from keys that name one, and refuses
  branch keys wherever they appear. A key that merely *might* carry a repo has
  to prove it with a github address; a bare `a/b` under one is not evidence.
- The **row-text fallback** recognises nothing it has not already learned some
  other way. It used to also trust the scheduler's harvested repo list
  (`cum_repos`) — which is filled by a scraper that sweeps a Claude Code page
  for anything shaped like `owner/name`, **branch chips included**. A list of
  "known repos" that cannot tell a branch from a repo is not knowledge, it is
  the same guess one step removed, and it is no longer consulted here.
- A full `github.com` URL is believed outright, since a branch never appears as
  one, and a control claude.ai has **labelled** as the repository is believed
  on its own text — unless the label mentions a branch, in which case it is
  evidence about a branch.

The stored map was versioned along with that fix (`cum_code_repos_v2`): there
is no telling from the outside which entries the old reader had been talked
into, so the old ones are dropped rather than carried forward, and the map
fills again in a page or two.

### A row it cannot name

**Keeps its title, and is dimmed.** Blanking it would cost you the row; naming
a repo it doesn't know would make the list say something untrue about which
session touched what. The button's tooltip counts them (`2 rows have no repo
known yet`), so a list that is mostly dim is a fact you can see rather than a
mystery — open one of those sessions once and its row is named from then on.

## Where your usage goes: Chat and Code

**Options → Chat vs Claude Code** is a pie of where your weekly usage was spent.
Two slices: Chat and Code. There used to be a third, Cowork, but claude.ai has
merged Chat and Cowork, so Cowork usage is shown as Chat.

**Live readings are attributed to the tab you're on**, which the tab can read
directly. Code is the one an address settles (`/code`); everything else is Chat.

**A gap is where the evidence runs out.** When usage rises with no tab watching
— your phone, another browser, a tab that was closed — the extension asks
`chat_conversations_v2` which Home chats were touched during the gap, and how
much content they grew by, and gives the chats their measured share. Neither a
Code session nor a Cowork-style session appears in that listing (a Cowork-style
session lives under `/conversations`), so **what's left over could be either
with nothing to tell them apart**.

That remainder is divided in the proportion the two have been seen **live** —
readings where the tab was read off the page rather than inferred — and the
Cowork-style share is then shown as Chat. That's why `src/split.js` still keeps
a Cowork bucket internally, even though no one sees it: the blind spot is real
whatever the product calls it. Two properties matter about that rule:

- It **never invents Chat out of nothing**. An account that has never had a
  Cowork-style reading gets the whole remainder as Code.
- The evidence counters are fed **only by live readings**, never by a gap's own
  attribution, so the division can't drift off feeding on its own guesses.

## Comparing plans: the weekly baseline

**Options → Weekly Baseline, by Plan** keeps one record per weekly window,
built for one question: how much usage does a week on one plan give you,
against a week on another? The meter alone can't answer it. claude.ai reports
usage only as a share of **your plan's own** limit, so 40% of a Max 20x week
and 40% of a Max 5x week are different amounts of work. Before this, nothing
the meter kept said which plan a reading came from.

**The plan is read, not assumed.** Each page load (and every hour after)
reads `/api/organizations` and looks at what the org the usage URL is on says
about its tier: a tier string naming a multiple (`default_claude_max_20x`)
wins, a bare `claude_max` / `claude_pro` capability says the family without
the multiple (`src/harvest.js`, `parsePlan`). That shape isn't documented, so
the page says exactly what it found and when, and a **fallback** setting tags
readings when nothing could be read. A fetch that comes back but names no plan
**stops** the remembered plan from tagging further weeks; a fetch that fails
keeps it. A member of two orgs on different plans gets no answer rather than a
guess.

**What each week records** (`src/weeks.js`):

- **Its peak.** The weekly meter is cumulative within a window, so the last
  reading before the reset is the week's whole usage, however late in the week
  the watching started. What it can miss is the **end**. A week whose last
  reading came more than 6 hours before its reset is marked **at least**, and
  only complete weeks set the typical week. Keep a claude.ai tab open over the
  weekly reset to make a week complete. Cloud Claude Code sessions draw on the
  same limit with no tab open, so the tail matters.
- **The exchange rate between the two meters**: weekly %-points per full
  5-hour session, from their paired rises (both read off the same response).
  Anthropic publishes the session limit as a multiple of Pro's (Max 5x is 5×,
  Max 20x is 20×) and **no figure for the week**, so this rate is what converts
  a week into **Pro sessions**, the unit both plans share:
  `allowance = (100 ÷ weekly % per session) × the plan's multiple`.
  Unlike `src/predict.js`, a reading where only the weekly meter ticked is
  still paired, because dropping the readings where the session meter happened
  not to cross an integer leaves the weekly side short.
- **Each 5-hour session's peak**, so a Max 20x baseline can say how many of its
  sessions went past 25%, the point where a Max 5x session would already have
  been used up.

Once two plans each have enough paired readings, the page states how many
times one plan's week holds the other's, and what your typical week on the
larger plan would be as a share of the smaller one's. Weeks under no recorded
plan, or under two (a change mid-week), are listed but never compared. A week
Anthropic reset early is marked **cut short** and kept out of the typical week.

What it can't control: the comparison is only as good as the weeks are alike.
A week of mostly Sonnet costs differently from one of mostly Opus, and both
meters are whole-number percentages, so the rate firms up over days rather
than hours.

## Usage-pace warnings

The meter tells you where you are; this tells you when where you are is a
problem. Two warnings, both **on by default** and both switched off together by
**Warn me when I'm outpacing my usage** in the popup:

- **A day past its share of the weekly limit.** The weekly limit is a week's
  worth of usage, so spent evenly it's **an even seventh a day — 14.3%** of the
  weekly meter. The first time a day's own consumption crosses that, you're
  told. If it's a heavy day you're told again at each further whole multiple
  (2×, 3×, …), because a day that spends triple its share is worth hearing about
  more than once; a single day can warn at most **10 times**, which is the guard
  against a hand-set share small enough to fire on every reading.
- **The week at 50%, 75% and 90%.** Once each per weekly window. Crossing two at
  once — a big reading after a gap — says the higher one and spends both, rather
  than stacking notifications.

**A day's usage is the per-day figure the Options page already charts**: the rise
in the weekly meter since the last reading, attributed to the calendar day it
happened on (`src/daily.js`). So both halves of this are in one unit throughout —
percentage points **of the weekly limit** — and the panel prints today's against
the share (`today / share · 16.2% / 14.3%`) so a warning always has a number on
screen to check it against.

**On the day the week resets** (Tuesday morning) a date's usage spans two weekly
windows, because the per-day tally counts calendar days and the limit doesn't.
The daily warning reads that whole day, which is the right answer to "am I
spending faster than a seventh of a week a day" and an overstatement of what this
week's budget has taken — the milestones above are the figure to go by that
morning.

**The share is adjustable.** An even seventh is the default, not a claim about
how you work; if your week is really five days, set the share to 20% in the
popup and the warnings move with it. A value outside 0–100 is refused rather than
stored, and anything under 1% is treated as 1% for the multiples.

**The pill behaves like the context alarm, not like the outage warning.** At 75%
of the week and above it stays up, because that's the stretch where every message
costs you something. Below that — a 50% crossing, or a day past its share — it
appears for twenty seconds, flashes, and gets out of the way. It's an indicator
only: it never takes a click, and it rides in the same stack as the outage and
context pills, between them, so an outage warning never moves out from under your
cursor when this one appears.

**One warning, not one per tab.** The decision is made in the background worker,
not in the page: every open claude.ai tab reports its reading, and the worker —
which owns the fired-state (`cum_warn`) — answers only the first one across a
threshold. Three tabs crossing 90% together produce one notification. A tab that
opens onto an already-crossed threshold is told nothing: the warning was given
when it happened.

**Re-arming.** The weekly marks re-arm when the weekly window rolls — either
because the reset time changed, or because the meter itself has fallen well below
a mark it had crossed, which is a window that rolled without our having read its
new reset yet. The daily one re-arms on the date, which is what "every time I
cross my daily share" means: at minimum once a day, however the week is going.

## Outage detection

The background worker polls
[`status.claude.com/api/v2/summary.json`](https://status.claude.com/api) — an
Atlassian Statuspage, so the schema is the documented v2 one — every 5 minutes,
and every minute while something is wrong. The reading drives two things:

- **A status line in the pill's panel**, **always shown**: a coloured dot plus the status page's own wording — green
  `All Systems Operational` on a normal day, amber when degraded, red during an
  outage, blue for maintenance, grey when the check itself couldn't complete.
  Green is reserved for a check that came back clean, never one that failed, so
  the row can't quietly imply all-clear. Click it to open the status page. The
  popup mirrors it.
- **A warning pill** above the meter, showing what's affected (`Claude.ai major
  outage`, `Elevated errors on message send`) and linking to the status page.
  Unlike the panel row this appears *only* while Claude is actually degraded or
  down — the panel is where you deliberately went to look, the pill is what
  interrupts you.
- **Scheduled sends wait.** A job whose trigger fires during an outage goes to
  **Waiting** instead of running, and sends itself once Claude recovers (within a
  minute of it clearing). Nothing is lost — the files and prompt stay queued.

Two calls decide what counts:

**Whose outage is it.** The page's blended `status.indicator` covers surfaces this
extension never touches — Bedrock, Vertex, the developer console — so relevance
is judged per component. A Bedrock-only outage neither warns nor holds. The page
indicator is trusted only when our own components look clean *and* nothing
excluded explains it, so a schema change can never read as "all clear".
`api.anthropic.com` is deliberately **not** excluded: claude.ai rides the same
serving layer, and waiting through a model outage is the recoverable mistake.

**Warn vs hold.** *Degraded performance* and low-impact incidents **warn only** —
Claude still answers, so blocking a send would cost more than it saves. *Partial
outage*, *major outage* and *under maintenance* **hold**, because a send driven
through the real UI has nothing to fall back on.

**Which models is it.** Plenty of outages are one model — "Elevated errors for
Claude Opus 4.5" — and a run on a different one has nothing to wait for. The
status page has no component per model (its components are *surfaces*: Claude.ai,
Claude Code, api.anthropic.com), so the models are read out of what the incidents
**say**: their titles and their updates, matching `Opus`/`Sonnet`/`Haiku`/`Fable`
with or without a version, in prose (`Opus 4.5`) or as an api id
(`claude-opus-4-5`).

The narrowing only ever *releases* a hold, and only on a positive statement:

- If **any** blocking incident names no model, the outage is about everything and
  every run waits, exactly as before. That's also what a bare component outage
  (`Claude.ai: major outage`) means — a surface going red is *how* a model
  incident shows, so it is never read as "model-specific".
- A family named without a version (`Sonnet is degraded`) covers every version of
  it.
- A run whose model can't be established waits. The failure mode of this parser
  is a run that waits when it needn't, never one that sends into an outage.

The model a run is compared against is the **step's** model, or failing that the
**chat's**, or failing that **the model your account is normally on** — a
workflow that names no model isn't using "no model", it's using whatever
claude.ai is set to. That default is `Opus 5`, editable in the popup under the
outage toggles.

And the escape hatches, because a queued send that never leaves is its own
failure:

- **Keep going during a claude.ai outage** — a per-workflow switch (off by
  default), inherited by its runs and editable on a run of its own. Ticked, that
  run never waits one out.
- **Go anyway** appears on a run that is already **Waiting**: the answer to "this
  outage doesn't touch what I'm doing". The answer is about the outage, not the
  run, so it covers **every** run: the one you pressed it on and any other
  waiting run carry on immediately, and a separate run started later goes too.
  None of them asks again for **the rest of that outage** — every later step
  goes while the same incident is open, even if it gets worse. Scheduled sends
  are not covered; they still wait. It is not the switch above: it
  remembers what was wrong when you pressed it (the open incidents and
  maintenances, and the broken components), and the run waits again if
  anything **new** joins them, or once the status page reads clear and a later
  outage begins. A status page that can't be read neither spends nor renews
  it.

- After **6 hours** of waiting a job sends anyway, with a note saying how long it
  waited and why.
- **Run now** (Options) always overrides the wait.
- A status page we *can't reach* holds nothing — the reading degrades to
  `unknown` and the send goes out. A remembered outage does survive up to 15
  minutes of failed polls, so one blip can't release a hold prematurely.
- Both behaviours have popup toggles (on by default).

The parsing and the gate live in `src/status.js` (no DOM/chrome deps) and are
unit-tested in `test/status.test.js`.

### A note on precision

The rate-limit windows come back as **whole-number percentages** (the server
rounds them — there are no `anthropic-ratelimit-*` headers on these calls to
derive anything finer).

### Context is a Code figure

The context meter appears on **Claude Code only**.

There, claude.ai computes the number itself and puts it in its own usage menu,
so what the meter shows is a **real token count** read out of the page — worth
having, and the reason the scraping below exists at all.

On a Home chat there is no such number anywhere: the web app exposes no token
count in its API and draws none in its UI. The only thing that could be shown is
our own count of characters divided by four — which can't see the system prompt,
the tools, or what an attachment actually costs. Drawn as a meter with a
percentage under it, an estimate like that gets read as a measurement. A figure
that looks precise and isn't is worse than no figure, so a chat has neither the
context row in the panel nor the context alarm pill.

The estimate is still *made*. It's a parse of a payload the page fetches anyway,
and it's what teaches the model weights behind [Daily
Usage](#what-a-run-costs)'s split. It simply isn't shown to you as though it
were the context window.

**Estimate decimals (experimental, opt-in).** With the toggle on, the session
meter adds an estimated tenths place (`48.3%`). Since usage only climbs within a
fixed window, it learns "tokens per 1%" from the integer jumps it sees, then
divides the tokens consumed since the last jump by that rate. It always snaps to
the authoritative server integer and caps the fraction below the next whole
number, so it only ever affects the tenths place. It's an estimate — the
per-turn cost is itself the text-length estimate (claude.ai exposes no token
counts — see [Context is a Code figure](#context-is-a-code-figure)), it can't
see usage from other tabs/devices/the API, and the per-model
weighting isn't documented — which is why it's off by default and labelled
experimental. The calibration lives in `src/estimate.js` and is unit-tested.

## How it reads usage

Claude.ai does not expose a documented "usage" API, so the extension observes
(and replays) the network the web app already uses. A page-context script
(`src/inject.js`) wraps `fetch`/`XMLHttpRequest`, and for `/api/` requests it
scans response **headers** (`anthropic-ratelimit-*`, `retry-after`) and
**JSON/SSE bodies** for anything shaped like a limit, a remaining/used count,
or a reset timestamp (`src/harvest.js`). Findings are forwarded to the content
script, persisted in `chrome.storage.local`, and rendered.

The confirmed source is the same endpoint the Usage page itself loads:

```
GET /api/organizations/{org_uuid}/usage
→ { five_hour: { utilization: 48, resets_at: "…" },   // the "session"
    seven_day: { utilization: 43, resets_at: "…" },   // the weekly window
    limits: [ { kind, percent, resets_at, is_active } … ], spend: {…} }
```

`utilization`/`percent` are **0–100 percentages**, so the meter is percent-based:
the ring and the "Session · 5 hr" row track `five_hour`, and the panel also
shows the `seven_day` weekly window. `src/harvest.js` parses this shape
directly (`parseClaudeUsage`) and falls back to the generic header/SSE scanner
for anything else.

To avoid an empty "no data" state, the extension establishes a **baseline**
three ways, in order of preference:

1. **Discovery (primary).** On load it reads `/api/organizations` (and
   `/api/bootstrap`) to find your org uuid and fetches
   `/api/organizations/{uuid}/usage` directly — so the meter populates on its
   own, no interaction required.
2. **Self-learning.** Any usage URL the app itself calls is remembered and
   re-fetched on later loads and every 5 minutes, keeping the baseline fresh.
3. **Manual pin (optional).** Paste the exact usage request URL into the
   toolbar popup to override discovery.

The **context figure on Claude Code** is read out of claude.ai's own usage panel
— the web app tokenizes client-side and publishes the result nowhere else. A
**chat's** context is only ever estimated from the conversation payload
(`GET /api/organizations/{uuid}/chat_conversations/{uuid}?…`), which carries each
message's text but no token counts, so it approximates tokens as characters ÷ 4;
that estimate feeds the model weights and is [not shown as a
meter](#context-is-a-code-figure). The **extra-usage** line, when enabled, reads
`/api/organizations/{uuid}/overage_spend_limit` (credit amounts are minor units,
so `3000` → `$30.00`).

> Note: this is a best-effort reader. If Anthropic changes their response
> shape, the broad harvesting heuristics in `src/harvest.js` are easy to adjust
> and are covered by the test suite.

## Development / tests

```bash
npm test        # unit tests for the usage-parsing heuristics (src/harvest.js)
npm run icons   # regenerate the PNG icons
```

The parsing logic lives in `src/harvest.js` (no DOM/chrome deps) so it can be
unit-tested directly under Node. `test/harvest.test.js` covers Anthropic-style
rate-limit headers, SSE `resets_at` payloads, and the false-positive guards
(e.g. `max_tokens` and `input_tokens` must **not** be read as session quota).

## Install (developer / unpacked)

1. Clone or download this repository.
2. Open `chrome://extensions` in Chrome (or any Chromium browser).
3. Toggle **Developer mode** on (top-right).
4. Click **Load unpacked** and select this folder.
5. Open [claude.ai](https://claude.ai) — the meter appears in the bottom-right
   corner and populates within a few seconds.

## Project layout

```
manifest.json          MV3 manifest
src/harvest.js         Pure usage-parsing logic (shared by ext + tests)
src/estimate.js        Pure tenths-place calibrator (shared by ext + tests)
src/status.js          Pure status.claude.com model + the scheduled-send gate
src/usagewarn.js       Daily-share + weekly-milestone warnings (pure)
src/split.js           Chat vs Cowork vs Code attribution, incl. gaps (pure)
src/daily.js           Per-day attribution of weekly-limit usage (pure)
src/weeks.js           One record per weekly window, by plan: peak, session rate, plan comparison (pure)
src/titles.js          A conversation's name, numbered where an earlier one has it (pure)
src/jobstore.js        Pure scheduled-send job model
src/workflow.js        Pure multi-chat workflow model, run state + pre-built
src/wfexport.js        Workflow export/import bundles: what travels (pure)
src/diaglog.js         The diagnostics log: entries, scrubbing, export (pure)
src/diag-view.js       Options' Diagnostics card: show, copy, save, clear
src/dropdir.js         A dropped folder, taken apart: walk, skips, caps, case folders (pure)
src/cowork.js          Chat/Cowork surface + permission modes (pure)
src/inject.js          MAIN-world interceptor + proactive baseline fetch
src/content.js         ISOLATED-world UI + state + live countdown
src/content.css        Floating-button styles (light + dark)
src/composer.js        Drives claude.ai's CHAT composer DOM (+ shared mechanics)
src/cowork-composer.js Parallel Cowork send driver — Cowork's own evidence
src/scheduler-run.js   Sends a queued job through the composer
src/workflow-run.js    Runs one workflow step and reads Claude's reply
src/jobform.js         Shared scheduled-send form (options page + pill modal)
src/workflowform.js    Workflow editor (options page)
src/autodl.js          Which files a reply offers, and whether to save (pure)
src/autodownload.js    Clicks the download on a file Claude just produced
src/incognito.js       Incognito recovery records (pure)
src/incognito-watch.js Keeps a copy while an incognito chat is open
src/mdexport.js        A conversation as Markdown (pure)
src/headerslot.js      Finds the file/share cluster and puts our buttons in it
src/panelbar.js        Tray, console and card geometry on claude.ai's page (pure)
src/tray.js            The Save/Bookmark/Run tray, panels opening in line
src/dodge.js           Moving a floating control clear of claude.ai's own (pure)
src/dodge-run.js       Keeps the tray, meter and pills off claude.ai's buttons; hides them under its menus
src/save-chat.js       The Save button in claude.ai's header
src/upfiles.js         The files you uploaded: whose, where the bytes are, what's honest (pure)
src/up-files.js        The Files button and panel — downloads them again
src/folderup.js        A case folder into a new chat: what goes up, what it's called (pure)
src/folder-upload.js   The Upload folder button on a new conversation
src/pdfflag.js         A PDF or Word document uploads only on your say-so: which doors ask, and the words (pure)
src/pdf-confirm.js     The PDF question on screen, shared by every door that asks
src/replycopy.js       claude.ai's copy box: where it is, and what it wrote
src/tentative.js       The tentative ruling out of a reply (pure)
src/copy-ruling.js     The Copy-ruling button, beside claude.ai's own Copy
src/toc.js             Table-of-contents labelling (pure)
src/stamp.js           When each turn happened, and the gap between (pure)
src/stamps.js          Puts that time under every turn on the page
src/conv.js            The conversation payload, fetched once and shared
src/toc-panel.js       The floating table of contents itself
src/run-panel.js       The workflow's own contents — every step, every chat
src/xlsxread.js        Minimal .xlsx reader — enough for the pseudonym key (pure)
src/pseudo.js          Pseudonym key: parsing, translation, warnings, the send gate, guards, run hold, chat titles, case-number gate (pure)
src/keyfile.js         The loaded key WORKBOOK: base64, the bounded store, what the panel says about it (pure)
src/pseudo-view.js     Shows real names for the fakes — messages and chat titles — warns, holds the send, guards the key file
src/faking.js          The fakes toggle: its word, its colour, whether it may be pressed (pure)
src/coderepo.js        Which repo a Claude Code session is on: what counts as evidence (pure)
src/code-recents.js    The Repos toggle beside Recents, and the swap it makes
src/fake-toggle.js     That toggle in the composer row, to the right of Folder
src/popup.html/js/css  Toolbar popup (status + toggles + manual endpoint)
test/harvest.test.js   Unit tests for the parsing heuristics
test/estimate.test.js  Unit tests for the tenths-place calibrator
test/status.test.js    Unit tests for the status model + hold decisions
test/usagewarn.test.js Unit tests for the pace warnings + their re-arming
test/split.test.js     Unit tests for surface attribution and gap splitting
test/weeks.test.js     Unit tests for the weekly ledger, the plan tag and the comparison
test/titles.test.js    Unit tests for numbering a name an earlier conversation has
test/workflow.test.js  Unit tests for the workflow model + run transitions
test/toc.test.js       Unit tests for the table-of-contents labelling
test/stamp.test.js     Unit tests for turn times and the gaps between them
test/mdexport.test.js  Unit tests for the Markdown export
test/incognito.test.js Unit tests for incognito recovery + expiry
test/autocontinue.test.js  Unit tests for the button-label predicates
test/autodl.test.js    Unit tests for the auto-download ledger + ceilings
test/tentative.test.js Unit tests for the ruling's start and end boundaries
test/xlsxread.test.js  Unit tests for the .xlsx reader (zip + sheet XML)
test/pseudo.test.js    Unit tests for the pseudonym key logic
test/folderup.test.js  Unit tests for the case folder taken into a new chat
test/pdfflag.test.js   Unit tests for when a PDF or Word document is asked about, and what is said
test/upfiles.test.js   Unit tests for getting an uploaded file back
test/coderepo.test.js  Unit tests for the repo behind a Recents row (branch traps included)
icons/                 Generated PNG icons (16/48/128)
scripts/make_icons.py  Regenerates the icons with the Python stdlib only
scripts/dl-probe.js    Paste at the DevTools console: what a reply really holds
```

## Privacy

Everything runs locally in your browser. No data is sent anywhere; the only
storage used is `chrome.storage.local` on your machine. The extension requests
access to `claude.ai` and — for the outage check — `status.claude.com`, which is
a public, unauthenticated status page: the request carries nothing about you.

It also asks for `downloads`, used for one thing: reading the **names** of your
recent downloads so [catch-up](#catching-up-on-files-further-back) can skip a
file you already have. The worker strips the directory before the names ever
reach the page — where your files live is nothing to do with clicking a download
button — and nothing is written to the history, only read from it. Turn catch-up
off and it is never read at all.

## Regenerating icons

```bash
python3 scripts/make_icons.py
```
