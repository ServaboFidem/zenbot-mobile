// Event discovery as the For you and All events tabs see it: the scout's picks (digests of cards) and the pool of
// local events the computer last read. Ported from the desktop's src/gui/events/discover.js and all-events.js; keep
// the two in step. Every field here was written by whoever posted the event, so each is checked before it is used.

import { addDays, dayText, instantToParts, localZone, wallToInstant, type DayKey } from './dates';

/** The fields a listing has, on a card and on a pool event. Dates and times are the listing's own wall clock. */
export interface Listing {
  name: string; start_date: string; start_time: string; end_date: string; end_time: string;
  venue: string; city: string; category_names: string[]; source: string;
  timezone?: string; url?: string; summary?: string; address?: string; region?: string;
}
export type CardState = 'new' | 'dismissed' | 'added';
/** One pick: a snapshot of the listing, the scout's `why`, and its own state. `id` is the card's, `event_id` the pool's. */
export interface Card extends Listing {
  id: string; event_id: string; digest_id: string; why: string; state: CardState; calendar_event_id: string;
  image: string | null;
}
export interface Digest { id: string; kind: string; note: string; created_at: string; cards: Card[] }
/** A pool event: the list gives the slim fields, the detail adds the rest and its picture. */
export type PoolState = '' | 'recommended' | 'added';
export interface PoolEvent extends Listing { id: string; state: PoolState; image?: string | null }
export interface PoolList { events: PoolEvent[]; total: number; read_at: string }
export interface DiscoverStatus {
  set_up: boolean;
  running: boolean;
  refreshing: boolean;
  refresh: { last: string; error: string; pool: number };
  findlocal?: { last_error?: string };
}

/** What POST .../add takes. */
export interface AddTimes { start: string; end: string }

const HOUR_MS = 3600000;
const MINUTE_MS = 60000;
const toIso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const absent = (v: unknown): boolean => v === '' || v === null || v === undefined;

/** A real calendar day "YYYY-MM-DD". */
export function isDay(v: unknown): v is DayKey {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
const isClock = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** A zone the listing gave and Intl knows. */
function knownZone(zone: unknown): zone is string {
  if (typeof zone !== 'string' || !zone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

// The instant of a wall time. wallToInstant puts a time inside a daylight-saving gap an hour late (02:30 becomes
// 03:30); the listing means the first real minute after the gap, so step back to the minute the clock jumped to.
function instantOf(key: DayKey, time: string, zone: string): string {
  const iso = wallToInstant(key, time, zone);
  const there = instantToParts(iso, zone);
  if (there.key === key && minutesOf(there.time) === minutesOf(time)) return iso;
  let t = Date.parse(iso);
  for (let i = 0; i < 180; i++) { // no gap is longer than three hours
    const before = instantToParts(toIso(t - MINUTE_MS), zone);
    const now = instantToParts(toIso(t), zone);
    if ((minutesOf(now.time) - minutesOf(before.time) + 1440) % 1440 !== 1) return toIso(t);
    t -= MINUTE_MS;
  }
  return iso;
}

/**
 * What the add routes take, or null when the listing cannot be added: no real start date, a start time that is not a
 * time, or a timed listing whose zone is missing or unknown (the computer refuses those too). A timed listing gives
 * instants in its own zone, ending at its listed end when that is after the start, else an hour after the start. An
 * all-day listing gives its start date and the day after its last day.
 */
export function addTimes(l: Partial<Listing> | null | undefined): AddTimes | null {
  try {
    const c = l ?? {};
    if (!isDay(c.start_date)) return null;
    if (absent(c.start_time)) {
      const last = isDay(c.end_date) && c.end_date >= c.start_date ? c.end_date : c.start_date;
      return { start: c.start_date, end: addDays(last, 1) };
    }
    if (!isClock(c.start_time) || !knownZone(c.timezone)) return null;
    const start = instantOf(c.start_date, c.start_time, c.timezone);
    if (isDay(c.end_date) && isClock(c.end_time)) {
      const end = instantOf(c.end_date, c.end_time, c.timezone);
      if (Date.parse(end) > Date.parse(start)) return { start, end };
    }
    return { start, end: toIso(Date.parse(start) + HOUR_MS) };
  } catch {
    return null;
  }
}

/** "7:30 PM" from "19:30"; '' for anything that is not a time. */
export function clockText(time: unknown): string {
  if (!isClock(time)) return '';
  const h = Number(time.slice(0, 2));
  return `${h % 12 || 12}:${time.slice(3)} ${h < 12 ? 'AM' : 'PM'}`;
}

// The listing's zone's short name ("EST") when it differs from the phone's, else ''.
function zoneName(l: Listing, phoneZone: string): string {
  try {
    if (!knownZone(l.timezone) || l.timezone === phoneZone) return '';
    const at = new Date(Date.parse(instantOf(l.start_date, l.start_time, l.timezone)));
    // a zone the phone writes the same way (another name for it) needs no label
    const name = (zone: string) => new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' })
      .formatToParts(at).find(p => p.type === 'timeZoneName')?.value ?? '';
    const theirs = name(l.timezone);
    return theirs && theirs !== name(phoneZone) ? theirs : '';
  } catch {
    return '';
  }
}

/**
 * When a listing happens, on its own wall clock: "Sat 21 Nov, 7:30 PM – 10:00 PM", "Sat 21 Nov – Sun 22 Nov, all day".
 * The listing's zone is named when it differs from the phone's. Never throws.
 */
export function whenLabel(l: Partial<Listing> | null | undefined, phoneZone: string = localZone()): string {
  try {
    const c = (l ?? {}) as Listing;
    if (!isDay(c.start_date)) return 'Date not given';
    const lastDay = isDay(c.end_date) && c.end_date >= c.start_date ? c.end_date : c.start_date;
    if (absent(c.start_time)) {
      return lastDay > c.start_date ? `${dayText(c.start_date)} – ${dayText(lastDay)}, all day` : `${dayText(c.start_date)}, all day`;
    }
    if (!isClock(c.start_time)) return dayText(c.start_date);
    const zone = zoneName(c, phoneZone);
    const tail = zone ? ` ${zone}` : '';
    const head = `${dayText(c.start_date)}, ${clockText(c.start_time)}`;
    if (!isClock(c.end_time)) return `${head}${tail}`;
    if (lastDay === c.start_date) return `${head} – ${clockText(c.end_time)}${tail}`;
    return `${head} – ${dayText(lastDay)}, ${clockText(c.end_time)}${tail}`;
  } catch {
    return 'Date not given';
  }
}

/** The venue, then the city unless it is empty or already in the venue. */
export function whereLabel(l: Partial<Listing> | null | undefined): string {
  const venue = str(l?.venue).trim();
  const city = str(l?.city).trim();
  if (venue && city && !venue.toLowerCase().includes(city.toLowerCase())) return `${venue}, ${city}`;
  return venue || city;
}

const names = (l: Partial<Listing> | null | undefined): string[] =>
  Array.isArray(l?.category_names) ? l.category_names.filter((n): n is string => typeof n === 'string' && !!n) : [];

/** The first category's name, or ''. */
export const categoryOf = (l: Partial<Listing> | null | undefined): string => names(l)[0] ?? '';

/**
 * The one place that decides a listing's outside link. An Eventbrite listing (source missing or 'eventbrite') links
 * only to an Eventbrite page; a FindLocal one to any https address; any other source gets none.
 */
export function listingLink(l: Partial<Listing> | null | undefined): { href: string; label: string } {
  const none = { href: '', label: '' };
  const url = l?.url;
  if (typeof url !== 'string') return none;
  const source = l?.source || 'eventbrite';
  if (source === 'eventbrite') return url.startsWith('https://www.eventbrite.com/') ? { href: url, label: 'View on Eventbrite' } : none;
  if (source === 'findlocal') return url.startsWith('https://') ? { href: url, label: 'View event page' } : none;
  return none;
}

/** FindLocal asks for this credit wherever its data shows: a fixed link, never built from data. */
export const CREDIT = { text: 'Event data by FindLocal', href: 'https://findlocal.community' };
export const needsCredit = (listings: Partial<Listing>[]): boolean => listings.some(l => l?.source === 'findlocal');

/** The cards of a digest still to show: not dismissed. */
export const shownCards = (digest: Digest | null | undefined): Card[] =>
  (Array.isArray(digest?.cards) ? digest.cards : []).filter(c => !!c && c.state !== 'dismissed');

/** "Picked Sat 28 Nov", from the digest's `created_at` on the phone's calendar; '' when it cannot be read. */
export function pickedLine(digest: Digest | null | undefined, zone: string = localZone()): string {
  const at = str(digest?.created_at);
  if (!at || Number.isNaN(Date.parse(at))) return '';
  try {
    return `Picked ${dayText(instantToParts(new Date(Date.parse(at)).toISOString(), zone).key)}`;
  } catch {
    return '';
  }
}

const REFRESH_ERRORS: Record<string, string> = {
  network: 'Your computer could not reach Eventbrite.',
  refused: 'Eventbrite is turning requests away for now.',
  source_changed: "Eventbrite's page has changed and ZenBot cannot read it yet.",
  provider: 'Eventbrite sent an answer ZenBot could not use.',
};
const FINDLOCAL_ERRORS: Record<string, string> = {
  network: 'Your computer could not reach FindLocal.',
  key: 'FindLocal did not accept the key. Check it on your computer.',
  refused: 'FindLocal is turning requests away for now.',
  source_changed: 'FindLocal sent an answer ZenBot cannot read yet.',
  provider: 'FindLocal sent an answer ZenBot could not use.',
};

/** What a failed read of the sources says, '' when the last one was clean. */
export function refreshNotice(s: DiscoverStatus | null | undefined): string {
  const error = str(s?.refresh?.error);
  const fl = str(s?.findlocal?.last_error);
  if (!error && !fl) return '';
  const why = error
    ? (Object.hasOwn(REFRESH_ERRORS, error) ? REFRESH_ERRORS[error] : 'The last read of events did not finish.')
    : (Object.hasOwn(FINDLOCAL_ERRORS, fl) ? FINDLOCAL_ERRORS[fl] : 'The last read of FindLocal did not finish.');
  return (s?.refresh?.pool ?? 0) > 0 ? `${why} Showing what was read.` : why;
}

export const NOT_SET_UP = 'Event discovery is not set up. Set it up on your computer: Settings > Calendar > Event discovery.';

/** How long the tab waits for the scout: the desktop's 15 minutes. */
export const LOOK_LIMIT_MS = 15 * 60 * 1000;
/** How long a run may go unseen as running before "the scout stopped" is believed. */
export const RUN_APPEAR_MS = 20000;

/**
 * One look at a run the tab is waiting for (the desktop's lookStep). `known`: digest ids from before the run;
 * `digests`: the list just loaded, or null when the load failed; `mine`: this phone started the run. A run this phone
 * started is done on its first new digest, when the scout stops, or at the time limit; any other run only when it is
 * seen stopped or time is up. A failed load never decides the scout stopped.
 */
export function lookStep({ since, now, known = [], digests = null, running = false, seenRunning = false, mine = true }: {
  since: number; now: number; known?: string[]; digests?: { id: string }[] | null; running?: boolean; seenRunning?: boolean; mine?: boolean;
}): { done: boolean; notice: string; seenRunning: boolean; arrived: boolean } {
  const loaded = Array.isArray(digests);
  const arrived = loaded && digests.some(d => !known.includes(d.id));
  if (arrived && mine) return { done: true, notice: 'New events are in.', seenRunning, arrived };
  if (now - since > LOOK_LIMIT_MS) return { done: true, notice: 'The scout has not finished. Check back later.', seenRunning, arrived };
  const seen = seenRunning || (loaded && running);
  if (loaded && !running && (!mine || seen || now - since >= RUN_APPEAR_MS)) {
    return { done: true, notice: arrived ? '' : 'The scout finished without new picks.', seenRunning: seen, arrived };
  }
  return { done: false, notice: '', seenRunning: seen, arrived };
}

/** Whether "Find events now" is offered: set up, nothing running, and the computer answering. */
export const canRun = (s: DiscoverStatus | null | undefined, online: boolean, looking: boolean): boolean =>
  !!(online && s?.set_up && !looking && !s.running);

/**
 * "Did you sign up?": the listing whose link was opened is remembered; coming back to the app asks about it once.
 * Returns the id still waiting and the id to ask about now (or null).
 */
export function signupStep(pending: string | null, event: { type: 'opened'; id: string } | { type: 'back' } | { type: 'answered' }):
  { pending: string | null; ask: string | null } {
  if (event.type === 'opened') return { pending: event.id, ask: null };
  if (event.type === 'back') return { pending: null, ask: pending };
  return { pending: null, ask: null };
}

// --- All events -------------------------------------------------------------------------------------------------

/** The events whose name, venue or city holds the words, in the category when one is picked. */
export function filterEvents<E extends Partial<Listing>>(events: E[], text: string, category: string): E[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return events.filter(e => {
    if (category && !names(e).includes(category)) return false;
    if (!words.length) return true;
    const hay = [e.name, e.venue, e.city].map(v => str(v).toLowerCase()).join(' ');
    return words.every(w => hay.includes(w));
  });
}

/** The categories among the events, most common first, then by name; at most `max`. */
export function categoryChips(events: Partial<Listing>[], max = 12): string[] {
  const count = new Map<string, number>();
  for (const e of events) for (const n of new Set(names(e))) count.set(n, (count.get(n) ?? 0) + 1);
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([n]) => n);
}

/** "612 of 1,640 events", "1,640 events", "1 event". */
export function countLabel(shownCount: number, total: number): string {
  const n = (v: number) => v.toLocaleString('en-US');
  const noun = total === 1 ? 'event' : 'events';
  return shownCount === total ? `${n(total)} ${noun}` : `${n(shownCount)} of ${n(total)} ${noun}`;
}

/** How long ago the pool was read: "Read 12 hours ago". */
export function readLabel(readAt: string, now: number): string {
  const at = Date.parse(str(readAt));
  if (!str(readAt) || Number.isNaN(at)) return 'Not read yet';
  const ms = now - at;
  const ago = (n: number, unit: string) => `Read ${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (!(ms >= MINUTE_MS)) return 'Read just now';
  if (ms < HOUR_MS) return ago(Math.floor(ms / MINUTE_MS), 'minute');
  if (ms < 24 * HOUR_MS) return ago(Math.floor(ms / HOUR_MS), 'hour');
  return ago(Math.floor(ms / (24 * HOUR_MS)), 'day');
}

/** Whether Refresh is offered: set up, online, nothing reading, and the last read none or 12 hours old (the computer's own wait). */
export function canRefresh(s: DiscoverStatus | null | undefined, now: number, online: boolean): boolean {
  if (!online || !s?.set_up || s.refreshing) return false;
  const last = str(s.refresh?.last);
  if (!last) return true;
  const at = Date.parse(last);
  return Number.isNaN(at) || now - at >= 12 * HOUR_MS;
}

/** A row's first line: "Sat 21 Nov · 7:30 PM", or "· All day". */
export function rowWhen(e: Partial<Listing>): string {
  if (!isDay(e.start_date)) return 'Date not given';
  const time = absent(e.start_time) ? 'All day' : clockText(e.start_time);
  return time ? `${dayText(e.start_date)} · ${time}` : dayText(e.start_date);
}

/** The list with one event's state replaced. */
export const withState = <E extends { id: string; state: PoolState }>(events: E[], id: string, state: PoolState): E[] =>
  events.map(e => (e.id === id ? { ...e, state } : e));
