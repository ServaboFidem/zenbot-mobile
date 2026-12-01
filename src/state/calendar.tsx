// The calendar as the Events tab and the event screens see it: the events loaded (the agenda's range, plus a week
// loaded beside it for the day view), the calendars, Google's status and the events held on the phone. It belongs to
// one pairing, like the chat state, and keeps the last answer in the cache for when the computer can't be reached.

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { readCache, writeCache } from '@/lib/cache';
import { baseRange, covers, eventsPath, mergeEvents, type Calendar, type CalStatus } from '@/lib/calendar';
import { todayKey, type CalEvent, type DayKey, type EventForm } from '@/lib/dates';
import { readOutbox, type Held } from '@/lib/outbox';
import { useApp } from './app';

type Range = { start: DayKey; end: DayKey };
interface Cached { events: CalEvent[]; calendars: Calendar[]; status: CalStatus | null }

export const HELD_PREFIX = 'held:';
const NOT_BUILT = 'Not built yet.';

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
  /** null when saved, else the sentence to show. */
  save(form: EventForm, editing?: CalEvent | Held): Promise<string | null>;
  remove(e: CalEvent | Held): Promise<string | null>;
}

const Ctx = createContext<CalendarValue | null>(null);

export function useCalendar(): CalendarValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCalendar outside CalendarProvider');
  return v;
}

export function CalendarProvider({ children }: { children: ReactNode }) {
  const { client, load, pairing } = useApp();
  const [base, setBase] = useState<CalEvent[]>([]);
  const [extra, setExtra] = useState<{ range: Range; events: CalEvent[] } | null>(null);
  const [calendars, setCalendars] = useState<Calendar[]>([]);
  const [status, setStatus] = useState<CalStatus | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [held, setHeld] = useState<Held[]>([]);
  const host = pairing?.host ?? '';

  const readHeld = useCallback(async () => {
    if (host) setHeld(await readOutbox(host));
  }, [host]);

  // what loaded last time, shown until (or unless) the computer answers
  useEffect(() => {
    readCache<Cached>('calendar').then(c => {
      if (!c) return;
      setBase(b => (b.length ? b : c.value.events ?? []));
      setCalendars(l => (l.length ? l : c.value.calendars ?? []));
      setStatus(s => s ?? c.value.status ?? null);
      setLoadedAt(at => at ?? c.at);
    });
    if (host) readOutbox(host).then(setHeld);
  }, [host]);

  const refresh = useCallback(async (range?: Range) => {
    readHeld().catch(() => {});
    const whole = baseRange(todayKey());
    const week = range && !covers(whole, range) ? range : null;
    const [evs, cals, st] = await Promise.allSettled([
      load(c => c.request<CalEvent[]>('GET', eventsPath(week ?? whole))),
      load(c => c.request<Calendar[]>('GET', '/calendar/calendars')),
      load(c => c.request<CalStatus>('GET', '/calendar/status')),
    ]);
    const list = evs.status === 'fulfilled' && Array.isArray(evs.value) ? evs.value : null;
    const calList = cals.status === 'fulfilled' && Array.isArray(cals.value) ? cals.value : null;
    const stat = st.status === 'fulfilled' && st.value && typeof st.value === 'object' ? st.value : null;
    if (list && week) setExtra({ range: week, events: list });
    else if (list) setBase(list);
    if (calList) setCalendars(calList);
    if (stat) setStatus(stat);
    if (list || calList || stat) {
      setLoadedAt(Date.now());
      // only the agenda's range is cached: a week visited elsewhere is not what the offline agenda shows
      if (!week) {
        readCache<Cached>('calendar').then(prev => writeCache<Cached>('calendar', {
          events: list ?? prev?.value.events ?? [],
          calendars: calList ?? prev?.value.calendars ?? [],
          status: stat ?? prev?.value.status ?? null,
        }));
      }
    }
  }, [load, readHeld]);

  // POST /calendar/sync waits for Google's whole run, so it goes outside load() with a long timeout: its failure
  // never marks the computer unreachable.
  const sync = useCallback(async () => {
    if (!client || status?.google.state !== 'connected') return;
    try {
      await client.request('POST', '/calendar/sync', {}, { timeoutMs: 60_000 });
    } catch {
      // shown by the sync line once the status is read again
    }
    await refresh();
  }, [client, status, refresh]);

  const events = extra ? mergeEvents(base, extra.events) : base;

  const find = (id: string): CalEvent | Held | undefined =>
    id.startsWith(HELD_PREFIX) ? held.find(h => h.id === id.slice(HELD_PREFIX.length)) : events.find(e => e.id === id);

  const value: CalendarValue = {
    events, calendars, status, loadedAt, held, refresh, sync, find,
    save: async () => NOT_BUILT,
    remove: async () => NOT_BUILT,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
