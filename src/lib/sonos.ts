// Music, Sonos: the speakers as the computer sees them (GET /sonos/rooms), the Favorites (GET /sonos/favorites), and the
// commands (POST /sonos/play, /control, /volume). The computer enforces the volume ceiling; the phone only keeps its
// buttons inside it. Room names, titles and artists come from the speakers and music services: plain text. A port in
// part of the desktop's `src/gui/sonos-panel.js`.

export interface Room {
  name: string;
  group: string; // its lead's name
  lead: boolean;
  model: string;
  state: string; // playing, paused, stopped...
  title: string;
  artist: string;
  volume: number | null;
}

export interface Group {
  lead: string;
  rooms: Room[]; // lead first
  state: string;
  title: string;
  artist: string;
}

export interface Favorite {
  title: string;
  kind: string;
}

export const POLL_MS = 5000;
export const VOLUME_STEP = 5;
export const NO_SPEAKERS = 'No Sonos speakers answer right now. Check Sonos in Settings > Speakers on your computer.';
export const NO_FAVORITES = 'There are no Sonos Favorites or playlists yet. Add some in the Sonos app, then pull to refresh.';
export const SONOS_OFF = 'Sonos is off. Turn it on in Settings > Speakers on your computer.';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function readRooms(body: unknown): { rooms: Room[]; ceiling: number } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const rooms: Room[] = [];
  for (const v of Array.isArray(b.rooms) ? b.rooms : []) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (!str(r.name)) continue;
    rooms.push({
      name: str(r.name), group: str(r.group) || str(r.name), lead: r.lead === true, model: str(r.model), state: str(r.state),
      title: str(r.title), artist: str(r.artist), volume: Number.isInteger(r.volume) ? (r.volume as number) : null,
    });
  }
  const ceiling = typeof b.max_volume === 'number' ? b.max_volume : 0;
  return { rooms, ceiling };
}

export function readFavorites(body: unknown): Favorite[] {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return (Array.isArray(b.favorites) ? b.favorites : [])
    .map(v => (v && typeof v === 'object' ? { title: str((v as Favorite).title), kind: str((v as Favorite).kind) } : null))
    .filter((f): f is Favorite => !!f && !!f.title);
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/** Speakers gathered into the groups that play together, lead first, groups by their lead's name. */
export function groupsOf(rows: Room[]): Group[] {
  const groups = new Map<string, Group>();
  for (const r of rows) {
    const g = groups.get(r.group) ?? { lead: r.group, rooms: [], state: '', title: '', artist: '' };
    g.rooms.push(r);
    if (r.lead || !g.state) Object.assign(g, { state: r.state, title: r.title, artist: r.artist });
    groups.set(r.group, g);
  }
  return [...groups.values()]
    .map(g => ({ ...g, rooms: [...g.rooms].sort((a, b) => Number(b.lead) - Number(a.lead) || byName(a.name, b.name)) }))
    .sort((a, b) => byName(a.lead, b.lead));
}

/** The speakers picked at first: the group that is playing, else the first speaker. */
export function initialPick(rows: Room[]): string[] {
  const playing = groupsOf(rows).find(g => g.state === 'playing');
  if (playing) return playing.rooms.map(r => r.name);
  return rows.length ? [rows[0].name] : [];
}

export const togglePick = (picked: string[], name: string): string[] =>
  (picked.includes(name) ? picked.filter(n => n !== name) : [...picked, name]);

/** The picked speakers in the list's order, leaving out any that are gone. The first leads the group. */
export const orderPicked = (picked: string[], rows: Room[]): string[] => rows.map(r => r.name).filter(n => picked.includes(n));

/** Favorites whose title holds every word typed, any case. */
export function matchFavorites(favs: Favorite[], query: string): Favorite[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? favs.filter(f => words.every(w => f.title.toLowerCase().includes(w))) : favs;
}

export const toggleAction = (state: string): 'pause' | 'resume' => (state === 'playing' ? 'pause' : 'resume');

/** The volume a − or + press asks for: 0 at the bottom; at the top, the ceiling, or the speaker's own volume when it is
 *  already louder (it can still come down; the computer refuses going up past the ceiling). Null when nothing changes. */
export function nextVolume(current: number | null, by: number, ceiling: number): number | null {
  if (current === null) return null;
  const top = Math.max(ceiling, current);
  const want = Math.min(top, Math.max(0, current + by));
  if (by > 0 && want > ceiling) return current >= ceiling ? null : ceiling;
  return want === current ? null : want;
}

/** "Playing", "Paused" or "Stopped", and what plays: "Blue Train · John Coltrane". */
export function nowLine(g: Group): string {
  const what = [g.title, g.artist].filter(Boolean).join(' · ');
  const state = g.state === 'playing' ? 'Playing' : g.state === 'paused' ? 'Paused' : g.state ? 'Stopped' : '';
  return [state, what].filter(Boolean).join(': ') || 'Nothing playing';
}
