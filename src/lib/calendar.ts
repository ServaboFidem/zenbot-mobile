// What the Events tab decides from the harness's calendar answers: the range to fetch, which events show, and
// the plain-language lines about Google. canPush mirrors the harness's Sync.can_push (src/events/sync.py).
import { addDays, weekStart, type CalEvent, type DayKey } from './dates';

export const AGENDA_DAYS = 60;

export interface Calendar { id: string; name: string; visible: boolean; writable: boolean; source: string }
export interface CalStatus {
  google: { state: string; can_write: boolean };
  push: { on: boolean; destination: string };
  sync: { running: boolean; last: string; error: string };
}
type Range = { start: DayKey; end: DayKey };

// The Monday before today, less a day (so no zone loses an event at the edge), to today + 60 days.
export function baseRange(today: DayKey): Range {
  return { start: addDays(weekStart(today), -1), end: addDays(today, AGENDA_DAYS) };
}

// The week holding `day`, a day each side.
export function weekRange(day: DayKey): Range {
  const w = weekStart(day);
  return { start: addDays(w, -1), end: addDays(w, 7) };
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
