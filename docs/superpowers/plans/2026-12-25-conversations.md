# Conversations (Parity Phase 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the phone the owner can start a new conversation with a bot, go back to an earlier one, and open any of the newest conversations across bots; a reply being made shows only in its own conversation; the four faults phase 1 left are fixed.

**Architecture:** The phone shows each bot's current conversation as the computer has it, and makes current whatever the owner picks (the desktop's model). The rules are pure functions in `src/lib/conversations.ts` (new) and `src/lib/sessions.ts`, each with a test beside it. `ChatProvider` (`src/state/chat.tsx`) keeps a bot's list and shown conversation, runs a bot's reads one at a time, checks before a send that the shown conversation is still current, and reads a finished session's own conversation. The thread gets a Conversations button and sheet; the Chat tab gets a Recent section.

**Tech Stack:** Expo SDK 58, React Native 0.88, React 19.3 with React Compiler, TypeScript 6, jest 30 with `jest-expo`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-25-conversations-design.md`

## Global Constraints

- Work in `apps/zenbot-mobile` on a branch `feat/conversations` cut from `main`. No change to the harness.
- No new dependencies and no native changes. The one generated file that changes is `src/lib/icon-paths.ts`, through `npm run icons`.
- Every harness request goes through `load(c => c.request(...))`. Every POST sends a JSON body: `{}` when it needs nothing.
- A harness refusal is shown as it comes (`HttpError.detail`), except a failed switch, which says `That conversation could not be opened.`
- A conversation's title is untrusted plain text: shown in a `Text`, one line, never through `Markdown`.
- React Compiler lint: no `setState` inside an effect to reset state; an `eslint-disable` needs a comment saying why it is safe.
- Routes added in this phase, and no others: `POST /bots/{id}/conversations`, `POST /bots/{id}/conversations/{conv}/current`, `GET /conversations?limit=10`.
- The shown conversation changes only through `open(botId)` (the computer's current one) and `switchTo` (the owner's pick, made current on the computer first).
- Every task the phone posts carries `conversation_id` when a conversation is shown for that bot.
- Fixed copy, exactly: `Conversations`, `New conversation`, `Same bot, nothing said yet`, `No messages yet`, `1 message`, `N messages`, `Opening…`, `That conversation could not be opened.`, `Recent`.
- Numbers: `RECENT_LIMIT` is 10.
- Speech: a reply is read aloud only when it was sent from this phone, its chat is on screen, and its conversation is the one shown.
- Before each commit: `npm run typecheck`, `npm run lint -- --no-cache` and `npm test` all pass.

## Review Focus

1. **The desktop moved to another conversation after the phone last read.** A message sent from the phone must land in the conversation on screen and stay on screen. Pinned in Task 1 (`mustMakeCurrent`); the provider's use of it in Task 4 has no test and needs a reader's eye.
2. **A read lands after the owner switched away.** The old conversation must not come back on screen. Pinned in Task 1 (`keepsRead`); Task 3's queue order needs a reader's eye.
3. **A session whose conversation is not known yet** (sent with none shown). It shows in the shown conversation, and stops showing in another once the list names its conversation. Pinned in Task 2 (`runningIn`, `settle`).
4. **A title that is empty, only spaces, very long or full of Markdown.** It reads `New conversation` or shows as one plain line. Pinned in Task 1 (`conversationTitle`); Task 5 and Task 6 render it in a one-line `Text`.
5. **A conversation with a missing or broken date, or a Recent row whose bot is gone or not offered.** No `Invalid Date`, no row that opens nothing. Pinned in Task 1 (`conversationWhen`, `recentRows`).
6. **A paused task whose halt is not known yet.** No buttons, never the wrong pair. Pinned in Task 2 (`fold`, `pauseActions`).

## File Structure

| File | Responsibility |
| --- | --- |
| `src/lib/conversations.ts` (create) | Brief and list types; title, when and count lines; the sheet's rows; the Recent rows; the check before a send; whether a landed read is kept; whether New is offered; the chat a session opens |
| `src/lib/conversations.test.ts` (create) | Its tests |
| `src/lib/sessions.ts` (modify) | `Running.conversationId`; `runningIn`, `elsewhere`, `conversationStatus`; the strip's conversation; `SessionRefusal`; no buttons while the halt is unknown |
| `src/lib/chat.ts` (modify) | `paused.halted: boolean \| null`; `Conversation.title` |
| `src/state/chat.tsx` (modify) | Lists, the shown conversation, one read at a time a bot, `switchTo`, `loadRecent`, errors and notices a bot, the check before a send, the end read, `openChat` |
| `src/state/speech.tsx` (modify) | The shown-conversation condition |
| `src/app/thread.tsx` (modify) | The button, the sheet, the title line, `Opening…`, live by conversation, the refusal under its exchange |
| `src/app/(tabs)/chat.tsx` (modify) | The Recent section |
| `src/app/(tabs)/index.tsx`, `src/components/overlays.tsx` (modify) | Open a chat at the session's conversation |
| `scripts/build-icons.mjs`, `src/lib/icon-paths.ts` (modify) | The `chat_multiple` icon |
| `AGENTS.md` (modify) | What Chat does, the routes, the rules, "Not verified yet" |

---

### Task 1: The conversation rules (`src/lib/conversations.ts`)

**Files:**
- Create: `src/lib/conversations.ts`
- Test: `src/lib/conversations.test.ts`

**Interfaces:**
- Consumes: `clock(d: Date): string` from `src/lib/time.ts`; `SessionBrief`, `ownerOf` from `src/lib/sessions.ts`.
- Produces:

```ts
export interface ConversationBrief { id: string; title: string; created_at: string; updated_at: string; exchanges: number; owner?: string }
export interface BotConversations { current: string | null; conversations: ConversationBrief[] }
export const NEW_TITLE = 'New conversation';
export const NEW_NOTE = 'Same bot, nothing said yet';
export const COULD_NOT_OPEN = 'That conversation could not be opened.';
export const RECENT_LIMIT = 10;
export function conversationTitle(c: { title?: string | null } | null | undefined): string;
export function conversationWhen(c: { updated_at?: string; created_at?: string } | null | undefined, now?: Date): string;
export function countLine(n: number): string;
export interface PickerRow { key: string; label: string; note: string; current: boolean }
export function pickerRows(list: ConversationBrief[], shownId: string | null, statusOf: (conversationId: string) => string, now?: Date): PickerRow[];
export interface RecentRow { key: string; botId: string; conversationId: string; title: string; meta: string }
export function recentRows(list: ConversationBrief[], nameOf: (botId: string) => string | null, now?: Date): RecentRow[];
export function mustMakeCurrent(shownId: string | null, list: BotConversations | null): boolean;
export function keepsRead(readId: string, shownId: string | null): boolean;
export function canStartNew(shown: { exchanges: unknown[] } | null): boolean;
export function chatTarget(s: SessionBrief, canShow: (botId: string) => boolean): { botId: string; conversationId: string } | null;
```

- [ ] **Step 1: Write the failing tests**

Build dates with the local constructor (`new Date(2026, 11, 25, 9, 40)`) and expected times with `clock()`, never a literal such as `'9:40 AM'`: Node's ICU puts a narrow no-break space before `AM`.

```ts
const now = new Date(2026, 11, 25, 12, 0);
const at = (d: Date) => d.toISOString();
const brief = (over: Partial<ConversationBrief> = {}): ConversationBrief =>
  ({ id: 'c1', title: 'Trip to Lisbon', created_at: at(new Date(2026, 11, 1)), updated_at: at(new Date(2026, 11, 25, 9, 40)), exchanges: 12, ...over });

describe('a title', () => {
  it('is the computer\'s, trimmed', () => expect(conversationTitle({ title: '  Trip  ' })).toBe('Trip'));
  it('reads New conversation when there is none', () => {
    for (const c of [null, undefined, {}, { title: '' }, { title: '   ' }, { title: null }]) expect(conversationTitle(c)).toBe('New conversation');
  });
  it('is left as it is, Markdown and all', () => expect(conversationTitle({ title: '**bold** [x](http://e)' })).toBe('**bold** [x](http://e)'));
});

describe('when', () => {
  it('is a time today', () => expect(conversationWhen(brief(), now)).toBe(`today ${clock(new Date(2026, 11, 25, 9, 40))}`));
  it('is a short date before today', () => expect(conversationWhen(brief({ updated_at: at(new Date(2026, 11, 3, 9, 0)) }), now)).toBe('Dec 3'));
  it('falls back to when it was made', () => expect(conversationWhen({ created_at: at(new Date(2026, 11, 3)) }, now)).toBe('Dec 3'));
  it('is empty when unknown or broken', () => {
    for (const c of [null, {}, { updated_at: 'nonsense' }]) expect(conversationWhen(c, now)).toBe('');
  });
});

it('counts messages in words', () => {
  expect([0, 1, 12, -3, NaN].map(countLine)).toEqual(['No messages yet', '1 message', '12 messages', 'No messages yet', 'No messages yet']);
});

describe('the sheet\'s rows', () => {
  const list = [brief(), brief({ id: 'c2', title: '', exchanges: 0, updated_at: at(new Date(2026, 11, 1)) })];
  it('keeps the computer\'s order and ticks the shown one', () => {
    const rows = pickerRows(list, 'c1', () => '', now);
    expect(rows.map(r => [r.key, r.label, r.current])).toEqual([['c1', 'Trip to Lisbon', true], ['c2', 'New conversation', false]]);
    expect(rows[0].note).toBe(`12 messages · today ${clock(new Date(2026, 11, 25, 9, 40))}`);
    expect(rows[1].note).toBe('No messages yet · Dec 1');
  });
  it('adds what a session there is doing', () => {
    expect(pickerRows(list, null, id => (id === 'c2' ? 'Replying…' : ''), now)[1].note).toBe('No messages yet · Dec 1 · Replying…');
  });
  it('leaves a broken date out', () => expect(pickerRows([brief({ updated_at: 'x', created_at: 'x' })], null, () => '', now)[0].note).toBe('12 messages'));
});

describe('the Recent rows', () => {
  const name = (id: string) => (id === 'researcher' ? 'Researcher' : null);
  it('names the bot, the count and when', () => {
    expect(recentRows([brief({ owner: 'researcher' })], name, now)).toEqual([{
      key: 'c1', botId: 'researcher', conversationId: 'c1', title: 'Trip to Lisbon',
      meta: `Researcher · 12 messages · today ${clock(new Date(2026, 11, 25, 9, 40))}`,
    }]);
  });
  it('leaves out a bot the phone does not offer, and a row with no owner', () => {
    expect(recentRows([brief({ owner: 'gone' }), brief({ id: 'c2' })], name, now)).toEqual([]);
  });
});

describe('before a send', () => {
  const list = { current: 'c2', conversations: [] };
  it('makes the shown one current when the computer moved on', () => expect(mustMakeCurrent('c1', list)).toBe(true));
  it('does nothing when they agree, when nothing is shown, or when the list could not be read', () => {
    expect([mustMakeCurrent('c2', list), mustMakeCurrent(null, list), mustMakeCurrent('c1', null)]).toEqual([false, false, false]);
  });
});

it('keeps a read only while its conversation is the shown one', () => {
  expect([keepsRead('c1', 'c1'), keepsRead('c1', 'c2'), keepsRead('c1', null)]).toEqual([true, false, false]);
});

it('offers New only on a conversation that has something in it', () => {
  expect([canStartNew({ exchanges: [{}] }), canStartNew({ exchanges: [] }), canStartNew(null)]).toEqual([true, false, false]);
});

describe('the chat a session opens', () => {
  const s = (over: Partial<SessionBrief> = {}): SessionBrief => ({ id: 's1', bot_id: 'helper', task: 't', state: 'running', steps: 0, conversation_id: 'c1', ...over });
  const all = () => true;
  it('is its owner\'s chat at its conversation', () => {
    expect(chatTarget(s({ conversation_owner: 'zen' }), all)).toEqual({ botId: 'zen', conversationId: 'c1' });
    expect(chatTarget(s(), all)).toEqual({ botId: 'helper', conversationId: 'c1' });
  });
  it('is none for a room turn, a task with no conversation, or a bot not offered', () => {
    expect([chatTarget(s({ room_id: 'r' }), all), chatTarget(s({ conversation_id: null }), all), chatTarget(s(), () => false)]).toEqual([null, null, null]);
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest src/lib/conversations.test.ts`
Expected: FAIL, `Cannot find module './conversations'`.

- [ ] **Step 3: Implement `src/lib/conversations.ts` to the signatures above**

- `conversationWhen` uses `updated_at`, else `created_at`; today is `today ${clock(d)}`, any other day `d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })` (the desktop's `conversationWhen` in `src/gui/actions.js` of the parent repo, with the phone's `clock`).
- A row's `note` joins its parts with ` · ` and leaves out an empty part: `countLine(exchanges)`, `conversationWhen`, the status word.
- `recentRows`' `meta` is the bot's name, `countLine`, `conversationWhen`, joined the same way. `nameOf` answers `null` for a bot that is not offered.
- Open the file with a comment saying what it is and that it is pure.

- [ ] **Step 4: Run the tests and see them pass**

Run: `npx jest src/lib/conversations.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/conversations.ts src/lib/conversations.test.ts
git commit -m "feat(chat): the conversation rules"
```

---

### Task 2: Sessions know their conversation; an unknown halt has no buttons

**Files:**
- Modify: `src/lib/sessions.ts`, `src/lib/chat.ts`
- Modify (to keep it compiling, nothing more): `src/state/chat.tsx`, `src/app/thread.tsx`, `src/components/overlays.tsx`
- Test: `src/lib/sessions.test.ts`, `src/lib/chat.test.ts`

**Interfaces:**
- Produces, in `src/lib/chat.ts`: `Live.paused: { reason: string; halted: boolean | null } | null`; `Conversation.title?: string`.
- Produces, in `src/lib/sessions.ts`:

```ts
export interface Running { sessionId: string; botId: string; conversationId: string; text: string; live: Live; startedAt: number }
export function started(sessionId: string, botId: string, conversationId: string, text: string, now: number): Running;
/** The newest followed session of a bot in a conversation. One whose conversation is not known yet counts; with no conversation given, every one of the bot's does. */
export function runningIn(map: RunMap, botId: string, conversationId: string | null): Running | null;
/** A bot's followed sessions known to be in another conversation, newest first. */
export function elsewhere(map: RunMap, botId: string, conversationId: string | null): Running[];
/** What the newest followed session known to be in this conversation is doing, in `statusOf`'s words; '' when none. */
export function conversationStatus(map: RunMap, botId: string, conversationId: string): string;
export function strip(map: RunMap, nameOf: (botId: string) => string): { line: string; botId: string; conversationId: string } | null;
export interface SessionRefusal { sessionId: string; line: string }
export const refusalFor: (r: SessionRefusal | null, sessionId: string) => string;
```

`fromSession` sets `conversationId` from `s.conversation_id ?? ''`. `settle` also fills an empty `conversationId` from the list, and still returns the map it was given when nothing changed. `runningFor`, `Refusal` and `refusalLine` stay until Task 5 removes them.

- [ ] **Step 1: Write the failing tests**

In `src/lib/chat.test.ts`:

```ts
it('does not know whether a new pause is a halt', () => {
  expect(fold(emptyLive(), { kind: 'pause', data: { reason: 'r' } }).paused).toEqual({ reason: 'r', halted: null });
});
it('keeps what the list said when the same pause is replayed', () => {
  const known = { ...emptyLive(), paused: { reason: 'r', halted: true } };
  expect(fold(known, { kind: 'pause', data: { reason: 'r' } }).paused).toEqual({ reason: 'r', halted: true });
  expect(fold(known, { kind: 'pause', data: { reason: 'other' } }).paused).toEqual({ reason: 'other', halted: null });
});
```

In `src/lib/sessions.test.ts` (use the file's existing helpers for a map and a session; `run(id, botId, conversationId, startedAt)` below stands for a `Running` built with them):

```ts
describe('a conversation\'s sessions', () => {
  const map = { a: run('a', 'bot', 'c1', 1), b: run('b', 'bot', 'c2', 2), c: run('c', 'bot', '', 3), d: run('d', 'other', 'c1', 4) };
  it('finds the newest in the shown conversation, one not placed yet included', () => {
    expect(runningIn(map, 'bot', 'c1')?.sessionId).toBe('c');
    expect(runningIn({ a: map.a, b: map.b }, 'bot', 'c1')?.sessionId).toBe('a');
    expect(runningIn(map, 'bot', 'c9')?.sessionId).toBe('c');
    expect(runningIn({ a: map.a }, 'bot', 'c9')).toBeNull();
  });
  it('counts every one of the bot\'s when no conversation is shown', () => expect(runningIn(map, 'bot', null)?.sessionId).toBe('c'));
  it('lists the ones known to be elsewhere, newest first', () => {
    expect(elsewhere(map, 'bot', 'c1').map(r => r.sessionId)).toEqual(['b']);
    expect(elsewhere(map, 'bot', null)).toEqual([]);
  });
  it('says what a conversation\'s session is doing', () => {
    expect(conversationStatus(map, 'bot', 'c2')).toBe('Replying…');
    expect(conversationStatus(map, 'bot', 'c9')).toBe('');
  });
});

it('takes a session\'s conversation from the list', () => {
  expect(fromSession({ id: 's', bot_id: 'bot', task: 't', state: 'running', steps: 0, conversation_id: 'c1' }, 0).conversationId).toBe('c1');
  const map = { s: run('s', 'bot', '', 1) };
  expect(settle(map, [{ id: 's', bot_id: 'bot', task: 't', state: 'running', steps: 0, conversation_id: 'c1' }]).s.conversationId).toBe('c1');
});
it('leaves the map alone when the list changes nothing', () => {
  const map = { s: run('s', 'bot', 'c1', 1) };
  expect(settle(map, [{ id: 's', bot_id: 'bot', task: 't', state: 'running', steps: 0, conversation_id: 'c1' }])).toBe(map);
});

it('offers no buttons until the halt is known', () => {
  expect(pauseActions({ ...emptyLive(), paused: { reason: 'r', halted: null } })).toEqual([]);
});
it('sends the strip to the session\'s conversation', () => {
  expect(strip({ a: run('a', 'bot', 'c1', 1) }, () => 'Bot')).toEqual({ line: 'Bot is replying', botId: 'bot', conversationId: 'c1' });
});
it('shows a refusal only under its own session', () => {
  const r = { sessionId: 's1', line: 'No.' };
  expect([refusalFor(r, 's1'), refusalFor(r, 's2'), refusalFor(null, 's1')]).toEqual(['No.', '', '']);
});
```

Update the existing tests that build a `Running` or call `started` for the new field and argument.

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest src/lib/sessions.test.ts src/lib/chat.test.ts`
Expected: FAIL (`runningIn is not a function`, and the pause tests).

- [ ] **Step 3: Implement**

- `fold`'s `pause` case: `halted` is the recorded pause's when its reason is the same, else `null`.
- `settle`'s pause comparison already sets `true` or `false` from the list; make it replace a `null`.
- Callers, smallest edit that compiles: `src/state/chat.tsx` passes `''` as `started`'s conversation (Task 4 passes the real one); `src/components/overlays.tsx` ignores `conversationId` (Task 6 uses it).

- [ ] **Step 4: Run every check**

Run: `npm run typecheck && npm run lint -- --no-cache && npm test`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib src/state/chat.tsx src/app/thread.tsx src/components/overlays.tsx
git commit -m "feat(chat): sessions know their conversation; no buttons on an unknown halt"
```

---

### Task 3: The provider reads, switches and lists conversations

**Files:**
- Modify: `src/state/chat.tsx`
- Modify (callers of the changed names): `src/app/thread.tsx`, `src/app/(tabs)/chat.tsx`

**Interfaces:**
- Consumes: Task 1's `BotConversations`, `ConversationBrief`, `COULD_NOT_OPEN`, `RECENT_LIMIT`, `keepsRead`; `oneAtATime` from `src/lib/sessions.ts`.
- Produces, on `ChatValue` (replacing `error`, `notice` and `clearError()`):

```ts
lists: Record<string, BotConversations>;
/** The newest conversations across bots, each with its `owner`. */
recent: ConversationBrief[];
/** The bot a switch is on its way for. */
switching: string | null;
/** Shows the computer's current conversation for the bot and answers it. During a switch for that bot it reads nothing and answers what is shown. */
open(botId: string): Promise<Conversation | null>;
/** Makes a conversation current on the computer and shows it; null starts a new one. Answers whether it did. Never throws. */
switchTo(botId: string, conversationId: string | null): Promise<boolean>;
/** Never throws; on a failed read `recent` stays as it was. */
loadRecent(): Promise<void>;
errorFor(botId: string): string;
noticeFor(botId: string): string;
clearError(botId: string): void;
```

- [ ] **Step 1: Keep a bot's list and shown conversation**

- State `lists`, and a ref `shownId: Record<string, string | null>` beside `conversations`.
- One `oneAtATime` queue a bot (a `Map` in a ref, made on first use). Every read of a bot's shown conversation goes through its queue.
- `open(botId)`: through the queue, `GET /bots/{id}/conversations`; keep the list; unless a switch for the bot is on its way, set `shownId[botId]` to `current`; then read the shown one (`GET /conversations/{id}`), or show `null` when there is none. Keep a landed record only when `keepsRead(record.id, shownId[botId])`. The cache key stays `conversation.${botId}`.
- A helper for later tasks, not on `ChatValue`: `readShown(botId)` reads the shown conversation again by its id through the same queue (and falls back to `open` when none is shown).
- Keep the cached-record read at the top of `open` as it is.

- [ ] **Step 2: `switchTo`**

- Set `switching` (state, and a ref the queue's landings read) to the bot; clear the bot's error and notice.
- `conversationId` given: `POST /bots/{id}/conversations/{conv}/current` with `{}`; its answer is the whole conversation: show it and set `shownId`.
- `null`: `POST /bots/{id}/conversations` with `{}`; its answer is a brief: show `{ id, owner: botId, title: '', exchanges: [] }` and set `shownId`.
- Then read the list again (without waiting for it to show the conversation), clear `switching`, answer `true`.
- On any failure: keep what was shown, set the bot's error to `COULD_NOT_OPEN`, clear `switching`, answer `false`. Do not blank the shown conversation at any point: the thread draws `Opening…` from `switching`.

- [ ] **Step 3: `loadRecent`, and errors and notices a bot**

- `loadRecent`: `GET /conversations?limit=${RECENT_LIMIT}`; keep `conversations` when it is an array; write the cache key `conversations.recent`. Read that key once on mount, as `bots` does.
- Replace `error`/`notice` with maps a bot. `LOST_TOUCH` is set for the lost session's bot; a send's error and notices for the bot sent to. `send` clears that bot's two lines as it clears the single ones now.
- Update `src/app/thread.tsx` and `src/app/(tabs)/chat.tsx` for the new names only: `errorFor(botId)`, `noticeFor(botId)`, `clearError(botId)`. No new UI in this task.

- [ ] **Step 4: Run every check**

Run: `npm run typecheck && npm run lint -- --no-cache && npm test`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/state/chat.tsx src/app/thread.tsx "src/app/(tabs)/chat.tsx"
git commit -m "feat(chat): the provider reads, switches and lists conversations"
```

---

### Task 4: Sends land in the shown conversation; a finished reply reads its own

**Files:**
- Modify: `src/state/chat.tsx`, `src/state/speech.tsx`

**Interfaces:**
- Consumes: Task 1's `mustMakeCurrent`; Task 2's `started(sessionId, botId, conversationId, text, now)`; Task 3's `shownId`, `readShown`, `open`, `switchTo`.
- Produces:

```ts
/** ...and whether its conversation is the one shown for the bot. */
export type ReplyListener = (botId: string, reply: string, outcome: string, startedHere: boolean, shown: boolean) => void;
/** Opens a bot's thread; given a conversation that is not the one shown, switches to it first. */
openChat(botId: string, conversationId?: string | null): void;   // on ChatValue
```

- [ ] **Step 1: The check before a send**

In `send`, before `/orchestrate` or the task POST, when a conversation is shown for the bot: read `GET /bots/{id}/conversations`; a failed read is ignored (the send goes on); when `mustMakeCurrent(shownId, list)`, `POST /bots/{id}/conversations/{shown}/current` with `{}` and keep the list's `current` in step. A failure of that POST fails the send like any other error.

- [ ] **Step 2: Tasks carry the conversation**

- `startTask` adds `conversation_id: <shown id>` to the body when one is shown, and passes it to `started` (`''` when none).
- After the POST: with a conversation shown, `readShown(botId)`; with none, `open(botId)` and then `syncSessions()` so the list fills the session's conversation.
- The `studio` outcome's POST is unchanged (it already carries the conversation `/orchestrate` named).

- [ ] **Step 3: A finished session reads its own conversation**

In `follow`'s `end`, in place of `open(botId)`: take the session's `conversationId` from `runningNow`.
- Empty: `open(botId)`.
- The shown one: `readShown(botId)`.
- Another: `GET /conversations/{id}` directly, not kept.

Tell the reply listeners from the record read, with `shown` true when that record's id is the bot's shown one. The entry still leaves the map only after the read has landed.

A session found by `readSessions` keeps calling `open` for its bot, as now.

- [ ] **Step 4: Speech and `openChat`**

- `src/state/speech.tsx`: pass `startedHere && shown` where it passes `startedHere`.
- `openChat(botId, conversationId)`: when `conversationId` is given and is not `shownId[botId]`, call `switchTo` without waiting; then `router.push({ pathname: '/thread', params: { bot: botId } })`. The thread's own `open` does nothing while the switch is on its way.

- [ ] **Step 5: Run every check**

Run: `npm run typecheck && npm run lint -- --no-cache && npm test`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/state/chat.tsx src/state/speech.tsx
git commit -m "feat(chat): sends land in the shown conversation; a finished reply reads its own"
```

---

### Task 5: The thread's Conversations button and sheet

**Files:**
- Modify: `scripts/build-icons.mjs`, `src/lib/icon-paths.ts` (generated), `src/app/thread.tsx`, `src/lib/sessions.ts`, `src/lib/sessions.test.ts`, `src/state/chat.tsx`

**Interfaces:**
- Consumes: Task 1's `pickerRows`, `conversationTitle`, `canStartNew`, `NEW_TITLE`, `NEW_NOTE`; Task 2's `runningIn`, `elsewhere`, `conversationStatus`, `SessionRefusal`, `refusalFor`; Task 3's `lists`, `switching`, `switchTo`, `open`, `errorFor`, `noticeFor`; `ChoiceSheet` from `src/components/Sheet.tsx` (see `src/app/rooms/[id].tsx` for its use).
- Produces: nothing later tasks use. Removes `runningFor` from `ChatValue` and `runningFor`, `Refusal`, `refusalLine` (and their tests) from `src/lib/sessions.ts`.

- [ ] **Step 1: The icon**

Add `'chat_multiple'` to `NAMES` in `scripts/build-icons.mjs`. Run: `npm run icons`. Expected: `src/lib/icon-paths.ts` gains `chat_multiple`.

- [ ] **Step 2: Live by conversation**

`live` is `runningIn(running, botId, conv?.id ?? null)`. `lives` (the scroll rule's inputs) are the bot's sessions that `runningIn` would count for the shown conversation. Stop, `busy`, the status line and the block for a session whose exchange is not in the record yet all use `live`. The end-of-thread rule resets on `conv?.id` as well as `botId`.

- [ ] **Step 3: The header**

- The line under the name: `statusOf(live.live)` when `live`; else the shown conversation's title when it has exchanges or a title (`conversationTitle`), one line; else the role, as now.
- An `IconButton` `chat_multiple`, label `Conversations`, left of the speaker. Disabled while `sending === botId`, while `switching === botId`, and while `connection === 'unreachable'`. A small dot on it (the theme's brand colour) when `elsewhere(running, botId, conv?.id ?? null).length > 0`; the label then reads `Conversations, a reply is being made in another one`.
- Pressing it opens the sheet and calls `open(botId)` so the list is fresh.

- [ ] **Step 4: The sheet**

A `ChoiceSheet` titled `Conversations`. First choice: `New conversation`, note `Same bot, nothing said yet`, disabled unless `canStartNew(conv)`. Then `pickerRows(lists[botId]?.conversations ?? [], conv?.id ?? null, id => conversationStatus(running, botId, id))`, each as `{ key, label, note, current }`. A press closes the sheet; the ticked row does nothing more; any other calls `switchTo(botId, key)`, New calls `switchTo(botId, null)`. After a switch: clear the refusal, set the end-of-thread rule to follow. The draft stays.

- [ ] **Step 5: While a switch is on its way**

When `switching === botId`, the scroll area shows a centred spinner and `Opening…` in place of the exchanges and the live block, and Send is off. The bot's error line (which carries `That conversation could not be opened.` after a failed switch) shows as the error line does now.

- [ ] **Step 6: The refusal under its exchange**

Keep `SessionRefusal | null` in place of `Refusal`. `act` sets `{ sessionId, line }`. Pass `refusalFor(refusal, x.session_id)` to `ExchangeView`, and `refusalFor(refusal, live.sessionId)` to the end-of-thread live block; each shows the line in the danger colour under its content, in every state of the exchange (live, pending or finished). Remove the thread-level refusal line. It is cleared where it is now (another action, a send, leaving) and on a switch.

- [ ] **Step 7: Remove what is no longer used, and run every check**

Remove `runningFor` from `ChatValue` and from `src/lib/sessions.ts`, with `Refusal` and `refusalLine` and their tests.

Run: `npm run typecheck && npm run lint -- --no-cache && npm test`
Expected: all pass.

- [ ] **Step 8: Commit**

```bash
git add scripts/build-icons.mjs src/lib src/app/thread.tsx src/state/chat.tsx
git commit -m "feat(chat): start and switch conversations from a thread"
```

---

### Task 6: Recent on the Chat tab; chats open at the session's conversation

**Files:**
- Modify: `src/app/(tabs)/chat.tsx`, `src/app/(tabs)/index.tsx`, `src/components/overlays.tsx`

**Interfaces:**
- Consumes: Task 1's `recentRows`, `chatTarget`; Task 3's `recent`, `loadRecent`; Task 4's `openChat`; `chattable`, `strip`.

- [ ] **Step 1: The Recent section**

- `refresh` also calls `loadRecent()`.
- Rows are `recentRows(recent, id => { const b = bots.find(x => x.id === id); return b && chattable(b) ? (id === ASSISTANT_ID ? 'ZenBot' : b.name) : null; })`.
- With at least one row, after the Bots card: `<SectionLabel>Recent</SectionLabel>` and a `Card` of rows laid out as the bot rows are: the bot's tile (the `Enso` for ZenBot), the title in one line (`numberOfLines={1}`, plain `T`), `meta` muted in one line, a chevron. A press calls `openChat(row.botId, row.conversationId)`, and does nothing while `connection === 'unreachable'` (rows are then dimmed to 0.45, as `ChoiceSheet` dims a disabled choice).
- With no rows the section is not drawn.

- [ ] **Step 2: Home and the strip**

- `src/components/overlays.tsx` `WorkingStrip`: `openChat(shown.botId, shown.conversationId || null)` in place of the push.
- `src/app/(tabs)/index.tsx`, a running session's row: a room's opens the room, as now; otherwise `const target = chatTarget(s, id => bots.some(b => b.id === id && chattable(b)))`; with a target `openChat(target.botId, target.conversationId)`, else the push it does today.

- [ ] **Step 3: Run every check**

Run: `npm run typecheck && npm run lint -- --no-cache && npm test`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add "src/app/(tabs)/chat.tsx" "src/app/(tabs)/index.tsx" src/components/overlays.tsx
git commit -m "feat(chat): recent conversations; chats open at the session's conversation"
```

---

### Task 7: `AGENTS.md`

**Files:**
- Modify: `AGENTS.md`

- [ ] **Step 1: Bring the page up to date**

- **What the app does › Chat:** add that a thread's Conversations button starts a new conversation or goes back to an earlier one, that picking one makes it current on the computer too, that a send from the phone makes the conversation on screen current again if the desktop had moved on, that a reply shows only in its own conversation with a dot on the button when the bot works in another, and that the Chat tab lists the newest ten conversations. Replace "A refused button ... says why under the thread" with: under the exchange it was about. Replace "Stop acts on the newest" with: the newest in the conversation shown.
- **Layout:** `src/lib/conversations.ts` in the `src/lib/` row; `src/state/chat.tsx`'s row names `lists`, `recent`, `switchTo`, `openChat`.
- **Talking to the harness › Routes:** add `/bots/{id}/conversations` (POST), `/bots/{id}/conversations/{conv}/current`, `/conversations?limit=10`.
- **Rules:** add one: "**Conversations follow the computer.** The thread shows a bot's current conversation; the owner's pick is made current there before it is shown; a task carries the shown conversation's id; a title is plain text."
- **Not built yet:** add renaming, deleting and searching conversations (the computer has no routes for them).
- **Not verified yet:** a paragraph dated with the day of the work, saying conversations have run only in unit tests, and listing what is still to be seen on the phone:
  1. New conversation from a thread, a message sent in it, and the desktop showing the same conversation.
  2. Going back to an older conversation and sending in it; the desktop following.
  3. New is off on a conversation with nothing in it.
  4. A reply running in one conversation while another is shown: the dot, the sheet's row, and the strip opening the right one.
  5. A task started on the desktop in a new conversation: the open thread moves to it.
  6. The desktop moved to another conversation, then a message sent from the phone: it lands in the one on screen and the desktop comes back to it.
  7. A Recent row opens the right bot at the right conversation.
  8. A switch while the computer cannot be reached: the old conversation stays, with the line saying it could not be opened.
  9. A paused task shows its reason with no buttons for a moment, then the right pair.
  10. A refused button's line stays under its exchange after a newer task of the same bot ends.
  11. "Lost touch" shows only in the chat of the bot it is about.
  12. Read replies aloud stays silent for a reply in a conversation that is not on screen.

- [ ] **Step 2: Run every check**

Run: `npm run typecheck && npm run lint -- --no-cache && npm test`
Expected: all pass.

- [ ] **Step 3: Commit**

```bash
git add AGENTS.md
git commit -m "docs(chat): conversations on the phone"
```
