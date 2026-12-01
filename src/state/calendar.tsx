// The calendar as the Events tab and the event screens see it: the events loaded (the agenda's range, plus a week
// loaded beside it for the day view), the calendars, Google's status and the events held on the phone. It belongs to
// one pairing, like the chat state, and keeps the last answer in the cache for when the computer can't be reached.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { readCache, writeCache } from '@/lib/cache';
import { baseRange, covers, eventsPath, mergeEvents, type Calendar, type CalStatus } from '@/lib/calendar';
import { formToBody, localZone, todayKey, type CalEvent, type DayKey, type EventForm } from '@/lib/dates';
import { HttpError, Unreachable } from '@/lib/http';
import { CHECKING_LINE } from '@/lib/editor';
import { discard, edit, readOutbox, writeOutbox, type Held } from '@/lib/outbox';
import { useApp } from './app';

type Range = { start: DayKey; end: DayKey };
interface Cached { events: CalEvent[]; calendars: Calendar[]; status: CalStatus | null }

export const HELD_PREFIX = 'held:';
const OFFLINE = "Your computer can't be reached. Try again when it's back.";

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
  // Refreshes overlap (focus, pull, after a sync, after a save): each kind of answer is applied only when it comes
  // from the newest request of its kind, so an older answer never puts back an older list.
  const baseSeq = useRef(0);
  const weekSeq = useRef(0);
  const infoSeq = useRef(0);
  const weekAsked = useRef<Range | null>(null); // the week loaded beside the base range, read again with it
  const statusNow = useRef<CalStatus | null>(null); // for sync(), which runs right after a refresh

  const readHeld = useCallback(async () => {
    if (host) setHeld(await readOutbox(host));
  }, [host]);

  // what loaded last time, shown until (or unless) the computer answers
  useEffect(() => {
    readCache<Cached>('calendar').then(c => {
      if (!c) return;
      setBase(b => (b.length ? b : c.value.events ?? []));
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
    if (list) setBase(list);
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

  const save = async (form: EventForm, editing?: CalEvent | Held): Promise<string | null> => {
    const heldEdit = !!editing && 'body' in editing;
    if (heldEdit && editing.state === 'checking') return CHECKING_LINE;
    // discarded, or sent and dropped, while the editor was open
    if (heldEdit && !held.some(h => h.id === editing.id)) return 'This event is no longer there.';
    const real = editing && !('body' in editing) ? editing : undefined;
    // a timed existing event keeps its own zone; a new or all-day one takes the phone's
    const own = real ? (real.all_day ? undefined : real.tz) : heldEdit ? (editing.body.all_day ? undefined : editing.body.tz) : undefined;
    const body = formToBody(form, localZone(), own || undefined);
    if (heldEdit) {
      const next = edit(held, editing.id, body);
      if (!(await writeOutbox(host, next))) return "Couldn't change it on your phone.";
      setHeld(next);
      return null;
    }
    try {
      await load(c => real
        ? c.request('PUT', '/calendar/events/' + encodeURIComponent(real.id), body)
        : c.request('POST', '/calendar/events', body));
    } catch (err) {
      if (err instanceof HttpError) return err.detail || "The event couldn't be saved.";
      if (err instanceof Unreachable) return OFFLINE;
      return "The event couldn't be saved.";
    }
    await refresh().catch(() => {});
    return null;
  };

  const remove = async (e: CalEvent | Held): Promise<string | null> => {
    if ('body' in e) {
      const next = discard(held, e.id);
      if (!(await writeOutbox(host, next))) return "Couldn't change it on your phone.";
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

  const value: CalendarValue = {
    events, calendars, status, loadedAt, held, refresh, sync, find,
    save,
    remove,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
