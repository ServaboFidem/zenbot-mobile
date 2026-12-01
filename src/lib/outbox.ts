// New calendar events added while the computer could not be reached, kept until they are sent.
// Not under cache.ts's prefix: sign-out clears the cache before the signed-out screen counts unsent events.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CalEvent, EventBody } from './dates';

const KEY = 'openzenbot.outbox';
export const OUTBOX_MAX = 50;
export const TOO_MANY = 'Too many events are waiting to be sent.';

export type HeldState = 'waiting' | 'checking' | 'refused';
export interface Held { id: string; body: EventBody; heldAt: number; state: HeldState; error: string }
export interface Outbox { host: string; items: Held[] }

const STATES = ['waiting', 'checking', 'refused'];
const isHeld = (h: unknown): h is Held => {
  const x = h as Held | null;
  return !!x && typeof x === 'object' && typeof x.id === 'string' && !!x.body && typeof x.body === 'object'
    && STATES.includes(x.state) && typeof x.heldAt === 'number';
};

// Throws when storage can't be read; a stored value that isn't an outbox is none.
async function loadOrThrow(): Promise<Outbox | null> {
  const raw = await AsyncStorage.getItem(KEY);
  let v;
  try {
    v = raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
  if (!v || typeof v.host !== 'string' || !Array.isArray(v.items)) return null;
  return { host: v.host, items: v.items.filter(isHeld) };
}

const load = (): Promise<Outbox | null> => loadOrThrow().catch(() => null);

export async function readOutbox(host: string): Promise<Held[]> {
  const o = await load();
  return o && o.host === host ? o.items : [];
}

/** As readOutbox, but a read that fails throws instead of answering none: for code that writes back what it read. */
export async function readOutboxOrThrow(host: string): Promise<Held[]> {
  const o = await loadOrThrow();
  return o && o.host === host ? o.items : [];
}

// True when written: the caller must show an error on false, or the held event is silently lost.
export async function writeOutbox(host: string, items: Held[]): Promise<boolean> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ host, items }));
    return true;
  } catch {
    return false;
  }
}

export async function unsentCount(): Promise<number> {
  return (await load())?.items.length ?? 0;
}

export const unsentLine = (n: number): string =>
  n === 1 ? '1 event you added on this phone was not sent.' : `${n} events you added on this phone were not sent.`;

export async function dropOutbox(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    // nothing to drop
  }
}

export function hold(items: Held[], body: EventBody, state: 'waiting' | 'checking', now: number, id: string): Held[] | typeof TOO_MANY {
  if (items.length >= OUTBOX_MAX) return TOO_MANY;
  return [...items, { id, body, heldAt: now, state, error: '' }];
}

export const edit = (items: Held[], id: string, body: EventBody): Held[] =>
  items.map(h => (h.id !== id ? h : h.state === 'refused' ? { ...h, body, state: 'waiting', error: '' } : { ...h, body }));

export const discard = (items: Held[], id: string): Held[] => items.filter(h => h.id !== id);

// Python's whitespace (str.isspace), which the harness strips from a title before storing it. JS's \s differs: it
// lacks \x1c-\x1f and \x85 and has \ufeff.
const PY_SPACE = '\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const PY_STRIP = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, 'g');
export const pyStrip = (s: string): string => s.replace(PY_STRIP, '');

// `live` must be harness events only, never asEvent output.
export const matchSent = (h: Held, live: CalEvent[]): boolean => {
  const title = pyStrip(h.body.title);
  return live.some(e => pyStrip(e.title) === title && e.all_day === h.body.all_day && e.start === h.body.start && e.end === h.body.end);
};

export function asEvent(h: Held): CalEvent & { held: HeldState; heldError: string } {
  return {
    ...h.body, id: 'held:' + h.id, origin: 'local', calendar_id: '', calendar_name: '', series_id: '',
    editable: false, google_id: '', dirty: false, push_error: '', held: h.state, heldError: h.error,
  };
}
