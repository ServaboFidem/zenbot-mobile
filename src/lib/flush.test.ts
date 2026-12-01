import type { CalEvent, EventBody } from './dates';
import { flushRound, lookRange, NOT_ADDED, type FlushDeps } from './flush';
import { HttpError, SignedOut, Unreachable } from './http';
import type { Held } from './outbox';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const body = (title: string): EventBody => ({
  title, location: '', description: '', all_day: false, start: '2026-12-02T17:00:00Z', end: '2026-12-02T18:00:00Z', tz: 'UTC',
});
const held = (id: string, state: Held['state'], heldAt = 1, error = ''): Held => ({ id, body: body(id), heldAt, state, error });
const live = (b: EventBody): CalEvent => ({
  ...b, id: 'x', origin: 'local', calendar_id: '', calendar_name: '', series_id: '', editable: true, google_id: '', dirty: false, push_error: '',
});

// An outbox in memory, the harness as a script of answers, and a record of what was asked.
function harness(start: Held[], opts: {
  list?: (path: string) => CalEvent[] | null | undefined | Error; post?: (b: EventBody) => Error | null; writeFails?: number[]; reach?: () => Error | null;
} = {}) {
  let store = start;
  let writes = 0;
  let reaches = 0;
  const posts: string[] = [];
  const lists: string[] = [];
  const deps: FlushDeps = {
    reach: async () => {
      reaches += 1;
      const e = opts.reach?.();
      if (e) throw e;
    },
    read: async () => store,
    update: async change => {
      writes += 1;
      if (opts.writeFails?.includes(writes)) return null;
      store = change(store);
      return store;
    },
    list: async path => {
      lists.push(path);
      const r = opts.list ? opts.list(path) : [];
      if (r instanceof Error) throw r;
      return r as CalEvent[];
    },
    post: async b => {
      posts.push(b.title);
      const e = opts.post?.(b);
      if (e) throw e;
    },
  };
  return { deps, posts, lists, stored: () => store, reaches: () => reaches };
}

test('a checking item that is already on the computer is dropped without a POST', async () => {
  const h = harness([held('a', 'checking')], { list: () => [live(body('a'))] });
  const out = await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual([]);
  expect(h.lists).toHaveLength(1);
  expect(h.stored()).toEqual([]);
  expect(out).toEqual({ items: [], changed: true, stopped: false });
});

test('a checking item that is not there is POSTed and dropped', async () => {
  const h = harness([held('a', 'checking')], { list: () => [live({ ...body('a'), end: '2026-12-02T19:00:00Z' })] });
  const out = await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual(['a']);
  expect(h.stored()).toEqual([]);
  expect(out.changed).toBe(true);
});

test('a waiting item POSTed OK is dropped, with no look first', async () => {
  const h = harness([held('a', 'waiting')]);
  await flushRound(h.deps, 'UTC');
  expect(h.lists).toEqual([]);
  expect(h.posts).toEqual(['a']);
  expect(h.stored()).toEqual([]);
});

test('a waiting item is marked checking before its POST leaves', async () => {
  const seen: Held['state'][] = [];
  const h = harness([held('a', 'waiting')]);
  const post = h.deps.post;
  h.deps.post = async b => { seen.push((await h.deps.read())[0].state); return post(b); };
  await flushRound(h.deps, 'UTC');
  expect(seen).toEqual(['checking']);
});

test('a 422 makes the item refused with the harness sentence, and the round goes on', async () => {
  const h = harness([held('a', 'waiting', 1), held('b', 'waiting', 2)], {
    post: b => (b.title === 'a' ? new HttpError(422, 'The end must be after the start.') : null),
  });
  const out = await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual(['a', 'b']);
  expect(h.stored()).toEqual([{ ...held('a', 'refused', 1), error: 'The end must be after the start.' }]);
  expect(out.stopped).toBe(false);
});

test('a 422 with no sentence still says why', async () => {
  const h = harness([held('a', 'waiting')], { post: () => new HttpError(422, '') });
  await flushRound(h.deps, 'UTC');
  expect(h.stored()[0]).toMatchObject({ state: 'refused', error: NOT_ADDED });
});

test('Unreachable mid-round stops and leaves the rest', async () => {
  const h = harness([held('a', 'waiting', 1), held('b', 'waiting', 2), held('c', 'checking', 3)], {
    post: b => (b.title === 'b' ? new Unreachable() : null),
  });
  const out = await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual(['a', 'b']);
  expect(h.lists).toEqual([]);
  expect(h.stored()).toEqual([held('b', 'checking', 2), held('c', 'checking', 3)]);
  expect(out).toEqual({ items: h.stored(), changed: true, stopped: true });
});

test('a waiting item whose POST throws Unreachable becomes checking', async () => {
  const h = harness([held('a', 'waiting')], { post: () => new Unreachable() });
  await flushRound(h.deps, 'UTC');
  expect(h.stored()).toEqual([held('a', 'checking')]);
});

test('a checking item whose look cannot be made stays as it was, and nothing is POSTed', async () => {
  const h = harness([held('a', 'checking'), held('b', 'waiting', 2)], { list: () => new Unreachable() });
  const out = await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual([]);
  expect(h.stored()).toEqual([held('a', 'checking'), held('b', 'waiting', 2)]);
  expect(out.stopped).toBe(true);
});

test('signed out stops everything', async () => {
  const h = harness([held('a', 'waiting', 1), held('b', 'waiting', 2)], { post: () => new SignedOut() });
  const out = await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual(['a']);
  expect(out.stopped).toBe(true);
});

test('a failed write stops the round and keeps what was there before that item', async () => {
  const h = harness([held('a', 'waiting', 1), held('b', 'waiting', 2)], { writeFails: [1] });
  const out = await flushRound(h.deps, 'UTC');
  // marking a as checking (write 1) failed: nothing is POSTed, nothing changed
  expect(h.posts).toEqual([]);
  expect(h.stored()).toEqual([held('a', 'waiting', 1), held('b', 'waiting', 2)]);
  expect(out).toEqual({ items: h.stored(), changed: false, stopped: true });
});

test('a write that fails after a send keeps the item as it was before that item', async () => {
  const h = harness([held('a', 'waiting', 1), held('b', 'waiting', 2)], { writeFails: [2] });
  const out = await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual(['a']);
  // the mark (write 1) held, the drop (write 2) did not: a is looked for next time, never sent twice
  expect(h.stored()).toEqual([held('a', 'checking', 1), held('b', 'waiting', 2)]);
  expect(out.stopped).toBe(true);
});

test('oldest first, refused items are left alone', async () => {
  const h = harness([held('c', 'waiting', 3), held('r', 'refused', 0, 'No'), held('a', 'waiting', 1), held('b', 'waiting', 2)]);
  await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual(['a', 'b', 'c']);
  expect(h.stored()).toEqual([held('r', 'refused', 0, 'No')]);
});

test('an item discarded or edited during the round is taken as it is now', async () => {
  const h = harness([held('a', 'waiting', 1), held('b', 'waiting', 2)]);
  const post = h.deps.post;
  h.deps.post = async b => {
    await post(b);
    // while a was out, the owner discarded b
    if (b.title === 'a') await h.deps.update(now => now.filter(x => x.id !== 'b'));
  };
  await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual(['a']);
  expect(h.stored()).toEqual([]);
});

test('an edit that lands just before the mark is the body sent', async () => {
  const h = harness([held('a', 'waiting')]);
  const update = h.deps.update;
  let first = true;
  h.deps.update = async change => {
    if (first) { first = false; await update(now => now.map(x => ({ ...x, body: body('a2') }))); }
    return update(change);
  };
  await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual(['a2']);
});

test('nothing held: nothing asked, nothing changed', async () => {
  const h = harness([]);
  expect(await flushRound(h.deps, 'UTC')).toEqual({ items: [], changed: false, stopped: false });
  expect(h.posts).toEqual([]);
  expect(h.reaches()).toBe(0);
});

test('a list answer that is not a list is "can\'t tell": no POST, the item stays checking', async () => {
  for (const answer of [null, undefined]) {
    const h = harness([held('a', 'checking'), held('b', 'waiting', 2)], { list: () => answer });
    const out = await flushRound(h.deps, 'UTC');
    expect(h.posts).toEqual([]);
    expect(h.stored()).toEqual([held('a', 'checking'), held('b', 'waiting', 2)]);
    expect(out.stopped).toBe(true);
  }
});

test('the computer not answering its health check: nothing is marked and nothing is POSTed', async () => {
  const h = harness([held('a', 'waiting', 1), held('b', 'checking', 2)], { reach: () => new Unreachable() });
  const out = await flushRound(h.deps, 'UTC');
  expect(h.reaches()).toBe(1);
  expect(h.posts).toEqual([]);
  expect(h.lists).toEqual([]);
  expect(h.stored()).toEqual([held('a', 'waiting', 1), held('b', 'checking', 2)]);
  expect(out).toEqual({ items: h.stored(), changed: false, stopped: true });
});

test('the health check is made once a round, before anything is marked', async () => {
  const order: string[] = [];
  const h = harness([held('a', 'waiting', 1), held('b', 'waiting', 2)]);
  const { reach, update } = h.deps;
  h.deps.reach = async () => { order.push('reach'); return reach(); };
  h.deps.update = async c => { order.push('write'); return update(c); };
  await flushRound(h.deps, 'UTC');
  expect(h.reaches()).toBe(1);
  expect(order[0]).toBe('reach');
  expect(order.filter(x => x === 'reach')).toHaveLength(1);
});

test('a 400 (or any 4xx but 422) on the POST makes the item refused with the harness sentence', async () => {
  const h = harness([held('a', 'waiting', 1), held('b', 'waiting', 2)], {
    post: b => (b.title === 'a' ? new HttpError(400, 'Bad dates.') : b.title === 'b' ? new HttpError(404, '') : null),
  });
  const out = await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual(['a', 'b']);
  expect(h.stored()).toEqual([{ ...held('a', 'refused', 1), error: 'Bad dates.' }, { ...held('b', 'refused', 2), error: NOT_ADDED }]);
  expect(out.stopped).toBe(false);
});

test('a 500 on the POST stops the round, the item stays checking', async () => {
  const h = harness([held('a', 'waiting', 1), held('b', 'waiting', 2)], { post: () => new HttpError(500, 'Boom.') });
  const out = await flushRound(h.deps, 'UTC');
  expect(h.posts).toEqual(['a']);
  expect(h.stored()).toEqual([held('a', 'checking', 1), held('b', 'waiting', 2)]);
  expect(out.stopped).toBe(true);
});

describe('lookRange', () => {
  test('a day either side of the event days, end exclusive', () => {
    expect(lookRange(body('a'), 'UTC')).toEqual({ start: '2026-12-01', end: '2026-12-04' });
  });
  test('an evening event west of UTC is in the range the harness compares in UTC', () => {
    // 23:30 on the 2nd in New York is 04:30 on the 3rd in UTC: the harness's `start < end-key` needs the 4th
    const b = { ...body('a'), start: '2026-12-03T04:30:00Z', end: '2026-12-03T05:30:00Z', tz: 'America/New_York' };
    const r = lookRange(b, 'America/New_York');
    expect(r.end > '2026-12-03').toBe(true);
    expect(r.start <= '2026-12-03').toBe(true);
  });
  test('all-day: exclusive end kept, a day either side', () => {
    const b = { ...body('a'), all_day: true, start: '2026-12-02', end: '2026-12-04', tz: '' };
    expect(lookRange(b, 'UTC')).toEqual({ start: '2026-12-01', end: '2026-12-05' });
  });
});
