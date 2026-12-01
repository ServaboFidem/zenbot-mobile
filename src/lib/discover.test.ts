import {
  CREDIT, addTimes, canRefresh, canRun, categoryChips, categoryOf, clockText, countLabel, filterEvents, isDay, listingLink,
  lookStep, needsCredit, pickedLine, readLabel, refreshNotice, rowWhen, shownCards, signupStep, whenLabel, whereLabel, withState,
  type Card, type Digest, type DiscoverStatus, type Listing, type PoolEvent,
} from './discover';

const L = (over: Partial<Listing> = {}): Listing => ({
  name: 'Gig', start_date: '2026-12-05', start_time: '19:30', end_date: '2026-12-05', end_time: '22:00',
  venue: 'The Basement', city: 'Columbus', category_names: ['Music'], source: 'eventbrite',
  timezone: 'America/New_York', url: 'https://www.eventbrite.com/e/1', ...over,
});
const status = (over: Partial<DiscoverStatus> = {}): DiscoverStatus => ({
  set_up: true, running: false, refreshing: false, refresh: { last: '', error: '', pool: 0 }, ...over,
});

describe('addTimes', () => {
  it('a timed listing gives instants in its own zone', () => {
    expect(addTimes(L())).toEqual({ start: '2026-12-06T00:30:00Z', end: '2026-12-06T03:00:00Z' });
  });
  it('no usable end means an hour after the start', () => {
    expect(addTimes(L({ end_time: '' }))).toEqual({ start: '2026-12-06T00:30:00Z', end: '2026-12-06T01:30:00Z' });
    expect(addTimes(L({ end_time: '18:00' }))).toEqual({ start: '2026-12-06T00:30:00Z', end: '2026-12-06T01:30:00Z' });
  });
  it('an end on a later day', () => {
    expect(addTimes(L({ end_date: '2026-12-06', end_time: '01:00' }))).toEqual({ start: '2026-12-06T00:30:00Z', end: '2026-12-06T06:00:00Z' });
  });
  it('a start inside the spring gap is the first real minute', () => {
    expect(addTimes(L({ start_date: '2027-03-14', start_time: '02:30', end_date: '', end_time: '' })))
      .toEqual({ start: '2027-03-14T07:00:00Z', end: '2027-03-14T08:00:00Z' });
  });
  it('all day: the start date and the day after the last day', () => {
    expect(addTimes(L({ start_time: '', end_time: '' }))).toEqual({ start: '2026-12-05', end: '2026-12-06' });
    expect(addTimes(L({ start_time: '', end_time: '', end_date: '2026-12-07' }))).toEqual({ start: '2026-12-05', end: '2026-12-08' });
    expect(addTimes(L({ start_time: '', end_time: '', end_date: '2026-12-01' }))).toEqual({ start: '2026-12-05', end: '2026-12-06' });
  });
  it('refuses what the computer would', () => {
    expect(addTimes(L({ start_date: '2026-02-30' }))).toBeNull();
    expect(addTimes(L({ start_time: '7pm' }))).toBeNull();
    expect(addTimes(L({ timezone: '' }))).toBeNull();
    expect(addTimes(L({ timezone: 'Mars/Olympus' }))).toBeNull();
    expect(addTimes(null)).toBeNull();
  });
});

describe('labels', () => {
  it('clockText', () => {
    expect(clockText('00:05')).toBe('12:05 AM');
    expect(clockText('12:00')).toBe('12:00 PM');
    expect(clockText('19:30')).toBe('7:30 PM');
    expect(clockText('25:00')).toBe('');
  });
  it('whenLabel on the listing’s own clock, naming its zone when it differs', () => {
    expect(whenLabel(L(), 'America/New_York')).toBe('Sat 5 Dec, 7:30 PM – 10:00 PM');
    expect(whenLabel(L(), 'Europe/London')).toBe('Sat 5 Dec, 7:30 PM – 10:00 PM EST');
    expect(whenLabel(L({ end_date: '2026-12-06', end_time: '01:00' }), 'America/New_York')).toBe('Sat 5 Dec, 7:30 PM – Sun 6 Dec, 1:00 AM');
    expect(whenLabel(L({ start_time: '', end_time: '' }), 'America/New_York')).toBe('Sat 5 Dec, all day');
    expect(whenLabel(L({ start_time: '', end_time: '', end_date: '2026-12-06' }), 'America/New_York')).toBe('Sat 5 Dec – Sun 6 Dec, all day');
    expect(whenLabel(L({ start_date: 'soon' }))).toBe('Date not given');
    expect(whenLabel(L({ end_time: '' }), 'America/New_York')).toBe('Sat 5 Dec, 7:30 PM');
  });
  it('whereLabel adds the city unless the venue has it', () => {
    expect(whereLabel(L())).toBe('The Basement, Columbus');
    expect(whereLabel(L({ venue: 'Columbus Commons' }))).toBe('Columbus Commons');
    expect(whereLabel(L({ venue: '' }))).toBe('Columbus');
    expect(whereLabel({})).toBe('');
  });
  it('rowWhen and categoryOf', () => {
    expect(rowWhen(L())).toBe('Sat 5 Dec · 7:30 PM');
    expect(rowWhen(L({ start_time: '' }))).toBe('Sat 5 Dec · All day');
    expect(rowWhen(L({ start_date: '' }))).toBe('Date not given');
    expect(categoryOf(L())).toBe('Music');
    expect(categoryOf(L({ category_names: [] }))).toBe('');
  });
  it('pickedLine', () => {
    expect(pickedLine({ id: 'd', kind: 'weekly', note: '', created_at: '2026-11-28T14:00:00Z', cards: [] }, 'America/New_York')).toBe('Picked Sat 28 Nov');
    expect(pickedLine({ id: 'd', kind: 'weekly', note: '', created_at: 'x', cards: [] })).toBe('');
  });
});

describe('listingLink', () => {
  it('Eventbrite links only to Eventbrite', () => {
    expect(listingLink(L())).toEqual({ href: 'https://www.eventbrite.com/e/1', label: 'View on Eventbrite' });
    expect(listingLink(L({ url: 'https://evil.example/e/1' }))).toEqual({ href: '', label: '' });
    expect(listingLink(L({ source: '', url: 'https://www.eventbrite.com/e/2' })).label).toBe('View on Eventbrite');
  });
  it('FindLocal to any https page; other sources to none', () => {
    expect(listingLink(L({ source: 'findlocal', url: 'https://venue.example/x' }))).toEqual({ href: 'https://venue.example/x', label: 'View event page' });
    expect(listingLink(L({ source: 'findlocal', url: 'http://venue.example/x' })).href).toBe('');
    expect(listingLink(L({ source: 'facebook', url: 'https://facebook.com/e' })).href).toBe('');
    expect(listingLink(L({ url: undefined })).href).toBe('');
  });
  it('the FindLocal credit', () => {
    expect(CREDIT.href).toBe('https://findlocal.community');
    expect(needsCredit([L(), L({ source: 'findlocal' })])).toBe(true);
    expect(needsCredit([L()])).toBe(false);
  });
});

describe('digests', () => {
  const card = (id: string, state: Card['state']): Card => ({
    ...L(), id, event_id: `e${id}`, digest_id: 'd', why: 'You like jazz', state, calendar_event_id: '', image: null,
  });
  it('shownCards leaves out dismissed ones', () => {
    const d: Digest = { id: 'd', kind: 'weekly', note: '', created_at: '', cards: [card('1', 'new'), card('2', 'dismissed'), card('3', 'added')] };
    expect(shownCards(d).map(c => c.id)).toEqual(['1', '3']);
    expect(shownCards(null)).toEqual([]);
  });
  it('refreshNotice', () => {
    expect(refreshNotice(status())).toBe('');
    expect(refreshNotice(status({ refresh: { last: '', error: 'refused', pool: 0 } }))).toBe('Eventbrite is turning requests away for now.');
    expect(refreshNotice(status({ refresh: { last: '', error: 'weird', pool: 4 } }))).toBe('The last read of events did not finish. Showing what was read.');
    expect(refreshNotice(status({ findlocal: { last_error: 'key' } }))).toBe('FindLocal did not accept the key. Check it on your computer.');
  });
  it('canRun', () => {
    expect(canRun(status(), true, false)).toBe(true);
    expect(canRun(status(), false, false)).toBe(false);
    expect(canRun(status(), true, true)).toBe(false);
    expect(canRun(status({ running: true }), true, false)).toBe(false);
    expect(canRun(status({ set_up: false }), true, false)).toBe(false);
    expect(canRun(null, true, false)).toBe(false);
  });
});

describe('lookStep', () => {
  it('a run this phone started ends on its first new digest', () => {
    expect(lookStep({ since: 0, now: 1000, known: ['a'], digests: [{ id: 'b' }, { id: 'a' }], running: true }))
      .toMatchObject({ done: true, notice: 'New events are in.' });
  });
  it('waits for the run to appear, then believes it stopped', () => {
    expect(lookStep({ since: 0, now: 5000, known: ['a'], digests: [{ id: 'a' }], running: false }).done).toBe(false);
    expect(lookStep({ since: 0, now: 21000, known: ['a'], digests: [{ id: 'a' }], running: false }))
      .toMatchObject({ done: true, notice: 'The scout finished without new picks.' });
    expect(lookStep({ since: 0, now: 5000, known: ['a'], digests: [{ id: 'a' }], running: false, seenRunning: true }).done).toBe(true);
  });
  it('a failed load never decides the scout stopped', () => {
    expect(lookStep({ since: 0, now: 60000, known: ['a'], digests: null, running: false }).done).toBe(false);
  });
  it('gives up at the limit', () => {
    expect(lookStep({ since: 0, now: 15 * 60 * 1000 + 1, digests: null })).toMatchObject({ done: true, notice: 'The scout has not finished. Check back later.' });
  });
  it('a run it did not start ends only when seen stopped', () => {
    expect(lookStep({ since: 0, now: 1000, known: ['a'], digests: [{ id: 'b' }], running: true, mine: false }).done).toBe(false);
    expect(lookStep({ since: 0, now: 1000, known: ['a'], digests: [{ id: 'b' }], running: false, mine: false }))
      .toMatchObject({ done: true, notice: '', arrived: true });
  });
});

describe('signupStep', () => {
  it('asks once on coming back', () => {
    let s = signupStep(null, { type: 'opened', id: 'c1' });
    expect(s).toEqual({ pending: 'c1', ask: null });
    s = signupStep(s.pending, { type: 'back' });
    expect(s).toEqual({ pending: null, ask: 'c1' });
    expect(signupStep(s.pending, { type: 'back' })).toEqual({ pending: null, ask: null });
    expect(signupStep('c1', { type: 'answered' })).toEqual({ pending: null, ask: null });
  });
});

describe('All events', () => {
  const ev = (id: string, over: Partial<Listing> = {}): PoolEvent => ({ ...L(over), id, state: '' });
  const pool = [
    ev('1', { name: 'Jazz Night', category_names: ['Music'] }),
    ev('2', { name: 'Pottery', venue: 'Clay Studio', city: 'Dublin', category_names: ['Arts'] }),
    ev('3', { name: 'Blues Jam', category_names: ['Music', 'Nightlife'] }),
  ];
  it('filterEvents matches every word in name, venue or city, within the category', () => {
    expect(filterEvents(pool, '', '').map(e => e.id)).toEqual(['1', '2', '3']);
    expect(filterEvents(pool, 'jazz', '').map(e => e.id)).toEqual(['1']);
    expect(filterEvents(pool, 'clay dublin', '').map(e => e.id)).toEqual(['2']);
    expect(filterEvents(pool, '  ', 'Music').map(e => e.id)).toEqual(['1', '3']);
    expect(filterEvents(pool, 'basement', 'Arts')).toEqual([]);
  });
  it('categoryChips: most common first', () => {
    expect(categoryChips(pool)).toEqual(['Music', 'Arts', 'Nightlife']);
    expect(categoryChips(pool, 1)).toEqual(['Music']);
  });
  it('countLabel and readLabel', () => {
    expect(countLabel(734, 734)).toBe('734 events');
    expect(countLabel(12, 1640)).toBe('12 of 1,640 events');
    expect(countLabel(1, 1)).toBe('1 event');
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(readLabel('', now)).toBe('Not read yet');
    expect(readLabel('2026-12-01T11:59:30Z', now)).toBe('Read just now');
    expect(readLabel('2026-12-01T00:00:00Z', now)).toBe('Read 12 hours ago');
    expect(readLabel('2026-11-30T12:00:00Z', now)).toBe('Read 1 day ago');
  });
  it('canRefresh: no sooner than the computer’s 12 hours', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(canRefresh(status(), now, true)).toBe(true);
    expect(canRefresh(status({ refresh: { last: '2026-12-01T06:00:00Z', error: '', pool: 1 } }), now, true)).toBe(false);
    expect(canRefresh(status({ refresh: { last: '2026-11-30T23:00:00Z', error: '', pool: 1 } }), now, true)).toBe(true);
    expect(canRefresh(status({ refreshing: true }), now, true)).toBe(false);
    expect(canRefresh(status(), now, false)).toBe(false);
  });
  it('withState', () => {
    expect(withState(pool, '2', 'added').map(e => e.state)).toEqual(['', 'added', '']);
  });
  it('isDay', () => {
    expect(isDay('2026-12-01')).toBe(true);
    expect(isDay('2026-13-01')).toBe(false);
  });
});
