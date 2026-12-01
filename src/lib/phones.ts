// Settings › Phone: the paired phones the computer lists (GET /phones) and whether it serves ZenBot to the tailnet
// (GET /tailscale/status). Reach ZenBot from your phone is shown, never switched: turning it off cuts this phone off
// too, so it changes only on the computer. A phone's name was typed on that phone: plain text.

export interface Phone {
  id: string;
  name: string;
  paired_at: string;
  last_seen_at: string | null;
  expires_at: string;
  you?: boolean;
}

export interface Phones {
  phones: Phone[];
  /** The harness's sentence when phones.json could not be read: no phone can sign in until it is fixed. */
  error: string;
}

export interface Reach {
  state: string;
  sentence: string;
  address: string;
}

export const MAX_PHONES = 10;
export const FOOTNOTE = `At most ${MAX_PHONES} phones. To add one, make a pairing code on your computer.`;
export const REACH_NOTE = 'Turning this off disconnects every phone, this one too, so it changes only on your computer.';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The answer of GET /phones, keeping only well-formed phones; this phone first, then the most recently seen. */
export function readPhones(body: unknown): Phones {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const list = Array.isArray(b.phones) ? b.phones : [];
  const phones: Phone[] = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const r = p as Record<string, unknown>;
    if (!str(r.id)) continue;
    phones.push({
      id: str(r.id), name: str(r.name) || 'A phone', paired_at: str(r.paired_at),
      last_seen_at: str(r.last_seen_at) || null, expires_at: str(r.expires_at), you: r.you === true,
    });
  }
  const seen = (p: Phone) => Date.parse(p.last_seen_at || p.paired_at) || 0;
  phones.sort((a, b) => Number(!!b.you) - Number(!!a.you) || seen(b) - seen(a));
  return { phones, error: str(b.error) };
}

export function readReach(body: unknown): Reach {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return { state: str(b.state), sentence: str(b.sentence), address: str(b.address) };
}

/** "Reach ZenBot from your phone: on" or ": off"; anything but `on` is off as far as this phone can tell. */
export function reachLine(r: Reach | null): string {
  return `Reach ZenBot from your phone: ${r?.state === 'on' ? 'on' : 'off'}`;
}

const DAY_MS = 86_400_000;

/** "30 Nov" this year, "30 Nov 2025" another year; empty when unreadable. */
export function shortDate(iso: string | null | undefined, now = Date.now()): string {
  const t = Date.parse(iso || '');
  if (Number.isNaN(t)) return '';
  const d = new Date(t);
  const day = `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}`;
  return d.getFullYear() === new Date(now).getFullYear() ? day : `${day} ${d.getFullYear()}`;
}

/** "Paired 30 Nov · Last seen today" or "· Never seen". */
export function seenLine(p: Phone, now = Date.now()): string {
  const paired = shortDate(p.paired_at, now);
  const last = p.last_seen_at ? Date.parse(p.last_seen_at) : NaN;
  let seen = 'Never seen';
  if (!Number.isNaN(last)) {
    const days = Math.floor(startOfDay(now) / DAY_MS) - Math.floor(startOfDay(last) / DAY_MS);
    seen = days <= 0 ? 'Last seen today' : days === 1 ? 'Last seen yesterday' : `Last seen ${shortDate(p.last_seen_at, now)}`;
  }
  return paired ? `Paired ${paired} · ${seen}` : seen;
}

function startOfDay(t: number): number {
  const d = new Date(t);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

/** "Expires 28 Feb if unused". */
export function expiresLine(p: Phone, now = Date.now()): string {
  const d = shortDate(p.expires_at, now);
  return d ? `Expires ${d} if unused` : '';
}
