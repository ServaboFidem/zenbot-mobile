# Rendering polish (parity phase 5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the phone, a reply's tables show as grids, code blocks scroll and have Copy, a room's reply can be copied, and a thread's reply has Remember this.

**Architecture:** The reply tree in `src/lib/markdown.ts` gains a table block and a prose rule; `src/components/Markdown.tsx` draws them with native views and horizontal `ScrollView`s. One `CopyButton` serves every copy. Remember this is a pure module (`src/lib/remember.ts`) plus state held by the thread screen. Nothing changes on the computer.

**Tech Stack:** Expo SDK 58, React Native 0.88, React 19.3 with React Compiler, TypeScript 6, marked 18 (tokenizer only), expo-clipboard (already installed), jest 30.

**Spec:** `docs/superpowers/specs/2026-12-26-rendering-polish-design.md`

## Global Constraints

- All paths are inside `apps/zenbot-mobile` (its own git repo). Work on a branch `feat/rendering-polish` there.
- Bot replies are untrusted: no WebView, no HTML renderer. A table's cells go through the existing `inline()` in `markdown.ts`, so raw HTML shows as text, an image as its address, and a link with its full address; only `http` and `https` open (`openable`).
- Every request to the computer goes through `load(c => c.request(...))` from `useApp()`. No `fetch` elsewhere.
- Logic that needs no phone goes in `src/lib` with a test beside it. Screens stay thin.
- React Compiler lint rules: no `setState` in an effect to reset state; an `Animated.Value` lives in `useState`; an `eslint-disable` needs a comment saying why it is safe.
- Colours and spacing come from `useTheme()`; icons through `<Icon name=...>` (`copy`, `checkmark`, `sparkle` exist). No new dependency and no new native module.
- Exact copy, verbatim: "Copied", "Couldn't copy", "Copy", "Copy reply", "Remember this", "Remembering…", "Remembered", "Remembered. It shows in Knowledge.", "Not remembered: it looks like it holds a secret.", "Your computer did not answer. Check Knowledge before trying again.", "That did not work. Check Knowledge before trying again.", "<n> more rows are not shown. Copy the reply to see them all.", "1 more row is not shown. Copy the reply to see them all.", "<n> more columns are not shown. Copy the reply to see them all.", "1 more column is not shown. Copy the reply to see them all.", "a table".
- Exact values: Copy's feedback lasts 1500 ms; a column is `chars * 8 + 24` px held between 72 and 240; at most 100 rows of a table are drawn; at most 20 columns of a table are drawn; Remember this waits 60 000 ms.
- Before a task is done: `npm run typecheck`, `npm run lint -- --no-cache` and `npm test` pass. (`npm test` prints a known "worker process has failed to exit gracefully" warning.)
- Each task updates `AGENTS.md` for what it adds (What the app does, the layout table, the routes list, Not verified yet).

## Review Focus

1. A reply still being written: a half-written table or an unclosed code fence is drawn on every batch of words. Parsing any prefix of a reply must not throw. (Task 2, test added.)
2. A very large table (thousands of rows, or dozens of columns) must not freeze the thread: 100 rows drawn, the rest counted. (Task 2, test added.)
3. A hostile cell: raw HTML, an image, or a `javascript:` link inside a table cell stays text or an address that does not open. (Task 2, test added.)
4. Copy gives the block's exact text: inner blank lines and leading spaces kept, no fence, no language line. (Task 1, test added.)
5. Remember this pressed twice quickly, or its answer lost: one request goes out, and the line tells the owner to check Knowledge. (Task 3, tests added for the press rule and the lines; the screen's wiring is for the reviewer to read.)

Also for reviewers, with no test: a horizontal `ScrollView` inside the thread's vertical one must not break the thread's follow-the-end scrolling, and text inside it stays selectable.

---

### Task 1: CopyButton, code blocks, and Copy reply in rooms

**Files:**
- Create: `src/lib/copy.ts`, `src/lib/copy.test.ts`, `src/components/CopyButton.tsx`
- Modify: `src/lib/markdown.ts` (add `isProse`), `src/lib/markdown.test.ts`, `src/components/Markdown.tsx` (the `code` case), `src/app/thread.tsx` (ExchangeView's copy icon, the `onCopy` prop, the `expo-clipboard` import and toast), `src/app/rooms/[id].tsx` (PostView), `AGENTS.md`

**Interfaces:**
- Produces:
  - `src/lib/copy.ts`: `type CopyState = 'idle' | 'copied' | 'failed'`; `const COPIED_MS = 1500`; `copyText(text: string, write: (s: string) => Promise<boolean>): Promise<boolean>` (never throws); `copyWord(state: CopyState, label: string): string`.
  - `src/lib/markdown.ts`: `isProse(lang: string): boolean`.
  - `src/components/CopyButton.tsx`: `CopyButton({ text, label, compact }: { text: string; label: string; compact?: boolean })`.

- [ ] **Step 1: Write the failing tests**

`src/lib/copy.test.ts`:

```ts
import { COPIED_MS, copyText, copyWord } from './copy';

describe('copyText', () => {
  it('says whether the clipboard took it, and never throws', async () => {
    expect(await copyText('a', async () => true)).toBe(true);
    expect(await copyText('a', async () => false)).toBe(false);
    expect(await copyText('a', async () => { throw new Error('no clipboard'); })).toBe(false);
  });
  it('hands the text over unchanged', async () => {
    let got = '';
    await copyText('  a\n\n\tb  ', async s => { got = s; return true; });
    expect(got).toBe('  a\n\n\tb  ');
  });
});

describe('copyWord', () => {
  it('is the label, then what happened', () => {
    expect(copyWord('idle', 'Copy reply')).toBe('Copy reply');
    expect(copyWord('copied', 'Copy reply')).toBe('Copied');
    expect(copyWord('failed', 'Copy')).toBe("Couldn't copy");
    expect(COPIED_MS).toBe(1500);
  });
});
```

Add to `src/lib/markdown.test.ts`:

```ts
describe('isProse', () => {
  it('is the desktop rule: no language or a plain-text one wraps', () => {
    for (const lang of ['', 'text', 'plaintext', 'txt', 'prompt', 'markdown', 'md', 'TXT', 'Prompt']) expect(isProse(lang)).toBe(true);
    for (const lang of ['python', 'js', 'json', 'question-form', 'sh']) expect(isProse(lang)).toBe(false);
  });
});

it('keeps a code block exactly: inner blank lines and leading spaces, no fence, no language line', () => {
  const [b] = parseMarkdown('```py\ndef f():\n\n    return 1\n```');
  expect(b).toEqual({ type: 'code', lang: 'py', text: 'def f():\n\n    return 1' });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest src/lib/copy.test.ts src/lib/markdown.test.ts`
Expected: FAIL (`./copy` not found, `isProse` not exported).

- [ ] **Step 3: Write `src/lib/copy.ts` and `isProse`**

`isProse` is the desktop's rule in `src/gui/copy.js` of the parent repo: true for `''` and for `text`, `plaintext`, `txt`, `prompt`, `markdown`, `md`, compared in lower case.

- [ ] **Step 4: Run the tests and see them pass**

Run: `npx jest src/lib/copy.test.ts src/lib/markdown.test.ts`
Expected: PASS.

- [ ] **Step 5: Write `src/components/CopyButton.tsx`**

It calls `copyText(text, Clipboard.setStringAsync)` from `expo-clipboard`, holds a `CopyState`, and goes back to `idle` after `COPIED_MS` (clear the timer on unmount). Full form: the `copy` icon (a `checkmark` while `copied`) and `copyWord(state, label)`. `compact` form: the icon alone at the size and colour the thread's copy icon has today (36, `t.muted`), with the word beside it only while the state is not `idle`; `accessibilityLabel` is `copyWord(state, label)` in both forms.

- [ ] **Step 6: Draw a code block as a box with a bar**

In `Markdown.tsx`, the `code` case becomes one bordered box (today's background, border and radius): a bar with the language as written on the left (nothing when `lang` is empty) and `<CopyButton text={b.text} label="Copy" />` on the right, then the text. When `isProse(b.lang)` the text wraps as it does today; otherwise it sits in a horizontal `ScrollView` and does not wrap. The text stays `selectable` and monospaced.

- [ ] **Step 7: Use CopyButton for Copy reply in a thread and a room**

- `thread.tsx`: the copy `IconButton` becomes `<CopyButton compact text={x.reply} label="Copy reply" />`, shown when `copies` is true as today. Remove the `onCopy` prop, its caller's toast, and the `expo-clipboard` import if nothing else there uses it.
- `rooms/[id].tsx` `PostView`: a bot post with text gets `<CopyButton compact text={text} label="Copy reply" />` in one row with Reply (`text` is the `postText` result already in scope).

- [ ] **Step 8: Update `AGENTS.md`**

Chat: a code block's Copy, which blocks wrap and which scroll, and that Copy says "Copied" for a moment. Rooms: Copy reply on a bot's post. Layout table: `copy.ts` and `CopyButton.tsx`. Not verified yet: Copy on a real phone, sideways scrolling of a code block inside the thread.

- [ ] **Step 9: Run every check**

Run: `npm run typecheck && npm run lint -- --no-cache && npm test`
Expected: all pass.

- [ ] **Step 10: Commit**

```bash
git add src/lib/copy.ts src/lib/copy.test.ts src/components/CopyButton.tsx src/lib/markdown.ts src/lib/markdown.test.ts src/components/Markdown.tsx src/app/thread.tsx "src/app/rooms/[id].tsx" AGENTS.md
git commit -m "feat: copy on code blocks and room replies, code that scrolls"
```

---

### Task 2: Tables

**Files:**
- Create: `src/lib/tableLayout.ts`, `src/lib/tableLayout.test.ts`
- Modify: `src/lib/markdown.ts` (the `table` case and the `Block` type), `src/lib/markdown.test.ts`, `src/lib/speech.ts`, `src/lib/speech.test.ts`, `src/components/Markdown.tsx` (a `table` case; the drawing may live in a new `src/components/TableView.tsx`), `AGENTS.md`

**Interfaces:**
- Consumes: `inline()` and `plainOf()` in `markdown.ts`; `inlines()` in `Markdown.tsx` for a cell's content.
- Produces:
  - `markdown.ts`: `type Align = 'left' | 'center' | 'right'`; `type TableBlock = { type: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }`; `Block` includes `TableBlock`.
  - `tableLayout.ts`: `const MAX_ROWS = 100`; `shownLength(c: Inline[]): number`; `tableWidths(t: TableBlock): number[]`; `shownRows(t: TableBlock): Inline[][][]`; `moreRowsLine(total: number): string`.

- [ ] **Step 1: Write the failing tests**

Add to `src/lib/markdown.test.ts`:

```ts
describe('tables', () => {
  const table = (md: string) => {
    const [b] = parseMarkdown(md);
    if (b?.type !== 'table') throw new Error(`not a table: ${b?.type}`);
    return b;
  };
  it('reads the header, the rows and the alignment', () => {
    const t = table('| A | B | C |\n|:--|--:|:-:|\n| 1 | **2** | 3 |');
    expect(t.align).toEqual(['left', 'right', 'center']);
    expect(t.head.map(plainOf)).toEqual(['A', 'B', 'C']);
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0][1]).toEqual([{ t: 'strong', c: [{ t: 'text', s: '2' }] }]);
  });
  it('is left where the Markdown says nothing', () => {
    expect(table('| A |\n|---|\n| 1 |').align).toEqual(['left']);
  });
  it('gives every row as many cells as the header', () => {
    const t = table('| A | B |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |');
    expect(t.rows.map(r => r.length)).toEqual([2, 2]);
  });
  it('keeps a hostile cell as text and addresses', () => {
    const t = table('| A | B | C |\n|---|---|---|\n| <b>x</b><script>y</script> | ![alt](https://e.com/p.png) | [go](javascript:void) |');
    expect(plainOf(t.rows[0][0])).toContain('<script>');
    expect(t.rows[0][1]).toEqual([{ t: 'text', s: 'alt ' }, { t: 'link', href: 'https://e.com/p.png', c: [] }]);
    const hrefs = t.rows[0][2].flatMap(i => (i.t === 'link' ? [i.href] : []));
    expect(hrefs).toEqual(['javascript:void']);
    expect(openable(hrefs[0])).toBe(false);
  });
  it('sits inside a quote', () => {
    const [q] = parseMarkdown('> | A |\n> |---|\n> | 1 |');
    expect(q.type === 'quote' && q.blocks[0].type).toBe('table');
  });
  it('never throws on a reply still being written', () => {
    const full = 'Here:\n\n| A | B |\n|---|--:|\n| 1 | `x` |\n\n```py\nprint(1)\n```\n';
    for (let n = 0; n <= full.length; n++) expect(() => parseMarkdown(full.slice(0, n))).not.toThrow();
  });
});
```

`src/lib/tableLayout.test.ts`:

```ts
import { parseMarkdown, type TableBlock } from './markdown';
import { MAX_ROWS, moreRowsLine, shownLength, shownRows, tableWidths } from './tableLayout';

const table = (md: string) => parseMarkdown(md)[0] as TableBlock;
const big = (rows: number, cols: number) =>
  table([`|${' h |'.repeat(cols)}`, `|${'---|'.repeat(cols)}`, ...Array.from({ length: rows }, (_, r) => `|${` ${r} |`.repeat(cols)}`)].join('\n'));

describe('shownLength', () => {
  it('counts what is drawn: a link shows its text and then its address', () => {
    expect(shownLength([{ t: 'text', s: 'abc' }])).toBe(3);
    expect(shownLength([{ t: 'link', href: 'https://example.com', c: [{ t: 'text', s: 'site' }] }])).toBe('site (https://example.com)'.length);
    expect(shownLength([{ t: 'link', href: 'https://example.com', c: [] }])).toBe('https://example.com'.length);
    expect(shownLength([{ t: 'link', href: 'https://example.com', c: [{ t: 'text', s: 'https://example.com' }] }])).toBe('https://example.com'.length);
  });
});

describe('tableWidths', () => {
  it('is chars * 8 + 24 for the longest text of each column, between 72 and 240', () => {
    const t = table(`| A | B | C |\n|---|---|---|\n| x | 0123456789 | ${'w'.repeat(100)} |\n| y | 01 | w |`);
    expect(tableWidths(t)).toEqual([72, 104, 240]);
  });
  it('counts the header too', () => {
    expect(tableWidths(table('| A long header here |\n|---|\n| 1 |'))).toEqual([18 * 8 + 24]);
  });
});

describe('a very large table', () => {
  it('draws the first 100 rows and counts the rest', () => {
    const t = big(2000, 5);
    expect(MAX_ROWS).toBe(100);
    expect(t.rows).toHaveLength(2000);
    expect(shownRows(t)).toHaveLength(100);
    expect(shownRows(t)[99]).toEqual(t.rows[99]);
    expect(tableWidths(big(3, 60))).toHaveLength(60);
  });
  it('says how many rows are not shown', () => {
    expect(moreRowsLine(100)).toBe('');
    expect(moreRowsLine(101)).toBe('1 more row is not shown. Copy the reply to see them all.');
    expect(moreRowsLine(250)).toBe('150 more rows are not shown. Copy the reply to see them all.');
  });
});
```

Add to `src/lib/speech.test.ts`, in `plainForSpeech`:

```ts
it('says a table is there instead of reading it', () => {
  const s = plainForSpeech('Here it is:\n\n| Name |\n|---|\n| cell words |');
  expect(s).toContain('a table');
  expect(s).not.toContain('cell words');
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest src/lib/markdown.test.ts src/lib/tableLayout.test.ts src/lib/speech.test.ts`
Expected: FAIL (a table is paragraphs today; `./tableLayout` not found).

- [ ] **Step 3: Make a table a block**

In `markdown.ts`, the `table` case pushes one `TableBlock`: `align` from marked's `t.align` (`null` becomes `'left'`), `head` and `rows` through `inline(cell.tokens, depth + 1)`, each row cut or filled with `[]` cells to the header's length.

- [ ] **Step 4: Write `src/lib/tableLayout.ts`**

`shownLength` counts characters as `Markdown.tsx` draws them (a link: its text, then ` (address)`; the address alone when it has no text or the text is the address; a `br` counts 1). `tableWidths` takes, per column, the greatest `shownLength` among the header cell and the cells of `shownRows(t)`, as `chars * 8 + 24`, held between 72 and 240. `shownRows` is the first `MAX_ROWS` rows.

- [ ] **Step 5: Say "a table" in `speech.ts`**

A `table` case in `sentences` pushes `'a table'`.

- [ ] **Step 6: Run the tests and see them pass**

Run: `npx jest src/lib/markdown.test.ts src/lib/tableLayout.test.ts src/lib/speech.test.ts`
Expected: PASS.

- [ ] **Step 7: Draw the table**

A `table` case in `BlockView`: a horizontal `ScrollView` holding the header row and `shownRows(b)`, each cell `tableWidths(b)[i]` wide, its content from `inlines()`, `textAlign` from `b.align[i]`, text 14 px and `selectable`, wrapping inside its column. The header is semibold with a heavier line under it; a thin line between rows. When the columns together are narrower than the message they grow in proportion to their widths to fill it. Under the table, `moreRowsLine(b.rows.length)` as a muted line when it is not empty.

- [ ] **Step 8: Update `AGENTS.md`**

Chat: a table shows as a grid that scrolls sideways, 100 rows at most with the line about the rest. Rules, under "Bot replies are untrusted": a cell follows the same rules as the rest of a reply. Layout table: `tableLayout.ts`. Speech: a table is said as "a table". Not verified yet: a table on a real phone (a narrow one filling the message, a wide one scrolling, one inside a streaming reply).

- [ ] **Step 9: Run every check**

Run: `npm run typecheck && npm run lint -- --no-cache && npm test`
Expected: all pass.

- [ ] **Step 10: Commit**

```bash
git add src/lib/tableLayout.ts src/lib/tableLayout.test.ts src/lib/markdown.ts src/lib/markdown.test.ts src/lib/speech.ts src/lib/speech.test.ts src/components AGENTS.md
git commit -m "feat: tables as grids that scroll sideways"
```

---

### Task 3: Remember this

**Files:**
- Create: `src/lib/remember.ts`, `src/lib/remember.test.ts`
- Modify: `src/app/thread.tsx` (state and handler in the screen; the button and its line in `ExchangeView`'s action row), `AGENTS.md`

**Interfaces:**
- Consumes: `Exchange` from `src/lib/chat.ts`; `HttpError`, `Unreachable`, `SignedOut` from `src/lib/http.ts`; `load` and `showToast` from `useApp()`; `CopyButton` sits in the same action row (Task 1).
- Produces, in `src/lib/remember.ts`:
  - `type Remembering = 'busy' | 'done' | { line: string }` (no entry for a session means idle)
  - `const REMEMBER_TIMEOUT_MS = 60_000`
  - `const REMEMBERED_TOAST = 'Remembered. It shows in Knowledge.'`
  - `canRemember(x: Pick<Exchange, 'outcome' | 'reply' | 'session_id'>, live: boolean): boolean`
  - `rememberBody(x: Pick<Exchange, 'reply' | 'session_id'>): { text: string; namespace: 'shared'; tier: 'project'; source: string; entities: string[] }`
  - `rememberFailure(e: unknown): string` (`''` for `SignedOut`)
  - `rememberLabel(state: Remembering | undefined): string`
  - `mayPress(state: Remembering | undefined): boolean`

- [ ] **Step 1: Write the failing tests**

`src/lib/remember.test.ts`:

```ts
import { HttpError, SignedOut, Unreachable } from './http';
import { canRemember, mayPress, REMEMBER_TIMEOUT_MS, REMEMBERED_TOAST, rememberBody, rememberFailure, rememberLabel } from './remember';

const x = (over: object = {}) => ({ outcome: 'done', reply: 'Tea at four.', session_id: 's1', ...over });

describe('canRemember', () => {
  it('is the desktop rule: a finished reply with text', () => {
    expect(canRemember(x(), false)).toBe(true);
    for (const outcome of ['cut_short', 'stopped', 'failed', 'interrupted', 'pending', 'routed']) expect(canRemember(x({ outcome }), false)).toBe(false);
    expect(canRemember(x({ reply: '' }), false)).toBe(false);
    expect(canRemember(x({ session_id: '' }), false)).toBe(false);
    expect(canRemember(x(), true)).toBe(false);
  });
});

describe('rememberBody', () => {
  it('is the desktop body', () => {
    expect(rememberBody(x())).toEqual({ text: 'Tea at four.', namespace: 'shared', tier: 'project', source: 'session:s1', entities: [] });
  });
});

describe('rememberFailure', () => {
  it('says a secret was refused in the phone words', () => {
    expect(rememberFailure(new HttpError(422, 'blocked at ingest: registered-secret'))).toBe('Not remembered: it looks like it holds a secret.');
  });
  it('shows any other sentence as it comes', () => {
    expect(rememberFailure(new HttpError(422, "unknown tier 'x'"))).toBe("unknown tier 'x'");
  });
  it('says to check Knowledge when the phone cannot know', () => {
    expect(rememberFailure(new Unreachable())).toBe('Your computer did not answer. Check Knowledge before trying again.');
    expect(rememberFailure(new HttpError(500, ''))).toBe('That did not work. Check Knowledge before trying again.');
    expect(rememberFailure(new Error('boom'))).toBe('That did not work. Check Knowledge before trying again.');
  });
  it('leaves signed out to the app', () => {
    expect(rememberFailure(new SignedOut())).toBe('');
  });
});

describe('the button', () => {
  it('reads what is happening', () => {
    expect(rememberLabel(undefined)).toBe('Remember this');
    expect(rememberLabel('busy')).toBe('Remembering…');
    expect(rememberLabel('done')).toBe('Remembered');
    expect(rememberLabel({ line: 'x' })).toBe('Remember this');
  });
  it('takes one press at a time, and none once remembered', () => {
    expect(mayPress(undefined)).toBe(true);
    expect(mayPress({ line: 'x' })).toBe(true);
    expect(mayPress('busy')).toBe(false);
    expect(mayPress('done')).toBe(false);
  });
  it('waits a minute and says where it went', () => {
    expect(REMEMBER_TIMEOUT_MS).toBe(60_000);
    expect(REMEMBERED_TOAST).toBe('Remembered. It shows in Knowledge.');
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx jest src/lib/remember.test.ts`
Expected: FAIL (`./remember` not found).

- [ ] **Step 3: Write `src/lib/remember.ts`**

The secret refusal is a `HttpError` with status 422 whose `detail` starts `blocked at ingest`.

- [ ] **Step 4: Run it and see it pass**

Run: `npx jest src/lib/remember.test.ts`
Expected: PASS.

- [ ] **Step 5: Wire the thread screen**

- The screen holds `Record<string, Remembering>` keyed by session id (a ref of the same guards a second press before the state lands). A press that `mayPress` allows sets `busy`, then `load(c => c.request('POST', '/memory', rememberBody(x), { timeoutMs: REMEMBER_TIMEOUT_MS }))`. Success: `done` and `showToast(REMEMBERED_TOAST)`. Failure: `{ line: rememberFailure(e) }`, or no entry when the line is empty.
- `ExchangeView` gets `remembering?: Remembering` and `onRemember: () => void`. When `canRemember(x, !!live)`, the action row shows, beside Copy reply, a pressable with the `sparkle` icon and `rememberLabel(remembering)`, off when `!mayPress(remembering)`, at least 36 high. A `{ line }` state shows the line under the row in the danger colour, as `Refused` does.
- The action row shows when there is anything in it (Copy reply, Remember this or Set aside).

- [ ] **Step 6: Update `AGENTS.md`**

Chat: Remember this, where it shows, what it says while and after, the four failure lines, and that nothing is kept once the thread closes. Routes: `/memory` (POST `{text, namespace, tier, source, entities}`), with its 60 s limit beside the other longer limits. Layout table: `remember.ts`. Not verified yet: a real Remember this, the fact showing in Knowledge as "Remembered", a secret refused.

- [ ] **Step 7: Run every check**

Run: `npm run typecheck && npm run lint -- --no-cache && npm test`
Expected: all pass.

- [ ] **Step 8: Commit**

```bash
git add src/lib/remember.ts src/lib/remember.test.ts src/app/thread.tsx AGENTS.md
git commit -m "feat: Remember this on a thread's reply"
```
