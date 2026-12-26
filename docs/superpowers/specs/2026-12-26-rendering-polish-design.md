# Rendering polish (parity phase 5): design

Status: written 2026-12-26, approved by the owner 2026-12-26, built on `feat/rendering-polish`.

## Intent

A bot's reply on the phone should read as it does on the desktop. Today a table is flattened into lines of cells
joined by dots, a code block wraps its lines and can only be copied by selecting it by hand, a room's reply cannot be
copied at all, and the desktop's "Remember this" is missing. This phase closes those four gaps. It is phone only: the
computer needs no change.

## What exists today

- `src/lib/markdown.ts` turns a reply into a small tree (`Block`, `Inline`) with marked's tokenizer only.
  `src/components/Markdown.tsx` draws the tree as native text. Three places use it: a thread's finished reply
  (`src/app/thread.tsx`), a room's post (`src/app/rooms/[id].tsx`) and the live reply (`src/components/LiveView.tsx`).
- A table becomes one paragraph a row, its cells joined by ` · `.
- A code block is one `Text` that wraps. Nothing scrolls sideways.
- A thread's finished reply has a copy icon (Copy reply) that shows the toast "Copied.". A room's post has none.
- `src/lib/speech.ts` reads the same tree to make the words the phone says when the computer's narration is not used.
- The desktop (`src/gui/Markdown.jsx`, `copy.js`, `actions.js`, `app.jsx` in the parent repo):
  - a table scrolls sideways inside the message;
  - a code block has Copy under it; a block with no language, or one of `text`, `plaintext`, `txt`, `prompt`,
    `markdown`, `md`, wraps its lines, and any other keeps its lines and scrolls sideways;
  - Copy turns to "Copied" (or "Couldn't copy") for 1.5 s;
  - a reply that ended `done` and has text has Remember this: `POST /memory` with
    `{text: <the reply>, namespace: 'shared', tier: 'project', source: 'session:<session id>', entities: []}`, then the
    notice "Remembered in shared memory. It shows on the Knowledge page and in every recall." It asks nothing first.
    Rooms have no Remember this.
- `POST /memory` answers the fact, or 422 with `blocked at ingest: <reasons>` when the text holds a secret. The
  computer's own code notes that the write can take tens of seconds.
- `expo-clipboard` is already in the app and in the installed build. No new native module is needed.

## Goals

1. A table shows as a grid: a header row, rows, columns that line up, and the alignment the Markdown asked for. A
   table wider than the message scrolls sideways inside the message.
2. Real code keeps its lines and scrolls sideways. Prose in a code block (the desktop's rule above) wraps.
3. Every code block has Copy, which copies that block's text exactly.
4. A bot's post in a room has Copy reply, as a thread's reply has.
5. A thread's finished reply has Remember this, with the desktop's rule and the desktop's request body.
6. Copy says what happened in the same way everywhere on the phone.

## Non-goals

- Syntax colouring, line numbers, or copying a table.
- Remember this in a room, on a reply that was cut short, or for part of a reply.
- Any change on the computer.
- Phase 6's items (uploads on room posts, renames, push notifications).

## Anti-goals

- No WebView and no HTML renderer. A table's cells and a code block's text are untrusted like the rest of a reply:
  they go through the same `inline` rules (raw HTML as text, an image as its address, a link with its full address
  shown, only `http` and `https` opening).
- A very large table must not freeze the thread.
- Remember this must never leave the owner unsure whether something was stored without saying so.

## Approaches

**Tables.**

- A. A grid that scrolls sideways, each column's width worked out from the length of its text. One pass, no
  flicker while a reply streams, and the widths come from a pure function that can be tested. Columns are only
  roughly as wide as their text. **Picked.**
- B. Measure every cell on screen, then lay the grid out. Exact widths, but two passes, a visible jump, and the jump
  repeats on every redraw of a streaming reply.
- C. Each row as a small card of "Header: value" lines. Nothing scrolls sideways, but a ten-row table becomes a long
  list and rows can no longer be compared down a column.

A matches the desktop, which also scrolls a wide table inside the message.

**Remember this.**

- A. One tap, as on the desktop, and the button then stays off for that reply. A wrong tap is undone in Knowledge
  with Forget. **Picked.**
- B. A confirmation sheet first. Safer against a slip of the thumb, but slower than the desktop for an action that
  can be undone.

**Copy's feedback.** One small `CopyButton` whose own label turns to "Copied" for 1.5 s, used for a code block and
for Copy reply in a thread and in a room. The thread's toast for Copy reply goes. This is the desktop's behaviour and
keeps `Markdown` free of app state.

## Design

### Tables

- `Block` gains `{ type: 'table'; align: ('left' | 'center' | 'right')[]; head: Inline[][]; rows: Inline[][][] }`. A
  column with no alignment in the Markdown is `left`. Every row has exactly as many cells as the header: a short row
  is filled with empty cells and extra cells are dropped.
- Drawn as a horizontal `ScrollView` holding the header row and the rows. Cells use the reply's inline drawing, so
  bold, inline code and links work in a cell. The header is semibold with a heavier line under it; rows have a thin
  line between them. Text is 14 px and selectable.
- Widths come from `tableWidths(table)` in `src/lib/tableLayout.ts`: for each column, the longest shown text among
  its header and cells (what `plainOf` gives, plus a link's address when the address is shown after the text), as
  `chars * 8 + 24` px, held between 72 and 240. A cell whose text is wider than its column wraps inside it.
- When the columns together are narrower than the message, they grow in proportion to their widths to fill it, so a
  small table is not a narrow strip on the left.
- At most the first 100 rows are drawn. Under a longer table a muted line says "<n> more rows are not shown. Copy the
  reply to see them all." (singular: "1 more row is not shown."). This is my call, to keep a very large table from
  freezing the thread.
- At most the first 20 columns are drawn. Under the rows line a muted line says "<n> more columns are not shown. Copy
  the reply to see them all." (singular: "1 more column is not shown. Copy the reply to see them all."). This was added
  during the build, because rows alone did not bound a table.
- A table can sit inside a list item or a quote, as any block can.
- Speech: a table says "a table", as a code block says "a code block".

### Code blocks

- `isProse(lang)` in `src/lib/markdown.ts`, the desktop's rule: true for no language and for `text`, `plaintext`,
  `txt`, `prompt`, `markdown`, `md`, any case.
- Prose wraps, as every block does today. Any other block keeps its lines inside a horizontal `ScrollView`.
- The block is one box: a bar on top with the language's name on the left (nothing when there is none) and Copy on
  the right, then the text. The bar is my call: the desktop puts Copy under the block, but on a phone a long block
  would push it off screen.
- Copy copies the block's text exactly as marked gives it, with no fence and no language line.
- A `question-form` block that does not parse stays a code block, as now. Inline code does not change.

### CopyButton

- `src/components/CopyButton.tsx`: `{ text, label, compact? }`. `compact` shows the icon alone with `label` as its
  accessibility label (the thread's and the room's Copy reply); otherwise icon and label (a code block's Copy).
- After a press it shows a checkmark and "Copied" for 1.5 s, or "Couldn't copy" when the clipboard refuses or throws,
  then goes back. In `compact` form the word shows beside the icon for that time.
- A thread's Copy reply shows on the replies it does today (`done` and cut short, with text). A room's Copy reply
  shows on every bot post that has text and copies the text as shown (after `postText`).

### Remember this

- Where: a thread's exchange with `outcome === 'done'`, reply text and a session id. Not while it is live.
- The button sits in the reply's action row beside Copy reply: a sparkle icon and "Remember this".
- A press sends `POST /memory` with the desktop's body, through `load`, with a 60 s limit. While it is out the button
  reads "Remembering…" and is off.
- Success: the toast "Remembered. It shows in Knowledge." and the button reads "Remembered" and stays off until the
  thread screen closes. Nothing is kept across screens: a reply remembered earlier offers the button again, as the
  desktop does.
- Failure puts a line under that reply's action row, and the button is offered again:
  - 422 whose detail starts `blocked at ingest`: "Not remembered: it looks like it holds a secret."
  - any other refusal that has a sentence: the computer's sentence as it comes;
  - a refusal with no sentence, or any other error: "That did not work. Check Knowledge before trying again."
  - no answer (`Unreachable`, which the one client throws both when the computer can't be reached and when the 60 s
    run out, so the phone cannot tell whether the write landed): "Your computer did not answer. Check Knowledge
    before trying again."
  - signed out: nothing of its own; the app's Signed out screen takes over, as for every request.
- A computer error (status 500 or more) always says "That did not work. Check Knowledge before trying again.", even
  when it has a sentence.
- A failure that arrives after the thread screen closed shows its line as a toast.
- The state per session id (`idle`, `busy`, `done`, or a line) and the line for each failure live in
  `src/lib/remember.ts`, with the request body (`rememberBody`), so they are tested without a phone. The thread
  screen holds the state.
- Knowledge already says "Remembered" for such a fact (`originOf`), so it needs no change.

## Constraints

- The rules in `AGENTS.md` hold: bot replies are untrusted; every request goes through the one client; logic that
  needs no phone goes in `src/lib` with a test; React Compiler's lint rules; colours and spacing from the theme; icons
  through `<Icon>` (`copy`, `checkmark` and `sparkle` are already generated).
- `npm run typecheck`, `npm run lint` and `npm test` pass.
- `AGENTS.md` is updated: what the app does, the layout table, the route list (`/memory` POST), and what has not
  been seen on a phone.

## Left to the builder

- The exact paddings, line colours and the bar's height, from the theme's tokens.
- How the grow-to-fill is done (flex grow on the cells, or widths scaled from the measured message width).
- Whether the table's drawing lives in `Markdown.tsx` or a file of its own.
