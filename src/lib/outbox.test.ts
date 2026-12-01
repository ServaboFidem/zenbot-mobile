import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CalEvent, EventBody } from './dates';
import { OUTBOX_MAX, TOO_MANY, asEvent, discard, dropOutbox, edit, hold, matchSent, readOutbox, readOutboxOrThrow, unsentLine, unsentCount, writeOutbox, type Held } from './outbox';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const body: EventBody = { title: 'Lunch', location: '', description: '', all_day: false, start: '2026-12-02T17:00:00Z', end: '2026-12-02T18:00:00Z', tz: 'UTC' };
const held = (id: string, state: Held['state'] = 'waiting', error = ''): Held => ({ id, body, heldAt: 1, state, error });

beforeEach(async () => { await AsyncStorage.clear(); });

test('hold appends with the state', () => {
  const out = hold([held('a')], body, 'checking', 5, 'b');
  expect(out).toEqual([held('a'), { id: 'b', body, heldAt: 5, state: 'checking', error: '' }]);
});
test('the 51st is refused', () => {
  const full = Array.from({ length: OUTBOX_MAX }, (_, i) => held(String(i)));
  expect(hold(full, body, 'waiting', 1, 'x')).toBe(TOO_MANY);
});
test('edit of a refused item makes it waiting', () => {
  const nb = { ...body, title: 'Dinner' };
  const items = [held('a', 'refused', 'No')];
  const out = edit(items, 'a', nb) as Held[];
  expect(out[0]).toEqual({ ...held('a'), body: nb, state: 'waiting', error: '' });
  expect(items[0].state).toBe('refused');
});
test('discard', () => {
  expect(discard([held('a'), held('b')], 'a')).toEqual([held('b')]);
});
test('matchSent', () => {
  const live = (o: Partial<CalEvent>) => [{ ...asEvent(held('a')), ...o }] as CalEvent[];
  expect(matchSent(held('a'), live({}))).toBe(true);
  expect(matchSent(held('a'), live({ title: 'Other' }))).toBe(false);
  expect(matchSent(held('a'), live({ end: '2026-12-02T19:00:00Z' }))).toBe(false);
});
test('matchSent strips titles as the harness does (Python str.strip)', () => {
  const with_ = (title: string): Held => ({ ...held('a'), body: { ...body, title } });
  const live = (title: string) => [{ ...asEvent(held('a')), title }] as CalEvent[];
  // the harness stored "Lunch" for a title that ended in NEL, a file separator or an ideographic space
  for (const end of ['\x85', '\x1c', '\x1f', '\u3000', '\u00a0', ' \t\n']) expect(matchSent(with_('Lunch' + end), live('Lunch'))).toBe(true);
  expect(matchSent(with_('\x1eLunch\u2029'), live('Lunch'))).toBe(true);
  // not whitespace to Python: kept
  expect(matchSent(with_('Lunch\ufeff'), live('Lunch'))).toBe(false);
  expect(matchSent(with_('Lunch\u200b'), live('Lunch'))).toBe(false);
});
test('asEvent', () => {
  const e = asEvent(held('a', 'refused', 'No'));
  expect(e).toMatchObject({ id: 'held:a', editable: false, origin: 'local', held: 'refused', heldError: 'No', title: 'Lunch' });
});
test('storage', async () => {
  await writeOutbox('a', [held('x')]);
  expect(await readOutbox('a')).toEqual([held('x')]);
  expect(await readOutbox('b')).toEqual([]);
  expect(await unsentCount()).toBe(1);
  await dropOutbox();
  expect(await unsentCount()).toBe(0);
});

test('writeOutbox returns false when the store fails', async () => {
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
  expect(await writeOutbox('a', [held('x')])).toBe(false);
  expect(await writeOutbox('a', [held('x')])).toBe(true);
});
test('edit keeps a checking item checking', () => {
  const nb = { ...body, title: 'Dinner' };
  expect(edit([held('a', 'checking')], 'a', nb)[0]).toMatchObject({ state: 'checking', body: nb });
});
test('a damaged list reads back without the bad elements', async () => {
  await AsyncStorage.setItem('openzenbot.outbox', JSON.stringify({ host: 'a', items: [null, { id: 'z', state: 'waiting', heldAt: 1 }, held('ok')] }));
  expect(await readOutbox('a')).toEqual([held('ok')]);
});

test('readOutboxOrThrow throws when storage fails; readOutbox answers none', async () => {
  await writeOutbox('h', [held('a')]);
  // the mock's getItem is a jest.fn: fail the next two reads only
  (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error('disk')).mockRejectedValueOnce(new Error('disk'));
  await expect(readOutboxOrThrow('h')).rejects.toThrow('disk');
  expect(await readOutbox('h')).toEqual([]);
  expect(await readOutboxOrThrow('h')).toEqual([held('a')]);
  expect(await readOutboxOrThrow('other')).toEqual([]);
});

test('unsentLine', () => {
  expect(unsentLine(1)).toBe('1 event you added on this phone was not sent.');
  expect(unsentLine(3)).toBe('3 events you added on this phone were not sent.');
});
