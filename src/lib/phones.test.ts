import { expiresLine, readPhones, reachLine, readReach, seenLine, shortDate } from '@/lib/phones';

const NOW = Date.parse('2026-12-01T12:00:00Z');

describe('readPhones', () => {
  it('keeps well-formed phones, this phone first, then the most recently seen', () => {
    const got = readPhones({
      phones: [
        { id: 'a', name: 'Old', paired_at: '2026-10-01T12:00:00Z', last_seen_at: '2026-10-02T12:00:00Z', expires_at: '2027-01-01T12:00:00Z' },
        { id: 'b', name: 'Pixel', paired_at: '2026-11-01T12:00:00Z', last_seen_at: null, expires_at: '', you: true },
        { id: 'c', name: 'New', paired_at: '2026-11-20T12:00:00Z', last_seen_at: '2026-11-30T12:00:00Z', expires_at: '' },
        { name: 'no id' }, null, 'x',
      ],
      error: '',
    });
    expect(got.phones.map(p => p.id)).toEqual(['b', 'c', 'a']);
    expect(got.phones[0].you).toBe(true);
    expect(got.phones[1].you).toBe(false);
  });

  it('carries the damaged-file sentence and survives a malformed answer', () => {
    expect(readPhones({ phones: [], error: 'The list of paired phones could not be read.' }).error).toMatch(/could not be read/);
    expect(readPhones(null)).toEqual({ phones: [], error: '' });
    expect(readPhones({ phones: 'nope' }).phones).toEqual([]);
  });

  it('names a phone with no name', () => {
    expect(readPhones({ phones: [{ id: 'a', name: '' }] }).phones[0].name).toBe('A phone');
  });
});

describe('reach', () => {
  it('is on only when the computer says on', () => {
    expect(reachLine(readReach({ state: 'on' }))).toBe('Reach ZenBot from your phone: on');
    expect(reachLine(readReach({ state: 'funnel' }))).toBe('Reach ZenBot from your phone: off');
    expect(reachLine(null)).toBe('Reach ZenBot from your phone: off');
  });
});

describe('dates', () => {
  it('drops the year this year and keeps it otherwise', () => {
    expect(shortDate('2026-11-30T12:00:00Z', NOW)).toBe('30 Nov');
    expect(shortDate('2027-02-28T12:00:00Z', NOW)).toBe('28 Feb 2027');
    expect(shortDate('nonsense', NOW)).toBe('');
  });

  it('says when a phone was paired and last seen', () => {
    const p = { id: 'a', name: 'P', paired_at: '2026-11-01T12:00:00Z', last_seen_at: '2026-12-01T09:00:00Z', expires_at: '2027-03-01T12:00:00Z' };
    expect(seenLine(p, NOW)).toBe('Paired 1 Nov · Last seen today');
    expect(seenLine({ ...p, last_seen_at: '2026-11-30T12:00:00Z' }, NOW)).toBe('Paired 1 Nov · Last seen yesterday');
    expect(seenLine({ ...p, last_seen_at: '2026-11-20T12:00:00Z' }, NOW)).toBe('Paired 1 Nov · Last seen 20 Nov');
    expect(seenLine({ ...p, last_seen_at: null }, NOW)).toBe('Paired 1 Nov · Never seen');
    expect(expiresLine(p, NOW)).toBe('Expires 1 Mar 2027 if unused');
    expect(expiresLine({ ...p, expires_at: '' }, NOW)).toBe('');
  });
});
