import { currentWeekly, emptyLine, listenUrl, readDigests, readStatus, statusLine, wantNote, weekTitle, withCard } from './music';

const raw = [
  { id: 'd2', kind: 'on_demand', week_of: '2026-11-30', cards: [] },
  {
    id: 'd1', kind: 'weekly', week_of: '2026-11-28', note: '', read_at: null, cards: [
      { id: 'c1', artist: 'Sun Ra', album: 'Lanquidity', year: 1978, style: 'Free Jazz', why: 'Because.', standout_tracks: [{ title: 'Where Pathways Meet' }, 'That\'s How I Feel'],
        similar_to_owned: ['Space Is the Place'], cover_url: '/music/covers/123', links: { youtube_music: 'https://music.youtube.com/browse/X' }, reaction: null, on_wantlist: false },
      { id: 'c2', artist: 'A', album: 'B', cover_url: 'https://evil.example/x.jpg', links: { youtube_music: 'javascript:alert(1)' }, reaction: 'bogus' },
      { nope: true },
    ],
  },
];

test('reads digests and cleans cards', () => {
  const ds = readDigests(raw);
  expect(ds).toHaveLength(2);
  const w = currentWeekly(ds)!;
  expect(w.id).toBe('d1');
  expect(w.cards).toHaveLength(2);
  expect(w.cards[0]).toMatchObject({ year: '1978', tracks: ['Where Pathways Meet', "That's How I Feel"], cover: '/music/covers/123', shelf: ['Space Is the Place'] });
  expect(w.cards[1].cover).toBe('');
  expect(w.cards[1].reaction).toBeNull();
  expect(readDigests('nope')).toEqual([]);
});

test('listen opens only YouTube Music over https, else a search', () => {
  const [, d] = readDigests(raw);
  expect(listenUrl(d.cards[0])).toBe('https://music.youtube.com/browse/X');
  expect(listenUrl(d.cards[1])).toBe('https://music.youtube.com/search?q=A%20B');
  expect(listenUrl({ ...d.cards[0], youtube: 'https://youtube.com.evil.example/x' })).toContain('/search?q=');
});

test('week title, status lines and want notes', () => {
  const [, d] = readDigests(raw);
  expect(weekTitle(d)).toBe('Week of 28 Nov');
  expect(weekTitle(null)).toBe('Your weekly digest');
  expect(statusLine(d.cards[0])).toBe('Checked against your shelf and past picks');
  expect(statusLine({ ...d.cards[0], on_wantlist: true })).toBe('On your Discogs wantlist');
  expect(statusLine({ ...d.cards[0], reaction: 'passed' })).toBe('Passed');
  expect(wantNote('rate_limited')).toMatch(/pause/);
  expect(wantNote('weird')).toBe('Could not add this to your Discogs wantlist.');
});

test('empty lines follow the status', () => {
  const s = readStatus({ enabled: true, digest: 'on', settings: { focus: ['Jazz'] }, unread: 2 });
  expect(s.focus).toEqual(['Jazz']);
  expect(emptyLine(s, null)).toMatch(/on its way/);
  expect(emptyLine({ ...s, enabled: false }, null)).toMatch(/Music is off/);
  expect(emptyLine({ ...s, digest: 'needs_token' }, null)).toMatch(/Discogs token/);
  const [, d] = readDigests(raw);
  expect(emptyLine(s, d)).toBe('');
});

test('withCard replaces one card', () => {
  const [, d] = readDigests(raw);
  const next = withCard(d, { ...d.cards[0], reaction: 'owned' });
  expect(next.cards[0].reaction).toBe('owned');
  expect(next.cards[1]).toBe(d.cards[1]);
});
