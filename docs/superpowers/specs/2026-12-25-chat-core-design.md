# Chat core: live replies, every running task, paused tasks (parity phase 1)

Date: 2026-12-25. Status: awaiting the owner's approval.

## Why

The phone's chat has fallen behind the desktop's. This is the first of five phases that close the gap for chat and
rooms (the design studio stays on the computer). It goes first because the later phases (conversations, attachments,
rooms) all build on the same thing: the phone following a task's session properly.

Today, on the phone:

- A reply appears a whole step at a time. The computer sends the words as they are written (`token` frames on
  `GET /sessions/{id}/events`) and the phone drops them (`src/lib/chat.ts` `fold` has no case for them).
- Only one task is followed at a time. Sending to a second bot cuts the first one's stream
  (`src/state/chat.tsx` `follow` calls `stopStream.current?.()`); the first task keeps running on the computer, unseen.
- A task the phone did not start is never followed. Open a chat whose reply is being made on the desktop and it
  shows a still "Working…" with no Stop and no updates.
- A paused task (the provider dropped, or the supervisor halted a bot going in circles) looks like "Replying…"
  forever. The phone has no Resume, Retry or "Give me your best answer".
- A reply that was cut short shows as an ordinary reply, without the computer's note on why it stopped.

## Goals

1. Reply text appears as it is written, like the desktop.
2. Every running one-to-one task is followed, whoever started it and however many there are.
3. A paused task says why and offers the desktop's actions.
4. A finished exchange shows the same outcome information as the desktop: cut short and why, stopped or interrupted
   with no reply, the summary-context notice, set aside.
5. Fix the bugs found on the way (listed under "Fixes").

## Non-goals

- Starting, switching or listing conversations (phase 2).
- Sending or opening attachments (phase 3).
- Anything in rooms, including following a room turn's session (phase 4). Sessions with a `room_id` are left alone.
- Tool output, tokens and cost per step (the desktop's Activity panel), "Remember this", the change-of-goal check,
  Markdown improvements (phase 5 or later).
- Any change to the harness. Every route used here exists at open-zenbot v1.0.1.
- Background work or push notifications. Following happens only while the app is open.

## Anti-goals

- Showing text the bot did not end up saying. Words streamed before a pause, a retry or a dropped connection are
  thrown away, as on the desktop.
- Reading aloud a reply to a message sent from the computer. Speech stays as it is: only replies to messages sent
  from this phone.
- A heavy load on the computer. The one new repeated read is `GET /sessions` every 10 s while a thread is on
  screen (the desktop reads it on events instead; the phone already reads approvals every 4 s).

## Constraints

- The rules in `AGENTS.md` hold: every request through `makeClient`; every POST with a JSON body (`{}` when empty);
  the harness's refusal sentences shown as they come; bot text untrusted (no WebView, no HTML, no remote images);
  no `setState` in an effect to reset state; logic that needs no phone goes in `src/lib/` with a test beside it.
- No new dependencies and no native changes, so this phase needs no new native build.
- The stream replays the session's stored events on every connection, but never replays `token` frames, and
  `token` and `end` frames carry no `id`.
- A session lives in the computer's memory only. After the computer restarts, `/sessions/{id}/events` answers 404
  and the conversation's exchange says `interrupted`.

## Approaches

**A. One event stream per running session, state kept as a map (chosen).** `ChatProvider` holds every followed
session by id. Each has its own `followSession` stream. A light read of `GET /sessions` finds tasks the phone is not
following yet. All the rules (what to follow, what a paused task offers, what the strip says) are pure functions in
`src/lib/`. It gives word-by-word text, and it is the smallest change to code that already works.

**B. Poll the ledger, as the desktop does for a room's activity** (`GET /ledger?session_id=`). One code path for
chat and rooms, and no long-lived connections. Rejected: the ledger has no `token` entries, so it cannot meet goal 1.

**C. One stream for everything.** Rejected: the harness has no such route, and this phase changes nothing on the
computer.

## Design

### 1. Text as it is written

`Live` (in `src/lib/chat.ts`) gains `stream: string`, the words of the step being written. `fold` changes:

| Event | Effect |
| --- | --- |
| `token` (`{kind:'token', text}`) | append `text` to `stream` |
| `turn` with role `assistant` | clear `stream`; set `text` to its content when the content is not blank (as now) |
| `pause` | clear `stream`; record the pause (section 3) |
| `resume` | clear the pause |
| `reopen` (made by the phone, below) | clear `stream` |

The thread shows `stream` when it is not empty, else `text`. So while a step is being written its words grow on
screen; when the step ends, the whole text from its `turn` replaces them.

`followSession` (in `src/lib/sse.ts`) reports `{kind: 'reopen'}` each time it opens a connection after the first,
before any event from it. The words streamed before the drop cannot be had again, so they are cleared rather than
left half-written. A frame with no `id` is always passed on (already the case).

Each token would otherwise re-render the Markdown. The provider gathers a session's tokens and applies them at most
every 80 ms, and applies anything gathered before any other event of that session, so order is kept. This is a small
pure helper (`src/lib/batch.ts`) tested with fake timers.

### 2. Following every running task

`ChatProvider` keeps `running: Record<sessionId, Running>` in place of the single `running`, and one stream per
entry. `Running` is `{ sessionId, botId, text, live, startedAt }`. The provider also keeps the ids of the sessions this
phone sent, however they came to be followed (a list can name one before its own POST answers).

A session starts being followed in two ways:

- **Sent from this phone** (`startTask`): as now, and its id is kept as sent from here.
- **Found on the computer** (`syncSessions`): reads `GET /sessions` and follows each session that
  - is active (`running`, `waiting_approval` or `paused`),
  - has no `room_id`,
  - has a `conversation_id` (a routine's run has none, and has no chat to show in),
  - belongs to a bot the phone offers a chat with (`chattable`: not a studio or closed bot),
  - is not followed yet and has not ended while this read was on its way,

  with `text` from the session's `task`, and reads its bot's conversation again. A session's bot is `conversation_owner` when it
  has one, else `bot_id`, so a task ZenBot's chat handed to a helper still shows in ZenBot's chat.

A session joined part-way through a step shows that step's words from where the phone joined, as the desktop does;
the whole text replaces them when the step ends.

`syncSessions` runs when a thread or the Chat tab comes into view, when Home reads its sessions (Home uses the same
read instead of its own), when the app comes back to the foreground, when a followed session pauses, and every 10 s
while a thread is on screen. The timer is the phone's own: the desktop has none, because it sees every task start.
Without it a task started on the computer would not show on an open thread until the owner left and came back.

When a session ends (`end`, or the stream gives up), its bot's conversation is read again and the entry is removed,
as now. `onReplyFinished` says whether the session is one this phone sent, from the ids the provider keeps, so speech
is unchanged.

If a stream gives up because the computer cannot be reached, the entry is removed and the existing "Lost touch"
line shows. The next `syncSessions` that reaches the computer follows the session again if it is still going. The
same path covers coming back from the background, where Android has cut the connection.

Each exchange in the thread shows its own session's live state while that is followed. Stop in the composer acts on the
bot's newest followed session, not on "the" running one.

`ChatValue` changes: `running` becomes the map; `runningFor(botId): Running | null` and `syncSessions()` are added;
`stop(sessionId)`, and `resume`, `retry`, `wrapUp` (section 3) take a session id.

### 3. Paused tasks

On a `pause` event the live state records `paused: { reason }`. The event does not say whether the supervisor
halted the task, so the provider then runs `syncSessions`, whose list carries `halted` and `pause_reason` for every
session; it sets them on the sessions already followed and on any it finds paused. (`GET /sessions/{id}` would also
answer it, but returns every message of the task.)

The thread then shows, in place of "Working…", a card with the computer's `pause_reason` as it comes, and:

| Kind of pause | Buttons | Calls |
| --- | --- | --- |
| The supervisor halted it (`halted`) | **Keep trying** · **Give me your best answer** | `POST /sessions/{id}/resume` · `POST /sessions/{id}/wrap-up` |
| Any other (the provider dropped) | **Try again** · **Stop** | `POST /sessions/{id}/retry` · `POST /sessions/{id}/stop` |

- The words "Keep trying" and "Give me your best answer" are the desktop's.
- Try again: `retry` answers `resumed`. When it is false the card adds "Still can't reach the model. Try again in a
  moment." and stays.
- A 409 means the task is no longer paused (it was resumed or stopped elsewhere). Wrap-up's 409 carries a plain
  sentence, shown as it comes. Resume's and retry's reads `session is running, not paused`, so the phone says
  "This task is no longer paused." instead. Either way the sessions are read again.
- The header's line under the bot's name reads "Paused" and the composer keeps Stop.

The desktop also offers a plain Resume on a provider pause. The phone leaves it out: Try again checks the provider
and resumes when it answers, which is what the owner wants from a phone. (My call.)

### 4. What a finished exchange says

`Exchange` gains `stop_note`, `context_overrun` and `set_aside`. In the thread:

- `cut_short`: the reply, then a note headed **Why this stopped** with `stop_note`, and the label "Cut short".
- `stopped` or `interrupted` with no reply: "Stopped before finishing." / "Interrupted: the app closed before this
  finished." (the desktop's `emptyReplyNote`).
- `context_overrun`: "Earlier turns could not be summarised: the summary model's context is too small. Change the
  summary model on your computer." (the desktop's notice, with the phone's ending, since Models stay on the computer).
- `set_aside`: a muted "Set aside" label.
- `failed` gets the same Retry as `stopped` and `interrupted` (it resends the text, as now).

These rules are pure functions in `src/lib/chat.ts`, ported from the desktop's `src/gui/actions.js`.

### 5. Fixes

- **PromptTuner** is listed as a bot to message, but takes no tasks (409). `chattable` also excludes `tunes_prompts`.
- **The working strip** always says "ZenBot is replying". It names the bot ("Researcher is replying"), says
  "N bots are working" for more than one, "Waiting on your approval" when any waits, "Paused" when all are paused,
  and opens the thread that most needs the owner (an approval, then a pause, then the newest).
- **Stop** swallows its errors. A refusal shows in the thread's error line.
- **Tool steps run side by side.** The computer runs up to 8 tools at once and its events carry no call id. A
  `tool_call` is matched to the running step with the same tool and the same first argument, else the first running
  step of that tool (today: only the tool's name, so two reads of different files can be ticked off the wrong way
  round). Known limit: a call refused before it started arrives with no arguments and can still tick a running step
  of the same tool; only a call id from the computer would fix that.
- **Stale words**: the comments in `thread.tsx`, `chat.ts` and `(tabs)/chat.tsx` and the lines in `AGENTS.md` that
  say replies arrive a step at a time, that only one reply is followed, and that rooms come later.

## Where the code goes

| File | Change |
| --- | --- |
| `src/lib/chat.ts` | `Live.stream`, `Live.paused`; `fold` cases; `shownText`; step matching; exchange notes |
| `src/lib/sse.ts` | the `reopen` event |
| `src/lib/batch.ts` (new) | gathering tokens |
| `src/lib/sessions.ts` (new) | the session record; which sessions to follow and for which bot; the running map's updates; a pause's buttons; the strip's line and target |
| `src/state/chat.tsx` | the map, one stream per session, `syncSessions`, the session actions |
| `src/app/thread.tsx` | streamed text, the paused card, exchange notes, Stop by session, the 10 s sync |
| `src/components/overlays.tsx` | the working strip |
| `src/app/(tabs)/index.tsx`, `(tabs)/chat.tsx` | use `syncSessions`; stale comment |
| `AGENTS.md` | what Chat does, the routes used, "Not verified yet" |

New routes used: `POST /sessions/{id}/resume`, `/retry`, `/wrap-up` (each with `{}`).

## Testing

- Unit tests beside each `src/lib/` module, as the repo does: `fold` for tokens, pause, resume, reopen and step
  matching; `sse` for `reopen`; `batch`; `sessions`; the exchange notes.
- `npm run typecheck`, `npm run lint` and `npm test` pass.
- There are no component tests in this repo and this phase adds none. The screens are checked by hand on the
  owner's phone against the real computer, and what was and was not seen goes in `AGENTS.md` under "Not verified
  yet": a streamed reply; two bots replying at once; a task started on the desktop followed on the phone; Stop on
  it; a halted task with both buttons; a provider pause; a cut-short reply; the connection dropped mid-reply.

## Left to the builder

- The look of the paused card and the notes, within `theme.ts` and the existing cards (`ApprovalCard` is the model).
- Whether the provider's stream bookkeeping stays in `state/chat.tsx` or moves to a small hook.
- The exact shape of internal helpers not named above.

## Calls I made (the owner has not ruled on these)

- No plain Resume on a provider pause (section 3).
- `failed` gets Retry.
- The 80 ms gathering of tokens and the 10 s sync while a thread is open.
- A step joined part-way shows its words from there, not nothing.
- Routine runs and tasks of studio or closed bots are not followed.
- The phone's own lines "Still can't reach the model. Try again in a moment." (the desktop says "Provider still
  unavailable.") and "This task is no longer paused.".
- Following starts only while the app is open; nothing runs in the background.
