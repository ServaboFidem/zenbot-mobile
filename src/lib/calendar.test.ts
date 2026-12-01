import {
  AGENDA_DAYS, agendaDays, baseRange, weekRange, cachedBase, canPush, mergeEvents, rowTimes, covers, eventsPath, goesToGoogle, googleLine, otherZoneLine, whenText, readOnlyReason, shown, syncLine,
  type CalStatus, type Calendar,
} from './calendar';
import { addDays, type CalEvent } from './dates';

const status = (over: Partial<{ state: string; can_write: boolean; on: boolean; dest: string; running: boolean; last: string; error: string }> = {}): CalStatus => {
  const o = { state: 'connected', can_write: true, on: true, dest: 'primary', running: false, last: '', error: '', ...over };
  return {
    google: { state: o.state, can_write: o.can_write },
    push: { on: o.on, destination: o.dest },
    sync: { running: o.running, last: o.last, error: o.error },
  };
};
const ev = (over: Partial<CalEvent> = {}): CalEvent => ({
  id: 'e1', title: 't', location: '', description: '', all_day: false, start: '2026-12-02T10:00:00Z', end: '2026-12-02T11:00:00Z',
  tz: 'UTC', origin: 'local', calendar_id: 'c1', calendar_name: 'Main', series_id: '', editable: true, google_id: '', dirty: false,
  push_error: '', ...over,
});
const cal = (over: Partial<Calendar> = {}): Calendar => ({ id: 'c1', name: 'Main', visible: true, writable: true, source: 'google', ...over });

describe('ranges', () => {
  it('baseRange', () => {
    expect(AGENDA_DAYS).toBe(60);
    // two days past today + 60: the harness compares UTC instants with day keys as text
    expect(baseRange('2026-12-02')).toEqual({ start: '2026-11-29', end: '2027-02-02' });
  });
  it('weekRange', () => {
    // Wednesday 2 December 2026: the week Mon 30 Nov to Sun 6 Dec, a day before, two days after
    expect(weekRange('2026-12-02')).toEqual({ start: '2026-11-29', end: '2026-12-08' });
    expect(weekRange('2026-12-06')).toEqual({ start: '2026-11-29', end: '2026-12-08' });
  });
  it('the week of today is covered by the base range, the next one past it is not', () => {
    const base = baseRange('2026-12-02');
    expect(covers(base, weekRange('2026-12-02'))).toBe(true);
    expect(covers(base, weekRange('2027-01-31'))).toBe(true); // the agenda's last day, a Sunday
    expect(covers(base, weekRange('2027-02-01'))).toBe(false);
    expect(covers(base, weekRange('2026-11-29'))).toBe(false);
  });
  it('covers', () => {
    const r = { start: '2026-11-29', end: '2027-01-31' };
    expect(covers(r, { start: '2026-11-29', end: '2026-12-07' })).toBe(true);
    expect(covers(r, { start: '2026-11-28', end: '2026-12-07' })).toBe(false);
    expect(covers(r, { start: '2027-01-25', end: '2027-02-01' })).toBe(false);
  });
  it('eventsPath', () => {
    expect(eventsPath({ start: '2026-11-29', end: '2027-01-31' })).toBe('/calendar/events?start=2026-11-29&end=2027-01-31');
  });
});

// The harness's own filter (src/events/store.py `events`): `start < :end AND end > :start`, compared as text.
const harnessKeeps = (e: { start: string; end: string }, r: { start: string; end: string }) => e.start < r.end && e.end > r.start;

describe('the ranges hold what the harness compares in UTC', () => {
  const week = weekRange('2026-12-02'); // Mon 30 Nov to Sun 6 Dec
  it('New York, Sunday 21:00 (Monday 02:00 UTC)', () => {
    expect(harnessKeeps({ start: '2026-12-07T02:00:00Z', end: '2026-12-07T03:00:00Z' }, week)).toBe(true);
  });
  it('London, Sunday 23:30', () => {
    expect(harnessKeeps({ start: '2026-12-06T23:30:00Z', end: '2026-12-07T00:30:00Z' }, week)).toBe(true);
  });
  it('Tokyo, Monday 00:30 (Sunday 15:30 UTC, the day before the week)', () => {
    expect(harnessKeeps({ start: '2026-11-29T15:30:00Z', end: '2026-11-29T16:30:00Z' }, week)).toBe(true);
  });
  it("the agenda's last day, New York evening", () => {
    const base = baseRange('2026-12-02'); // shows up to 31 Jan 2027
    expect(harnessKeeps({ start: '2027-02-01T02:00:00Z', end: '2027-02-01T03:00:00Z' }, base)).toBe(true);
  });
});

describe('cachedBase', () => {
  const cached = [ev({ id: 'old' })];
  it('shows the cache while nothing live has come', () => expect(cachedBase([], cached, false)).toBe(cached));
  it('never puts the cache over a live answer, even an empty one', () => {
    expect(cachedBase([], cached, true)).toEqual([]);
    const live = [ev({ id: 'new' })];
    expect(cachedBase(live, cached, true)).toBe(live);
  });
  it('keeps a list already there', () => {
    const now = [ev({ id: 'now' })];
    expect(cachedBase(now, cached, false)).toBe(now);
  });
});

describe('shown', () => {
  it('drops hidden calendars and keeps unknown ones', () => {
    const events = [ev({ id: 'a', calendar_id: 'c1' }), ev({ id: 'b', calendar_id: 'c2' }), ev({ id: 'c', calendar_id: 'zz' })];
    const out = shown(events, [cal(), cal({ id: 'c2', visible: false })]);
    expect(out.map((e) => e.id)).toEqual(['a', 'c']);
  });
});

describe('canPush', () => {
  it('is true when everything holds', () => expect(canPush(status())).toBe(true));
  it('is false with no status', () => expect(canPush(null)).toBe(false));
  it('is false when not connected', () => expect(canPush(status({ state: 'needs_reconnect' }))).toBe(false));
  it('is false without write access', () => expect(canPush(status({ can_write: false }))).toBe(false));
  it('is false when push is off', () => expect(canPush(status({ on: false }))).toBe(false));
  it('is false with no destination', () => expect(canPush(status({ dest: '' }))).toBe(false));
});

describe('syncLine', () => {
  it('connected with a time', () => {
    expect(syncLine(status({ last: '2026-12-02T09:40:00Z' }), 'UTC')).toBe('Synced with Google · 9:40 AM');
  });
  it('connected with no time', () => expect(syncLine(status())).toBe('Synced with Google'));
  it('running', () => expect(syncLine(status({ running: true }))).toBe('Syncing with Google…'));
  it('needs_reconnect', () => {
    expect(syncLine(status({ state: 'needs_reconnect' }))).toBe('Google needs you to sign in again on your computer.');
  });
  it('error', () => expect(syncLine(status({ error: 'network' }))).toBe('Google sync failed. See your computer.'));
  it('disconnected', () => {
    expect(syncLine(status({ state: 'disconnected' }))).toBe('');
    expect(syncLine(null)).toBe('');
  });
});

describe('goesToGoogle', () => {
  it('both lines', () => {
    expect(goesToGoogle(status())).toBe('Goes to Google too.');
    expect(goesToGoogle(status({ on: false }))).toBe("Stays on your computer's calendar.");
  });
});

describe('googleLine', () => {
  it('pulled', () => {
    expect(googleLine(ev({ origin: 'google', calendar_name: 'Work' }), status())).toEqual({ text: 'From Google · Work', error: '' });
  });
  it('on Google', () => {
    expect(googleLine(ev({ google_id: 'g1' }), status())).toEqual({ text: 'On Google', error: '' });
  });
  it('dirty while canPush', () => {
    expect(googleLine(ev({ google_id: 'g1', dirty: true }), status())).toEqual({ text: 'Not yet on Google', error: '' });
  });
  it('no google_id while canPush shows push_error', () => {
    expect(googleLine(ev({ push_error: 'rate' }), status())).toEqual({ text: 'Not yet on Google', error: 'rate' });
  });
  it('local while not canPush', () => {
    expect(googleLine(ev({ push_error: 'rate' }), status({ on: false }))).toEqual({ text: "On your computer's calendar only", error: '' });
    expect(googleLine(ev(), null).text).toBe("On your computer's calendar only");
  });
});

describe('readOnlyReason', () => {
  const e = ev({ origin: 'google' });
  it('repeating wins over a read-only calendar', () => {
    expect(readOnlyReason(ev({ origin: 'google', series_id: 's' }), status(), [cal({ writable: false })]))
      .toBe('A repeating event changes in Google Calendar.');
  });
  it('read-only calendar', () => {
    expect(readOnlyReason(e, status(), [cal({ writable: false })])).toBe('This calendar is read-only on Google.');
  });
  it('reconnect', () => {
    expect(readOnlyReason(e, status({ state: 'needs_reconnect' }), [cal()]))
      .toBe('Google needs you to sign in again on your computer before this can change.');
  });
  it('fallback', () => {
    expect(readOnlyReason(e, status({ on: false }), [cal()]))
      .toBe('This event comes from Google. To change it here, turn on sending to Google on your computer.');
  });
});

describe('the agenda', () => {
  it('mergeEvents keeps one of each id, the base list winning where the two overlap', () => {
    const base = [ev({ id: 'a', title: 'base' }), ev({ id: 'b' })];
    const week = [ev({ id: 'a', title: 'week' }), ev({ id: 'c' })];
    expect(mergeEvents(base, week).map(e => `${e.id}:${e.title}`)).toEqual(['a:base', 'b:t', 'c:t']);
  });
  it('agendaDays: today forward, AGENDA_DAYS ahead, days with nothing skipped, in order', () => {
    const list = [
      ev({ id: 'past', start: '2026-11-30T10:00:00Z', end: '2026-11-30T11:00:00Z' }),
      ev({ id: 'later', start: '2026-12-05T10:00:00Z', end: '2026-12-05T11:00:00Z' }),
      ev({ id: 'today', start: '2026-12-02T10:00:00Z', end: '2026-12-02T11:00:00Z' }),
      ev({ id: 'far', start: '2027-03-01T10:00:00Z', end: '2027-03-01T11:00:00Z' }),
      ev({ id: 'span', all_day: true, start: '2026-12-01', end: '2026-12-04', tz: '' }),
    ];
    const days = agendaDays(list, '2026-12-02', 'UTC');
    expect(days.map(d => [d.key, d.events.map(e => e.id)])).toEqual([
      ['2026-12-02', ['span', 'today']],
      ['2026-12-03', ['span']],
      ['2026-12-05', ['later']],
    ]);
  });
  it('agendaDays includes the last day of the range and not the day after', () => {
    const at = (k: string) => ev({ id: k, all_day: true, start: k, end: addDays(k, 1), tz: '' });
    const days = agendaDays([at('2027-01-31'), at('2027-02-01')], '2026-12-02', 'UTC');
    expect(days.map(d => d.key)).toEqual(['2027-01-31']);
  });
  it('rowTimes: start over end, all day, a multi-day event by its arrows, an event with no length', () => {
    expect(rowTimes(ev(), '2026-12-02', 'UTC')).toEqual(['10:00', '11:00']);
    expect(rowTimes(ev(), '2026-12-02', 'Europe/London')).toEqual(['10:00', '11:00']);
    expect(rowTimes(ev(), '2026-12-02', 'America/New_York')).toEqual(['05:00', '06:00']);
    expect(rowTimes(ev({ all_day: true, start: '2026-12-02', end: '2026-12-03', tz: '' }), '2026-12-02', 'UTC')).toEqual(['All day', '']);
    const night = ev({ start: '2026-12-02T22:00:00Z', end: '2026-12-04T02:00:00Z' });
    expect(rowTimes(night, '2026-12-02', 'UTC')).toEqual(['22:00 →', '']);
    expect(rowTimes(night, '2026-12-03', 'UTC')).toEqual(['All day', '']);
    expect(rowTimes(night, '2026-12-04', 'UTC')).toEqual(['→ 02:00', '']);
    expect(rowTimes(ev({ end: '2026-12-02T10:00:00Z' }), '2026-12-02', 'UTC')).toEqual(['10:00', '']);
  });
});

describe('whenText and otherZoneLine', () => {
  const z = 'UTC';
  it('says the day and time of a one-day event', () => {
    expect(whenText({ all_day: false, start: '2026-12-02T09:00:00Z', end: '2026-12-02T10:00:00Z' }, z, '2026-12-01')).toBe('Tomorrow · Wed 2 Dec · 09:00 – 10:00');
  });
  it('names both days of a multi-day event', () => {
    expect(whenText({ all_day: true, start: '2026-12-02', end: '2026-12-05' }, z, '2026-12-01')).toBe('Tomorrow · Wed 2 Dec to Fri 4 Dec · All day');
    expect(whenText({ all_day: false, start: '2026-12-02T22:00:00Z', end: '2026-12-03T02:00:00Z' }, z, '2026-12-01')).toBe('Tomorrow · Wed 2 Dec, 22:00 to Thu 3 Dec, 02:00');
  });
  it('shows another zone only for a timed event in a different zone', () => {
    const e = { all_day: false, start: '2026-12-02T14:00:00Z', end: '2026-12-02T15:00:00Z', tz: 'America/New_York' };
    expect(otherZoneLine(e, 'UTC')).toBe('In America/New_York: 09:00 – 10:00');
    expect(otherZoneLine(e, 'America/New_York')).toBe('');
    expect(otherZoneLine({ ...e, all_day: true }, 'UTC')).toBe('');
    expect(otherZoneLine({ ...e, tz: '' }, 'UTC')).toBe('');
  });
});
