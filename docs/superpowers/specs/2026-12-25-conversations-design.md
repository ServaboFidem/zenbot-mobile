# Conversations: new, switch and recent (parity phase 2)

Date: 2026-12-25. Status: approved by the owner, 2026-12-25.

## Why

On the desktop a bot has many conversations: a picker at the top of the chat starts a new one or goes back to an
older one, and the Conversations page lists the newest across every bot. On the phone a bot has one thread: whatever
the computer calls that bot's current conversation. The owner cannot start afresh, cannot go back to yesterday's, and
cannot see what they talked about last without opening each bot.

This is the second of five phases (chat core, conversations, attachments, rooms, rendering). It also clears the four
faults phase 1 left behind, because they sit in the code this phase reworks (how a conversation is read and shown).

## How it works today

- The computer keeps, for each bot, a list of conversations and one **current** conversation. The current one is
  shared: the desktop and the phone see the same one. A task sent with no `conversation_id` goes to it.
- `GET /bots/{id}/conversations` answers `{current, conversations: [brief]}`, newest first. A brief is
  `{id, title, created_at, updated_at, exchanges}` (`exchanges` is a count). A conversation's title is made by the
  computer from its first message; an empty one has none.
- `POST /bots/{id}/conversations` starts an empty conversation, makes it current and answers its brief (201).
- `POST /bots/{id}/conversations/{conv}/current` makes one current and answers the whole conversation (404
  `no such conversation` when it is not that bot's).
- `GET /conversations?limit=N` (1 to 50) answers `{conversations: [brief + owner]}`: the newest one-to-one
  conversations that have at least one message, across every bot.
- `POST /bots/{id}/tasks` takes an optional `conversation_id`. With one, the task goes there and the current
  conversation is left as it was.
- `GET /sessions` names each session's `conversation_id`.
- ZenBot's `/orchestrate` takes no conversation: a message it hands to a room or another bot is noted in ZenBot's
  current conversation.
- On the phone, `ChatProvider.open(botId)` reads the list and then the current conversation, and keeps one record a
  bot. The thread shows a followed session's live state on its exchange when that exchange is in the record, and
  otherwise shows the bot's newest followed session at the end, whatever conversation that session belongs to.

## Goals

1. From a thread, start a new conversation with that bot.
2. From a thread, go back to any earlier conversation with that bot.
3. On the Chat tab, see the newest conversations across all bots and open one.
4. A reply being made shows only in the conversation it belongs to, and the owner can tell when a bot is working in
   another one.
5. Fix the four faults phase 1 left (section 5).

## Non-goals

- Renaming, deleting or searching conversations. The computer has no routes for them, and the desktop cannot either.
- Attachments (phase 3), rooms (phase 4), rendering (phase 5).
- Any change to the harness. That includes the cost of `GET /sessions` noted in `AGENTS.md`: its cure is on the
  computer and is a separate change there.
- New dependencies or native changes. This phase needs no new native build.

## Anti-goals

- A message landing in a conversation other than the one on screen.
- A pile of empty conversations made by pressing New more than once.
- The thread jumping to another conversation while the owner is reading, except when a task has just been found
  running on the computer.

## Constraints

- The rules in `AGENTS.md` hold: every request through `makeClient`; every POST with a JSON body (`{}` when empty);
  the harness's refusal sentences shown as they come; titles are untrusted plain text; no `setState` in an effect to
  reset state; logic that needs no phone goes in `src/lib/` with a test beside it.
- The current conversation is one value shared with the desktop. Whatever the phone does to it, the desktop sees.

## Approaches

**A. Follow the computer's current conversation, as the desktop does (chosen, with one addition).** Picking a
conversation on the phone makes it current on the computer (`POST .../current`); New uses `POST
/bots/{id}/conversations`. The phone and the desktop stay on the same conversation, ZenBot's hand-off notes land where
the owner is looking, and every route exists. The addition: before a send the phone checks that the conversation on
screen is still the current one and makes it so if not, and sends the task with that `conversation_id`, so a message
cannot land elsewhere if the desktop changed the current one a moment before.

**B. The phone keeps its own place and never touches the computer's current conversation.** The phone would read any
conversation by id and send with `conversation_id`. Rejected: there is no way to start a new conversation without
making it current, ZenBot's hand-off notes would land in a conversation the phone is not showing, and the desktop and
phone would drift apart for no gain to a single owner.

**C. A Conversations screen of its own, as a new tab or under More.** Rejected for now: the desktop's page is five
rows on its Conversations page, and the Chat tab is where the owner already looks. A section there is enough.

## Design

### 1. Which conversation a thread shows

One rule: **the phone shows a bot's current conversation, and makes current whatever the owner chooses.** The
provider keeps, a bot, the list last read (`lists[botId]`) and the conversation shown (`conversations[botId]`, as
now). The shown conversation changes in two ways only:

| When | What is shown |
| --- | --- |
| A thread or the Chat tab comes into view, or a task for the bot is found running on the computer (`open(botId)`) | The computer's current conversation |
| The owner picks one or starts a new one (`switchTo`) | That one, made current on the computer first |

Between those, the phone reads the shown conversation again by its id (after a send, and when a followed session of
it ends), so nothing else moves it.

**A send keeps the two in step.** The desktop may have changed the current conversation since the phone last read
it. So before a message goes, the phone reads the bot's list (`GET /bots/{id}/conversations`, briefs only); when the
current one is not the one shown, it makes the shown one current (`POST .../current`) and then sends. The owner's
message therefore always lands in the conversation on screen, ZenBot's hand-off notes land there too, and the next
time the thread comes into view it is still there. Every task also carries the shown conversation's id as
`conversation_id`. With none shown (a bot never messaged, or its conversation not read yet) both are left out: the
computer uses the current conversation, or starts one, and the phone then reads the current one.

**Reads never cross.** A bot's reads run one at a time (`oneAtATime`, as the sessions read does): a call made during
a read gets the answer of one more read begun after it, so an old answer never lands over a new one, and a caller
that waits for "the conversation, read again" always gets one read after it asked. A read by id is kept only when
that id is still the shown one when it lands. `open(botId)` does nothing while a switch for that bot is on its way,
as on the desktop.

A message to ZenBot still goes through `/orchestrate` first. When that answers `task`, the phone's own POST carries
the id. When it answers `room` or `studio`, the computer notes the hand-off in ZenBot's current conversation, which
the step above has made the shown one.

### 2. The picker in a thread

The thread's header gains one button, **Conversations** (the Fluent `chat_multiple` icon), left of the speaker. It
shows a small dot when the bot is working in a conversation other than the shown one. The line under the bot's name
reads, in order: the live status when a reply is being made here; else the shown conversation's title; else the
bot's role (as now).

```
 ‹  (R) Researcher                    [⧉•] [🔊]
        Trip to Lisbon
```

The button opens a bottom sheet (the existing `ChoiceSheet`, as Rooms uses):

```
 Conversations
 ─────────────────────────────────────
 New conversation
 Same bot, nothing said yet
 ─────────────────────────────────────
 Trip to Lisbon                      ✓
 12 messages · today 9:40 AM
 ─────────────────────────────────────
 Tax questions
 3 messages · Dec 3 · Replying…
 ─────────────────────────────────────
 New conversation
 No messages yet · Dec 1
```

- Rows are the computer's list, newest first, each with its title (or "New conversation" when it has none), how many
  messages, and when it was last used: a time today, else a short date (the desktop's `conversationWhen`, with the
  phone's clock format). A row whose conversation has a followed session adds that session's status word
  (`statusOf`). The shown one is ticked; tapping it closes the sheet.
- **New conversation** is off when the shown conversation has no messages: it already is a new one.
- Picking a row or New closes the sheet and switches. While the switch is on its way the thread shows "Opening…" in
  place of the exchanges, and Send and the button are off. If the computer refuses or cannot be reached, the thread
  says "That conversation could not be opened." (the Rooms screen's words) and shows the conversation it showed
  before, which the phone has kept.
- The button is off while a message is being sent to this bot and while the computer cannot be reached.
- The list is read when the thread comes into view and again each time the sheet opens.
- A switch keeps the draft in the box, clears the bot's error, notice and refusal lines, and puts the thread at its
  end.

A task that is running is not stopped by a switch. It goes on in its own conversation, the strip over the tabs still
names it, and the dot and the sheet's row show where it is.

### 3. What shows live, and where

`Running` gains `conversationId`: from `conversation_id` for a session found on the computer, and from the id the
phone sent for one sent here. It is empty only for a message sent with no conversation shown; the phone then reads
the sessions at once, and that list fills it in. Until it does, such a session counts as belonging to the shown
conversation.

In a thread, "the reply being made", Stop, the busy state and the status line all mean the newest followed session
**in the shown conversation** (`runningIn(map, botId, conversationId)`), not the bot's newest anywhere. The block at
the end of the thread for a session whose exchange is not in the record yet follows the same rule.

When a followed session ends, the phone reads **that session's** conversation by id: the reply listeners are told
from it, and it is kept on screen only when it is the shown one. The session leaves the running map once that read
has landed, as now, so the thread never shows neither the live reply nor the finished one.

The working strip, and Home's running sessions, open the chat **at the session's conversation**: when the session
has a conversation, belongs to a bot the phone offers a chat with, and that conversation is not the one shown for
the bot, the phone switches to it first (which makes it current on the computer, as picking it would). The bot is
the session's `conversation_owner` when it has one, else its `bot_id`, as in phase 1. Any other session on Home
(a routine's run, a studio or closed bot's task) opens what it opens today.

Reading aloud keeps its rule (only replies to messages sent from this phone, while that chat is on screen) and gains
one condition: the reply's conversation is the one shown.

### 4. Recent conversations on the Chat tab

Under the bots, a section **Recent** lists the newest 10 conversations across bots (`GET /conversations?limit=10`;
the desktop shows 5, a phone scrolls). Each row: the bot's tile, the title, and "Researcher · 12 messages · today
9:40 AM" (the desktop's `recentConversationMeta`). A row of a bot the phone does not offer a chat with (`chattable`)
is left out. Tapping a row switches that bot to that conversation and opens its thread. The list is read with the
rest of the tab (on focus and pull to refresh), is kept in the cache for a cold start, and shows nothing when empty.
Rows do nothing while the computer cannot be reached.

The ZenBot card and the bot rows open the bot's current conversation, as now.

### 5. The four faults from phase 1

- **A refusal on an older exchange vanished when a newer session of the bot ended.** The refusal is kept with the
  session it was about (`{sessionId, line}`) and shows under that session's exchange (or under its live block while
  the exchange is not in the record yet), not under the thread. The exchange stays in the conversation after the
  session ends, so the line stays too. It goes when the owner presses another button, sends, switches conversation
  or leaves.
- **Two reads of one bot's conversation could land out of order and leave a stale "Working…".** Fixed by section 1:
  a bot's reads run one at a time.
- **"Lost touch" showed in every thread.** The provider's error and notice are kept a bot (`errorFor(botId)`,
  `noticeFor(botId)`); a thread shows only its own.
- **A halted task could show the wrong buttons for one round trip.** A `pause` event does not say whether the
  supervisor halted the task. `Live.paused.halted` becomes `boolean | null`: an event sets `null` (not known yet),
  only the sessions list sets `true` or `false`, and the paused card shows the reason with no buttons until it is
  known. The list is already read on every pause event, a replayed one included, so the wait is one round trip.

## Where the code goes

| File | Change |
| --- | --- |
| `src/lib/conversations.ts` (new) | The brief and list types; a conversation's title, when and row lines; the picker's rows; the Recent rows; whether a send must make the shown one current first; whether New is offered; the chat a session opens |
| `src/lib/sessions.ts` | `Running.conversationId`; `runningIn`; `elsewhere` (a bot's followed sessions outside a conversation); the strip's target conversation; the refusal by session; `settle` fills the conversation and the halt |
| `src/lib/chat.ts` | `paused.halted: boolean \| null`; `Conversation.title` |
| `src/state/chat.tsx` | `lists`, `recent`, `switching`, `switchTo`, `loadRecent`, `errorFor`, `noticeFor`, `openChat`; a bot's reads one at a time and by id; the check before a send; sends with `conversation_id` |
| `src/app/thread.tsx` | The button, the sheet, the title line, "Opening…", live by conversation, the refusal under its exchange |
| `src/app/(tabs)/chat.tsx` | The Recent section |
| `src/app/(tabs)/index.tsx`, `src/components/overlays.tsx` | Open a chat at the session's conversation |
| `src/state/speech.tsx` | The shown-conversation condition |
| `scripts/build-icons.mjs`, `src/lib/icon-paths.ts` | The `chat_multiple` icon |
| `AGENTS.md` | What Chat does, the routes used, "Not verified yet" |

New routes used: `POST /bots/{id}/conversations`, `POST /bots/{id}/conversations/{conv}/current`,
`GET /conversations?limit=10`.

## Testing

- Unit tests beside each `src/lib/` module: the rows and lines, the check before a send, the chat a session opens,
  `runningIn`, `elsewhere`, the strip's target, the refusal by session, the unknown halt.
- `npm run typecheck`, `npm run lint` and `npm test` pass.
- No component tests, as before. The screens are checked by hand on the owner's phone against the real computer,
  and what was and was not seen goes in `AGENTS.md` under "Not verified yet": start a new conversation and send in
  it; go back to an older one and send in it; the desktop showing the same conversation after each; a reply running
  in one conversation while another is shown (the dot, the row, the strip opening the right one); a task started on
  the desktop in a new conversation moving the open thread; a message sent from the phone after the desktop moved to
  another conversation landing in the one on screen, with the desktop brought back to it; a Recent row opening the right thread; New being off on
  an empty conversation; a switch while the computer cannot be reached; a paused card with no buttons until the list
  is read.

## Left to the builder

- The look of the dot, the "Opening…" line and the Recent rows, within `theme.ts` and the existing pieces.
- Whether the provider's conversation bookkeeping stays in `state/chat.tsx` or moves to a small hook.
- The exact shape of internal helpers not named above.

## Calls I made (the owner has not ruled on these)

- Picking a conversation on the phone makes it current on the computer, so the desktop moves too (approach A).
- Opening a thread shows the computer's current conversation, not the one the phone showed last.
- A send from the phone makes the conversation on screen current again if the desktop had moved on, so the desktop
  follows the phone's last message.
- A task found running on the computer moves that bot's thread to the computer's current conversation (in practice
  the task's own), as in phase 1.
- "N messages" counts every exchange, as the desktop's does, including a hand-off note.
- Opening a chat from the strip or Home switches that bot to the running task's conversation.
- New conversation is off while the shown one is empty.
- Ten rows in Recent, on the Chat tab, not a screen of its own.
- No buttons on a paused card until the computer says whether it was halted.
- No harness change in this phase; the `/sessions` cost stays as documented.
