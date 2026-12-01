// One round of sending the events held on the phone, oldest first, never making a second copy on the computer.
// An item is marked `checking` (and that written) before its POST leaves: from then on, whatever happens to the
// answer or to the app, it is first looked for on the computer before it is sent again. Every change goes through
// `update`, on the outbox as stored at that moment, so an edit or a discard made while a request is out is kept.

import { addDays, eventDays, type CalEvent, type DayKey, type EventBody } from './dates';
import { eventsPath } from './calendar';
import { HttpError } from './http';
import { discard, matchSent, type Held } from './outbox';

export const NOT_ADDED = "The event couldn't be added.";

export interface FlushDeps {
  /** One cheap request that the computer answers (GET /health); throws when it doesn't. Made once a round, before
   *  anything is marked, so a stale "online" never turns waiting items into checking ones. */
  reach(): Promise<void>;
  /** The outbox as stored now; throws when it can't be read (never answers an empty list for a failed read). */
  read(): Promise<Held[]>;
  /** Change the outbox as stored now and write it: the list written, or null when it could not be written.
   *  Throws when it can't be read. The caller runs these one at a time with its own changes. */
  update(change: (items: Held[]) => Held[]): Promise<Held[] | null>;
  /** GET a calendar path: harness events only. */
  list(path: string): Promise<CalEvent[]>;
  post(body: EventBody): Promise<void>;
}

export interface Round {
  /** The outbox as last written (or as read, when nothing was); null when it could not be read at all. */
  items: Held[] | null;
  /** Something was sent or found already on the computer: the calendar should be read again. */
  changed: boolean;
  /** The round ended early: the computer, the sign-in or the phone's storage failed. */
  stopped: boolean;
}

// The harness compares a timed event's UTC instants with the day keys as strings, so an event's local days can sit
// a day off its UTC ones: ask a day wider on each side, as the desktop does. The match is exact, so more is harmless.
export function lookRange(b: EventBody, zone: string): { start: DayKey; end: DayKey } {
  const days = eventDays(b, zone);
  const first = days[0] ?? (b.start.slice(0, 10) as DayKey);
  const last = days[days.length - 1] ?? first;
  return { start: addDays(first, -1), end: addDays(last, 2) };
}

// The harness refused this event and will refuse it again: any 4xx but a request timeout or a rate limit, which say
// nothing about the event. A 5xx may have come after the event was stored.
const refuses = (status: number): boolean => status >= 400 && status < 500 && status !== 408 && status !== 429;

const mark = (items: Held[], id: string, patch: Partial<Held>): Held[] => items.map(x => (x.id === id ? { ...x, ...patch } : x));

export async function flushRound(deps: FlushDeps, zone: string): Promise<Round> {
  let items: Held[];
  try {
    items = await deps.read();
  } catch {
    return { items: null, changed: false, stopped: true };
  }
  let changed = false;
  const order = items.filter(h => h.state !== 'refused').sort((a, b) => a.heldAt - b.heldAt).map(h => h.id);

  const save = async (change: (now: Held[]) => Held[]): Promise<boolean> => {
    const next = await deps.update(change);
    if (!next) return false;
    items = next;
    return true;
  };
  const stop = (): Round => ({ items, changed, stopped: true });
  if (!order.length) return { items, changed, stopped: false };

  try {
    await deps.reach();
  } catch {
    return stop(); // nothing was marked or sent
  }

  for (const id of order) {
    try {
      if (!(await one(id))) return stop();
    } catch {
      return stop(); // the outbox could not be read
    }
  }
  return { items, changed, stopped: false };

  // false when the round must stop
  async function one(id: string): Promise<boolean> {
    items = await deps.read();
    const h = items.find(x => x.id === id);
    if (!h || h.state === 'refused') return true; // discarded, or refused, since the round began

    if (h.state === 'checking') {
      let got: unknown;
      try {
        got = await deps.list(eventsPath(lookRange(h.body, zone)));
      } catch {
        return false; // can't tell whether it landed: never send it blind
      }
      // an answer that is not a list (an empty or non-JSON body) says nothing about what is there
      if (!Array.isArray(got)) return false;
      if (matchSent(h, got as CalEvent[])) {
        if (!(await save(now => discard(now, id)))) return false;
        changed = true;
        return true;
      }
    } else if (!(await save(now => mark(now, id, { state: 'checking' })))) {
      return false; // not marked, so not sent
    }
    // the body as marked: an edit made just before the mark is the one sent (once marked, it can't be edited)
    const out = items.find(x => x.id === id);
    if (!out) return true;

    try {
      await deps.post(out.body);
    } catch (err) {
      if (err instanceof HttpError && refuses(err.status)) {
        return save(now => mark(now, id, { state: 'refused', error: err.detail || NOT_ADDED }));
      }
      // Unreachable, signed out, a 5xx, a timeout or a rate limit: it may have landed, and it stays `checking`
      items = await deps.read().catch(() => items);
      return false;
    }
    if (!(await save(now => discard(now, id)))) return false;
    changed = true;
    return true;
  }
}
