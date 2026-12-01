// The calendar as the Events tab and the event screens see it: the events loaded (the agenda's range, plus a week
// loaded beside it for the day view), the calendars, Google's status and the events held on the phone. It belongs to
// one pairing, like the chat state, and keeps the last answer in the cache for when the computer can't be reached.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { readCache, writeCache } from '@/lib/cache';
import { baseRange, cachedBase, covers, eventsPath, mergeEvents, type Calendar, type CalStatus } from '@/lib/calendar';
import { formToBody, localZone, todayKey, type CalEvent, type DayKey, type EventBody, type EventForm } from '@/lib/dates';
import { HttpError, Unreachable } from '@/lib/http';
import { CHECKING_LINE } from '@/lib/editor';
import { flushRound } from '@/lib/flush';
import { TOO_MANY, discard, edit, hold, readOutbox, readOutboxOrThrow, writeOutbox, type Held } from '@/lib/outbox';
import { useApp } from './app';

type Range = { start: DayKey; end: DayKey };
interface Cached { events: CalEvent[]; calendars: Calendar[]; status: CalStatus | null }

export const HELD_PREFIX = 'held:';
const OFFLINE = "Your computer can't be reached. Try again when it's back.";
export const HELD_TOAST = 'Saved on your phone. It will be sent when your computer is back.';
const NOT_KEPT = "Couldn't save it on your phone.";
const NOT_CHANGED = "Couldn't change it on your phone.";

/** A save either fails with a sentence for the editor, or ends with a toast. */
export type SaveResult = { error: string } | { toast: string };

const heldId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

interface CalendarValue {
  events: CalEvent[];
  calendars: Calendar[];
  status: CalStatus | null;
  /** When the calendar last loaded (ms), from the computer or the cache. */
  loadedAt: number | null;
  held: Held[];
  refresh(range?: Range): Promise<void>;
  sync(): Promise<void>;
  find(id: string): CalEvent | Held | undefined;
  save(form: EventForm, editing?: CalEvent | Held): Promise<SaveResult>;
  remove(e: CalEvent | Held): Promise<string | null>;
  /** Send what is held on the phone: one round at a time, only while the computer answers. */
  flush(): Promise<void>;
}

const Ctx = createContext<CalendarValue | null>(null);

export function useCalendar(): CalendarValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCalendar outside CalendarProvider');
  return v;
}

export function CalendarProvider({ children }: { children: ReactNode }) {
  const { client, connection, load, pairing } = useApp();
  const [base, setBase] = useState<CalEvent[]>([]);
  const [extra, setExtra] = useState<{ range: Range; events: CalEvent[] } | null>(null);
  const [calendars, setCalendars] = useState<Calendar[]>([]);
  const [status, setStatus] = useState<CalStatus | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [held, setHeld] = useState<Held[]>([]);
  const host = pairing?.host ?? '';
  // Refreshes overlap (focus, pull, after a sync, after a save): each kind of answer is applied only when it comes
  // from the newest request of its kind, so an older answer never puts back an older list.
  const baseSeq = useRef(0);
  const weekSeq = useRef(0);
  const infoSeq = useRef(0);
  const weekAsked = useRef<Range | null>(null); // the week loaded beside the base range, read again with it
  const statusNow = useRef<CalStatus | null>(null); // for sync(), which runs right after a refresh
  const flushing = useRef(false); // one round of sending at a time
  const outboxTurn = useRef<Promise<unknown>>(Promise.resolve()); // changes to the outbox, one after another
  const online = useRef(connection === 'online');
  const liveBase = useRef(false); // a live answer for the base range has been applied: the cache never replaces it

  const readHeld = useCallback(async () => {
    if (host) setHeld(await readOutbox(host));
  }, [host]);

  // what loaded last time, shown until (or unless) the computer answers
  useEffect(() => {
    readCache<Cached>('calendar').then(c => {
      if (!c) return;
      const live = liveBase.current; // read here, not in the updater, which may run during a render
      setBase(b => cachedBase(b, c.value.events ?? [], live));
      setCalendars(l => (l.length ? l : c.value.calendars ?? []));
      if (!statusNow.current && c.value.status) {
        statusNow.current = c.value.status;
        setStatus(c.value.status);
      }
      setLoadedAt(at => at ?? c.at);
    });
    if (host) readOutbox(host).then(setHeld).catch(() => {});
  }, [host]);

  const refresh = useCallback(async (range?: Range) => {
    readHeld().catch(() => {});
    const whole = baseRange(todayKey());
    const asked = range && !covers(whole, range) ? range : null;
    if (asked) weekAsked.current = asked;
    const doBase = !asked;
    const week = asked ?? weekAsked.current;
    const bn = doBase ? ++baseSeq.current : 0;
    const wn = week ? ++weekSeq.current : 0;
    const inN = ++infoSeq.current;
    const none = Promise.resolve(null);
    const [evs, wk, cals, st] = await Promise.allSettled([
      doBase ? load(c => c.request<CalEvent[]>('GET', eventsPath(whole))) : none,
      week ? load(c => c.request<CalEvent[]>('GET', eventsPath(week))) : none,
      load(c => c.request<Calendar[]>('GET', '/calendar/calendars')),
      load(c => c.request<CalStatus>('GET', '/calendar/status')),
    ]);
    const newest = inN === infoSeq.current;
    const list = evs.status === 'fulfilled' && Array.isArray(evs.value) && bn === baseSeq.current ? evs.value : null;
    const weekList = wk.status === 'fulfilled' && Array.isArray(wk.value) && wn === weekSeq.current ? wk.value : null;
    const calList = newest && cals.status === 'fulfilled' && Array.isArray(cals.value) ? cals.value : null;
    const stat = newest && st.status === 'fulfilled' && st.value && typeof st.value === 'object' ? st.value : null;
    if (list) {
      liveBase.current = true;
      setBase(list);
    }
    if (week && weekList) setExtra({ range: week, events: weekList });
    if (calList) setCalendars(calList);
    if (stat) { statusNow.current = stat; setStatus(stat); }
    if (list || weekList || calList || stat) setLoadedAt(Date.now());
    // only the agenda's range is cached: a week visited elsewhere is not what the offline agenda shows
    if (list) {
      const prev = await readCache<Cached>('calendar');
      if (bn === baseSeq.current) {
        await writeCache<Cached>('calendar', {
          events: list,
          calendars: calList ?? prev?.value.calendars ?? [],
          status: stat ?? prev?.value.status ?? null,
        });
      }
    }
  }, [load, readHeld]);

  // POST /calendar/sync waits for Google's whole run, so it goes outside load() with a long timeout: its failure
  // never marks the computer unreachable.
  const sync = useCallback(async () => {
    // the status as the last refresh read it, not as this render saw it
    if (!client || statusNow.current?.google.state !== 'connected') return;
    try {
      await client.request('POST', '/calendar/sync', {}, { timeoutMs: 60_000 });
    } catch {
      // shown by the sync line once the status is read again
    }
    await refresh();
  }, [client, refresh]);

  const events = extra ? mergeEvents(base, extra.events) : base;

  const find = (id: string): CalEvent | Held | undefined =>
    id.startsWith(HELD_PREFIX) ? held.find(h => h.id === id.slice(HELD_PREFIX.length)) : events.find(e => e.id === id);

  // Every change to the outbox (holding, editing, discarding, a round of sending) runs here, one after another, on
  // the outbox as stored at that moment: the list written, null when it could not be written (a change that returns
  // the list it was given writes nothing). Throws when the outbox can't be read.
  const update = useCallback((change: (items: Held[]) => Held[]): Promise<Held[] | null> => {
    const run = outboxTurn.current.then(async () => {
      const now = await readOutboxOrThrow(host);
      const next = change(now);
      if (next === now) return now;
      return (await writeOutbox(host, next)) ? next : null;
    });
    outboxTurn.current = run.catch(() => {});
    return run;
  }, [host]);

  // Keep a new event on the phone: `waiting` when it was never sent, `checking` when a POST may have landed.
  const keep = async (body: EventBody, state: 'waiting' | 'checking'): Promise<SaveResult> => {
    let full = false;
    let next: Held[] | null;
    try {
      next = await update(now => {
        const r = hold(now, body, state, Date.now(), heldId());
        if (r !== TOO_MANY) return r;
        full = true;
        return now;
      });
    } catch {
      return { error: NOT_KEPT };
    }
    if (full) return { error: TOO_MANY };
    if (!next) return { error: NOT_KEPT };
    setHeld(next);
    return { toast: HELD_TOAST };
  };

  const save = async (form: EventForm, editing?: CalEvent | Held): Promise<SaveResult> => {
    const heldEdit = !!editing && 'body' in editing;
    if (heldEdit && editing.state === 'checking') return { error: CHECKING_LINE };
    const real = editing && !('body' in editing) ? editing : undefined;
    // a timed existing event keeps its own zone; a new or all-day one takes the phone's
    const own = real ? (real.all_day ? undefined : real.tz) : heldEdit ? (editing.body.all_day ? undefined : editing.body.tz) : undefined;
    const body = formToBody(form, localZone(), own || undefined);
    if (heldEdit) {
      // as stored now: a round of sending may have changed it since this screen read it
      let why = '';
      let next: Held[] | null;
      try {
        next = await update(now => {
          const cur = now.find(h => h.id === editing.id);
          // discarded, or sent and dropped, while the editor was open
          if (!cur) why = 'This event is no longer there.';
          else if (cur.state === 'checking') why = CHECKING_LINE;
          return why ? now : edit(now, editing.id, body);
        });
      } catch {
        return { error: NOT_CHANGED };
      }
      if (why) return { error: why };
      if (!next) return { error: NOT_CHANGED };
      setHeld(next);
      return { toast: 'Event saved.' };
    }
    if (!real && connection !== 'online') return keep(body, 'waiting');
    try {
      await load(c => real
        ? c.request('PUT', '/calendar/events/' + encodeURIComponent(real.id), body)
        : c.request('POST', '/calendar/events', body));
    } catch (err) {
      if (err instanceof HttpError) return { error: err.detail || "The event couldn't be saved." };
      // the request may have reached the computer: held as `checking`, it is looked for before it is sent again
      if (err instanceof Unreachable) return real ? { error: OFFLINE } : keep(body, 'checking');
      return { error: "The event couldn't be saved." };
    }
    await refresh().catch(() => {});
    return { toast: real ? 'Event saved.' : 'Event added.' };
  };

  const remove = async (e: CalEvent | Held): Promise<string | null> => {
    if ('body' in e) {
      let next: Held[] | null;
      try {
        next = await update(now => discard(now, e.id));
      } catch {
        return NOT_CHANGED;
      }
      if (!next) return NOT_CHANGED;
      setHeld(next);
      return null;
    }
    try {
      await load(c => c.request('DELETE', '/calendar/events/' + encodeURIComponent(e.id)));
    } catch (err) {
      if (err instanceof HttpError) return err.detail || "The event couldn't be deleted.";
      if (err instanceof Unreachable) return "Your computer can't be reached. Try again when it's back.";
      return "The event couldn't be deleted.";
    }
    await refresh().catch(() => {});
    return null;
  };

  const flush = useCallback(async () => {
    if (!host || flushing.current || !online.current) return;
    flushing.current = true;
    try {
      const round = await flushRound({
        // `/health` answers a bare `{ok: true}`; anything else (Tailscale's page, an empty body) is not the computer
        reach: async () => {
          const h = await load(c => c.request<{ ok?: unknown } | null>('GET', '/health'));
          if (!h || typeof h !== 'object' || h.ok !== true) throw new Unreachable();
        },
        read: () => readOutboxOrThrow(host),
        update,
        list: path => load(c => c.request<CalEvent[]>('GET', path)),
        post: async b => { await load(c => c.request('POST', '/calendar/events', b)); },
      }, localZone());
      // as stored now, not as the round left it: something may have been held meanwhile
      if (round.items) await readOutboxOrThrow(host).then(setHeld, () => {});
      if (round.changed) await refresh().catch(() => {});
    } finally {
      flushing.current = false;
    }
  }, [host, load, refresh, update]);

  // send when the computer comes back, and when the app comes to the foreground (the Events tab sends on focus)
  useEffect(() => {
    online.current = connection === 'online';
    if (connection === 'online') flush().catch(() => {});
  }, [connection, flush]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s === 'active') flush().catch(() => {}); });
    return () => sub.remove();
  }, [flush]);

  const value: CalendarValue = {
    events, calendars, status, loadedAt, held, refresh, sync, find,
    save,
    remove,
    flush,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
