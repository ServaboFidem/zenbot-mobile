// Music, This week: the newest weekly digest the music librarian saved (GET /music/digests), its album cards, and the
// three things a card takes: Want it (the Discogs wantlist), Pass and I own this. Listening opens the album on YouTube
// Music. A card's text (the "why", titles, tracks) was written by the librarian or comes from Discogs: plain text.
// In part a port of the desktop's `src/gui/music/helpers.js` and `music-api.js`.

export interface Track {
  title: string;
}

export interface AlbumCard {
  id: string;
  artist: string;
  album: string;
  year: string;
  style: string;
  era: string;
  why: string;
  tracks: string[];
  shelf: string[];
  cover: string; // a harness path (/music/covers/{id}) or ''
  youtube: string; // the album's YouTube Music address, or ''
  reaction: Reaction | null;
  on_wantlist: boolean;
}

export type Reaction = 'wanted' | 'passed' | 'owned' | 'listened';

export interface Digest {
  id: string;
  kind: string;
  week_of: string;
  note: string;
  read_at: string;
  cards: AlbumCard[];
}

export interface MusicStatus {
  enabled: boolean;
  digest: string; // on, off, needs_token...
  focus: string[];
  routine_id: string;
  unread: number;
}

export const REACTION_LABELS: Record<Reaction, string> = {
  wanted: 'Added to your wantlist', passed: 'Passed', owned: 'Marked as owned', listened: 'Opened for listening',
};

const WANT_NOTES: Record<string, string> = {
  not_found: 'Discogs could not find this release to add.',
  private: 'Discogs would not let this account change the wantlist.',
  token_invalid: 'Discogs rejected the saved token. Paste a fresh one in Music settings on your computer.',
  token_other_user: 'The saved token belongs to a different Discogs account.',
  rate_limited: 'Discogs is asking for a pause. Try again in a minute.',
  network: 'Your computer could not reach Discogs. Try again later.',
};
export const wantNote = (kind: string): string => WANT_NOTES[kind] || 'Could not add this to your Discogs wantlist.';

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const REACTIONS = new Set(['wanted', 'passed', 'owned', 'listened']);

export function readCard(v: unknown): AlbumCard | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  if (!str(c.id)) return null;
  const links = (c.links && typeof c.links === 'object' ? c.links : {}) as Record<string, unknown>;
  const cover = str(c.cover_url);
  return {
    id: str(c.id), artist: str(c.artist), album: str(c.album) || 'An album', year: str(c.year), style: str(c.style), era: str(c.era),
    why: str(c.why),
    tracks: (Array.isArray(c.standout_tracks) ? c.standout_tracks : []).map(t => (t && typeof t === 'object' ? str((t as Track).title) : str(t))).filter(Boolean),
    shelf: strs(c.similar_to_owned),
    cover: /^\/music\/covers\/\d+$/.test(cover) ? cover : '',
    youtube: str(links.youtube_music),
    reaction: REACTIONS.has(str(c.reaction)) ? (str(c.reaction) as Reaction) : null,
    on_wantlist: c.on_wantlist === true,
  };
}

export function readDigests(body: unknown): Digest[] {
  const out: Digest[] = [];
  for (const v of Array.isArray(body) ? body : []) {
    if (!v || typeof v !== 'object') continue;
    const d = v as Record<string, unknown>;
    if (!str(d.id)) continue;
    out.push({
      id: str(d.id), kind: str(d.kind), week_of: str(d.week_of), note: str(d.note), read_at: str(d.read_at),
      cards: (Array.isArray(d.cards) ? d.cards : []).map(readCard).filter((c): c is AlbumCard => !!c),
    });
  }
  return out;
}

export function readStatus(body: unknown): MusicStatus {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const settings = (b.settings && typeof b.settings === 'object' ? b.settings : {}) as Record<string, unknown>;
  return {
    enabled: b.enabled === true, digest: str(b.digest), focus: strs(settings.focus), routine_id: str(b.routine_id),
    unread: typeof b.unread === 'number' ? b.unread : 0,
  };
}

/** This week's digest: the newest weekly one (the list is newest first). */
export const currentWeekly = (digests: Digest[]): Digest | null => digests.find(d => d.kind === 'weekly') ?? null;

/** "Week of 28 Nov" from 2026-11-28; "Your weekly digest" when there is none. */
export function weekTitle(d: Digest | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d?.week_of ?? '');
  if (!m) return 'Your weekly digest';
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `Week of ${date.getDate()} ${date.toLocaleDateString('en-GB', { month: 'short' })}`;
}

/** "2001 · Hard bop". */
export const metaLine = (c: AlbumCard): string => [c.year, c.style].filter(Boolean).join(' · ');

/** Where Listen goes: the album's own YouTube Music page when the computer found one, else a YouTube Music search.
 *  Only an https address on music.youtube.com is opened. */
export function listenUrl(c: AlbumCard): string {
  try {
    const u = new URL(c.youtube);
    if (u.protocol === 'https:' && u.hostname === 'music.youtube.com' && !u.username && !u.password) return u.toString();
  } catch {
    // not an address: search instead
  }
  return `https://music.youtube.com/search?q=${encodeURIComponent(`${c.artist} ${c.album}`.trim())}`;
}

/** The line under a card's buttons. */
export function statusLine(c: AlbumCard): string {
  if (c.reaction) return REACTION_LABELS[c.reaction];
  return c.on_wantlist ? 'On your Discogs wantlist' : 'Checked against your shelf and past picks';
}

/** What the page says when there is no digest to show, or '' when there is one. */
export function emptyLine(status: MusicStatus | null, digest: Digest | null): string {
  if (digest) return '';
  if (!status) return 'Music has not loaded yet.';
  if (!status.enabled) return 'Music is off. Turn it on in Music settings on your computer.';
  if (status.digest === 'needs_token') return 'Weekly picks need a Discogs token. Add one in Music settings on your computer.';
  if (status.digest === 'on') return 'Your first digest is on its way. It arrives on the routine’s schedule.';
  return 'Turn the weekly digest on in Music settings on your computer to get one every week.';
}

/** A card with its new state, in a digest. */
export const withCard = (d: Digest, card: AlbumCard): Digest => ({ ...d, cards: d.cards.map(c => (c.id === card.id ? card : c)) });
