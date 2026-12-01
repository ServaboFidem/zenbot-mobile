import {
  addDays, dayHeading, eventDays, eventsByDay, eventToForm, formToBody, instantToParts, moveStart, newForm,
  timeLabel, todayKey, wallToInstant, weekStart, type CalEvent,
} from './dates';

const Z = 'Europe/London';
const ev = (o: Partial<CalEvent>): CalEvent => ({
  id: 'e1', title: 'T', location: 'L', description: 'D', all_day: false, start: '', end: '', tz: Z, origin: 'here',
  calendar_id: 'c', calendar_name: 'C', series_id: '', editable: true, google_id: '', dirty: false, push_error: '', ...o,
});

describe('wallToInstant', () => {
  it('moves a gap time an hour later', () => {
    expect(wallToInstant('2026-03-08', '02:30', 'America/New_York')).toBe('2026-03-08T07:30:00Z');
  });
  it('takes the earlier of an overlap', () => {
    expect(wallToInstant('2026-11-01', '01:30', 'America/New_York')).toBe('2026-11-01T05:30:00Z');
  });
});

describe('instantToParts', () => {
  it('reads the wall clock in the zone', () => {
    expect(instantToParts('2026-07-01T23:30:00Z', Z)).toEqual({ key: '2026-07-02', time: '00:30' });
  });
});

describe('days', () => {
  it('addDays, weekStart, todayKey', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekStart('2026-12-01')).toBe('2026-11-30');
    expect(weekStart('2026-11-29')).toBe('2026-11-23');
    expect(todayKey(new Date('2026-07-01T23:30:00Z'), Z)).toBe('2026-07-02');
  });
  it('an all-day event ends exclusive', () => {
    expect(eventDays({ all_day: true, start: '2026-12-01', end: '2026-12-04' })).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });
  it('a timed event across midnight lands on two days with arrows', () => {
    const e = { all_day: false, start: '2026-07-01T21:00:00Z', end: '2026-07-02T01:00:00Z' };
    expect(eventDays(e, Z)).toEqual(['2026-07-01', '2026-07-02']);
    expect(timeLabel(e, Z, '2026-07-01')).toBe('22:00 →');
    expect(timeLabel(e, Z, '2026-07-02')).toBe('→ 02:00');
    expect(timeLabel(e, Z)).toBe('22:00 – 02:00');
  });
  it('eventsByDay puts all-day first', () => {
    const a = { all_day: false, start: '2026-12-01T09:00:00Z', end: '2026-12-01T10:00:00Z' };
    const b = { all_day: true, start: '2026-12-01', end: '2026-12-02' };
    expect(eventsByDay([a, b], Z).get('2026-12-01')).toEqual([b, a]);
  });
});

describe('form and body', () => {
  it('round-trips an all-day event', () => {
    const e = ev({ all_day: true, start: '2026-12-01', end: '2026-12-04', tz: '' });
    const f = eventToForm(e, Z);
    expect(f.endDate).toBe('2026-12-03');
    expect(formToBody(f, Z, e.tz)).toEqual({ title: 'T', location: 'L', description: 'D', all_day: true, start: '2026-12-01', end: '2026-12-04', tz: '' });
  });
  it('round-trips a timed event and keeps its zone', () => {
    const e = ev({ start: '2026-12-01T09:00:00Z', end: '2026-12-01T10:30:00Z', tz: 'Asia/Kolkata' });
    expect(formToBody(eventToForm(e, Z), Z, e.tz)).toEqual({
      title: 'T', location: 'L', description: 'D', all_day: false, start: e.start, end: e.end, tz: 'Asia/Kolkata',
    });
  });
  it('a new event takes the zone', () => {
    expect(formToBody(newForm('2026-12-01', 9), Z).tz).toBe(Z);
  });
});

describe('newForm and moveStart', () => {
  it('newForm runs an hour, and ends 23:59 at hour 23', () => {
    expect(newForm('2026-12-01', 9)).toMatchObject({ startTime: '09:00', endTime: '10:00', endDate: '2026-12-01' });
    expect(newForm('2026-12-01', 23)).toMatchObject({ startTime: '23:00', endTime: '23:59', endDate: '2026-12-01' });
  });
  it('moveStart keeps the length', () => {
    const f = { ...newForm('2026-12-01', 10), endTime: '11:30' };
    expect(moveStart(f, '2026-12-01', '14:00')).toMatchObject({ endDate: '2026-12-01', endTime: '15:30' });
    expect(moveStart(f, '2026-12-01', '23:00')).toMatchObject({ endDate: '2026-12-02', endTime: '00:30' });
  });
  it('moveStart keeps an all-day span', () => {
    const f = { ...newForm('2026-12-01', 9), all_day: true, endDate: '2026-12-03' };
    expect(moveStart(f, '2026-12-10', '09:00').endDate).toBe('2026-12-12');
  });
});

describe('dayHeading', () => {
  it('names today and tomorrow', () => {
    expect(dayHeading('2026-11-30', '2026-11-30')).toBe('Today · Mon 30 Nov');
    expect(dayHeading('2026-12-01', '2026-11-30')).toBe('Tomorrow · Tue 1 Dec');
    expect(dayHeading('2026-12-02', '2026-11-30')).toBe('Wed 2 Dec');
  });
});
