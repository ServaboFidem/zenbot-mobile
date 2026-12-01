// What the Events tab decides from the harness's calendar answers: the range to fetch, which events show, and
// the plain-language lines about Google. canPush mirrors the harness's Sync.can_push (src/events/sync.py).
import { addDays, dayHeading, eventDays, eventsByDay, instantToParts, timeLabel, weekStart, type CalEvent, type DayKey } from './dates';

export const AGENDA_DAYS = 60;

export interface Calendar { id: string; name: string; visible: boolean; writable: boolean; source: string }
export interface CalStatus {
  google: { state: string; can_write: boolean };
  push: { on: boolean; destination: string };
  sync: { running: boolean; last: string; error: string };
}
type Range = { start: DayKey; end: DayKey };

// The harness keeps an event when `start < end-key AND end > start-key`, comparing UTC instants with day keys as
// text, and an instant on UTC day D never sorts below key D. So a range asks a day before its first day and two
// after its last (as the desktop's fetchRange does): an evening west of UTC is on the next UTC day.

// The Monday before today, less a day, to two days past today + 60 (the agenda still shows only up to today + 60).
export function baseRange(today: DayKey): Range {
  return { start: addDays(weekStart(today), -1), end: addDays(today, AGENDA_DAYS + 2) };
}

// The week holding `day`, a day before it and two after.
export function weekRange(day: DayKey): Range {
  const w = weekStart(day);
  return { start: addDays(w, -1), end: addDays(w, 8) };
}

export const covers = (r: Range, inner: Range): boolean => r.start <= inner.start && inner.end <= r.end;

// Events of a calendar the desktop has unticked are hidden; events of an unknown calendar are shown.
export function shown(events: CalEvent[], calendars: Calendar[]): CalEvent[] {
  const hidden = new Set(calendars.filter((c) => c.visible === false).map((c) => c.id));
  return events.filter((e) => !hidden.has(e.calendar_id));
}

export function canPush(s: CalStatus | null): boolean {
  return !!s && s.google.state === 'connected' && !!s.google.can_write && !!s.push.on && !!s.push.destination;
}

export function syncLine(s: CalStatus | null, zone?: string): string {
  if (!s) return '';
  if (s.google.state === 'needs_reconnect') return 'Google needs you to sign in again on your computer.';
  if (s.google.state !== 'connected') return '';
  if (s.sync.running) return 'Syncing with Google…';
  if (s.sync.error) return 'Google sync failed. See your computer.';
  const t = Date.parse(s.sync.last);
  if (Number.isNaN(t)) return 'Synced with Google';
  const time = new Date(t)
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) })
    .replace(/[  ]/g, ' ');
  return `Synced with Google · ${time}`;
}

export const goesToGoogle = (s: CalStatus | null): string =>
  canPush(s) ? 'Goes to Google too.' : "Stays on your computer's calendar.";

export function googleLine(e: CalEvent, s: CalStatus | null): { text: string; error: string } {
  if (e.origin !== 'local') return { text: `From Google · ${e.calendar_name}`, error: '' };
  if (e.google_id && !e.dirty) return { text: 'On Google', error: '' };
  if (canPush(s)) return { text: 'Not yet on Google', error: e.push_error || '' };
  return { text: "On your computer's calendar only", error: '' };
}

export function readOnlyReason(e: CalEvent, s: CalStatus | null, calendars: Calendar[]): string {
  if (e.series_id) return 'A repeating event changes in Google Calendar.';
  const cal = calendars.find((c) => c.id === e.calendar_id);
  if (cal && !cal.writable) return 'This calendar is read-only on Google.';
  if (s?.google.state === 'needs_reconnect') return 'Google needs you to sign in again on your computer before this can change.';
  return 'This event comes from Google. To change it here, turn on sending to Google on your computer.';
}

export const eventsPath = (r: Range): string => `/calendar/events?start=${r.start}&end=${r.end}`;

// The base list once the cache has been read: the cached events only while nothing is shown and no live answer has
// been applied. A live answer, even an empty one, is newer than any cache.
export function cachedBase<E>(current: E[], cached: E[], liveApplied: boolean): E[] {
  return liveApplied || current.length ? current : cached;
}

// One list from the base range and a week loaded beside it. Where an id is in both, the base list's copy wins: the
// base is read again on every refresh, so its copy is never older than the week's.
export function mergeEvents<E extends { id: string }>(base: E[], extra: E[]): E[] {
  const ids = new Set(base.map(e => e.id));
  return [...base, ...extra.filter(e => !ids.has(e.id))];
}

type Span = Pick<CalEvent, 'all_day' | 'start' | 'end'>;

// The agenda's days: from today to today + AGENDA_DAYS, in order, only days that hold something.
export function agendaDays<E extends Span>(events: E[], today: DayKey, zone: string): { key: DayKey; events: E[] }[] {
  const last = addDays(today, AGENDA_DAYS);
  return [...eventsByDay(events, zone)]
    .filter(([key]) => key >= today && key <= last)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, list]) => ({ key, events: list }));
}

// An agenda row's time column: the start over the end, "All day", or a multi-day event's arrows on one line.
export function rowTimes(e: Span, key: DayKey, zone: string): [string, string] {
  if (e.all_day) return ['All day', ''];
  if (eventDays(e, zone).length > 1) return [timeLabel(e, zone, key), ''];
  const start = instantToParts(e.start, zone).time;
  return [start, e.end === e.start || !e.end ? '' : instantToParts(e.end, zone).time];
}

/** The detail's "when": the day, then the time; an event over several days names its first and last. */
export function whenText(e: Pick<CalEvent, 'all_day' | 'start' | 'end'>, zone: string, today: DayKey): string {
  const days = eventDays(e, zone);
  if (!days.length) return timeLabel(e, zone);
  const first = dayHeading(days[0], today);
  if (days.length === 1) return e.all_day ? `${first} · All day` : `${first} · ${timeLabel(e, zone)}`;
  const last = dayHeading(days[days.length - 1], today);
  if (e.all_day) return `${first} to ${last} · All day`;
  return `${first}, ${instantToParts(e.start, zone).time} to ${last}, ${instantToParts(e.end, zone).time}`;
}

/** The line for an event kept in another zone than the phone's, or ''. */
export function otherZoneLine(e: Pick<CalEvent, 'all_day' | 'start' | 'end' | 'tz'>, phoneZone: string): string {
  if (e.all_day || !e.tz || e.tz === phoneZone) return '';
  return `In ${e.tz}: ${timeLabel(e, e.tz)}`;
}
