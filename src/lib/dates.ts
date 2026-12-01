// Time logic for the Events tab, ported from the desktop's src/gui/events/dates.js and EventDialog.jsx.
// A day is a key "YYYY-MM-DD"; keys move by integer arithmetic on UTC date parts, never by parsing a bare
// date string. A zone is an IANA name; Intl does every conversion. The harness and desktop must agree on
// every instant, so the arithmetic here matches the desktop's exactly.

export type DayKey = string;

export interface CalEvent {
  id: string; title: string; location: string; description: string; all_day: boolean;
  start: string; end: string; tz: string; origin: string; calendar_id: string; calendar_name: string;
  series_id: string; editable: boolean; google_id: string; dirty: boolean; push_error: string;
}
export interface EventBody {
  title: string; location: string; description: string; all_day: boolean; start: string; end: string; tz: string;
}
export interface EventForm {
  title: string; location: string; description: string; all_day: boolean;
  startDate: DayKey; startTime: string; endDate: DayKey; endTime: string; // times 'HH:MM'; endDate inclusive
}

type Span = { all_day: boolean; start: string; end: string };

export const localZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
const DAY_MS = 86400000;
const MINUTE_MS = 60000;

const dayKey = (y: number, m: number, d: number): DayKey => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
const keyUtc = (key: DayKey): number => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const utcKey = (ms: number): DayKey => {
  const d = new Date(ms);
  return dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
};
const toIso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export const addDays = (key: DayKey, n: number): DayKey => utcKey(keyUtc(key) + n * DAY_MS);

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(zone, f);
  }
  return f;
}

// The wall clock in `zone` at instant `ms`, as the UTC millisecond count of the same wall fields.
function wallMs(ms: number, zone: string): number {
  const p: Record<string, number> = {};
  for (const { type, value } of formatter(zone).formatToParts(new Date(ms))) p[type] = Number(value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

export function todayKey(now: Date = new Date(), zone: string = localZone()): DayKey {
  return utcKey(wallMs(now.getTime(), zone));
}

export function weekStart(key: DayKey): DayKey {
  const lead = (new Date(keyUtc(key)).getUTCDay() + 6) % 7;
  return addDays(key, -lead);
}

export function instantToParts(iso: string, zone: string = localZone()): { key: DayKey; time: string } {
  const w = new Date(wallMs(Date.parse(iso), zone));
  return { key: utcKey(w.getTime()), time: `${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}` };
}

export function wallToInstant(key: DayKey, time: string, zone: string = localZone()): string {
  const [h, mi] = time.split(':').map(Number);
  const wall = keyUtc(key) + (h * 60 + mi) * MINUTE_MS;
  const offsetAt = (ms: number): number => wallMs(ms, zone) - ms;
  const before = offsetAt(wall - DAY_MS);
  const after = offsetAt(wall + DAY_MS);
  const fits = [before, after].map((o) => wall - o).filter((t) => wallMs(t, zone) === wall);
  // earlier of two (ambiguous), the only one, or (a gap) the offset from before it, an hour later
  return toIso(fits.length ? Math.min(...fits) : wall - before);
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
// The most days one event is filed under (ten years): the loop below always ends, whatever the event holds.
const MAX_EVENT_DAYS = 3660;

// The day keys an event falls on in `zone`. A start that is not a date or an instant gives none; an end that
// is not gives the first day.
export function eventDays(e: Pick<CalEvent, 'all_day' | 'start' | 'end'>, zone: string = localZone()): DayKey[] {
  let first: DayKey;
  let last: DayKey;
  if (e.all_day) {
    first = e.start;
    if (!DAY_KEY.test(first)) return [];
    last = DAY_KEY.test(e.end) ? addDays(e.end, -1) : first;
  } else {
    const start = Date.parse(e.start);
    const end = Date.parse(e.end);
    if (Number.isNaN(start)) return [];
    first = instantToParts(e.start, zone).key;
    last = end > start ? instantToParts(toIso(end - 1000), zone).key : first;
  }
  if (!DAY_KEY.test(last) || last < first) last = first;
  const days: DayKey[] = [];
  for (let k = first; k <= last && days.length < MAX_EVENT_DAYS; k = addDays(k, 1)) days.push(k);
  return days;
}

export function eventsByDay<E extends Span>(events: E[], zone: string = localZone()): Map<DayKey, E[]> {
  const map = new Map<DayKey, E[]>();
  for (const e of events) {
    for (const k of eventDays(e, zone)) {
      const list = map.get(k);
      if (list) list.push(e);
      else map.set(k, [e]);
    }
  }
  for (const list of map.values()) {
    list.sort((a, b) => (b.all_day ? 1 : 0) - (a.all_day ? 1 : 0) || String(a.start).localeCompare(String(b.start)));
  }
  return map;
}

export function timeLabel(e: Span, zone: string = localZone(), key?: DayKey): string {
  if (e.all_day) return 'All day';
  const s = instantToParts(e.start, zone);
  if (e.end === e.start) return s.time;
  const en = instantToParts(e.end, zone);
  const days = eventDays(e, zone);
  if (key && days.length > 1) {
    if (key === days[0]) return `${s.time} →`;
    if (key === days[days.length - 1]) return `→ ${en.time}`;
    return 'All day';
  }
  return `${s.time} – ${en.time}`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sat 21 Nov": a day key as the agenda, the cards and the event screens write it. */
export function dayText(key: DayKey): string {
  const d = new Date(keyUtc(key));
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function dayHeading(key: DayKey, today: DayKey): string {
  const text = dayText(key);
  if (key === today) return `Today · ${text}`;
  if (key === addDays(today, 1)) return `Tomorrow · ${text}`;
  return text;
}

export function newForm(day: DayKey, hour: number): EventForm {
  const h = Math.min(Math.max(Math.floor(hour), 0), 23);
  return {
    title: '', location: '', description: '', all_day: false,
    startDate: day, startTime: `${pad(h)}:00`, endDate: day, endTime: h === 23 ? '23:59' : `${pad(h + 1)}:00`,
  };
}

export function eventToForm(e: CalEvent, zone: string = localZone()): EventForm {
  const base = { title: e.title, all_day: !!e.all_day, location: e.location || '', description: e.description || '' };
  if (e.all_day) {
    const last = addDays(e.end, -1);
    return { ...base, startDate: e.start, endDate: last < e.start ? e.start : last, startTime: '09:00', endTime: '10:00' };
  }
  const s = instantToParts(e.start, zone);
  const en = instantToParts(e.end, zone);
  return { ...base, startDate: s.key, startTime: s.time, endDate: en.key, endTime: en.time };
}

// The form shows `zone`'s wall clock; a timed event keeps its own zone (keepTz), a new or all-day one takes `zone`.
export function formToBody(f: EventForm, zone: string, keepTz?: string): EventBody {
  const base = { title: f.title.trim(), location: f.location, description: f.description, all_day: f.all_day };
  if (f.all_day) return { ...base, start: f.startDate, end: addDays(f.endDate, 1), tz: '' };
  return {
    ...base,
    start: wallToInstant(f.startDate, f.startTime, zone),
    end: wallToInstant(f.endDate, f.endTime, zone),
    tz: keepTz || zone,
  };
}

// Moves the start and keeps the length (in wall-clock terms), so Ends never falls before Starts.
export function moveStart(f: EventForm, startDate: DayKey, startTime: string): EventForm {
  if (f.all_day) {
    const span = Math.round((keyUtc(f.endDate) - keyUtc(f.startDate)) / DAY_MS);
    return { ...f, startDate, endDate: addDays(startDate, Math.max(span, 0)) };
  }
  const wall = (d: DayKey, t: string): number => {
    const [h, m] = t.split(':').map(Number);
    return keyUtc(d) + (h * 60 + m) * MINUTE_MS;
  };
  const length = Math.max(wall(f.endDate, f.endTime) - wall(f.startDate, f.startTime), 0);
  const end = new Date(wall(startDate, startTime) + length);
  return {
    ...f, startDate, startTime, endDate: utcKey(end.getTime()), endTime: `${pad(end.getUTCHours())}:${pad(end.getUTCMinutes())}`,
  };
}
