// Settings › Notifications › Spoken briefing: the morning briefing on the Sonos speakers (GET /briefings,
// PUT /briefings/morning, DELETE /briefings/morning, POST /briefings/morning/play). Times are the computer's clock.
// The sentences in `validate` and READINESS are the computer's own (src/briefing/settings.py `check`,
// src/briefing/routes.py NOT_READY): keep them equal. A port in part of the desktop's `src/gui/briefings.js`.

export interface Slot {
  days: number[]; // 0 = Monday .. 6 = Sunday
  time: string; // HH:MM, 24-hour
}

export interface RunMark {
  outcome: string;
  reason?: string;
  slot?: string;
  played?: number;
  failed?: Record<string, unknown>;
  phone_paused?: string[];
}

export interface Briefing {
  kind: string;
  enabled: boolean;
  slots: Slot[];
  speakers: string[] | null; // null: every speaker
  volume: number;
  next_run: string | null;
  last_run: RunMark | null;
  last_skip: RunMark | null;
  state: string; // idle, building, playing
  ready: boolean;
  reason: string;
}

export interface BriefingStatus {
  briefings: Briefing[];
  ready: boolean;
  reason: string;
  ceiling: number;
  rooms: string[];
  hosted: string; // the provider the text goes to, '' or 'kokoro' when it stays on the computer
  error: string;
}

export interface BriefingForm {
  enabled: boolean;
  slots: Slot[];
  speakers: string[] | null;
  volume: number;
}

export const KIND = 'morning';
export const MAX_SLOTS = 7;
export const MAX_SPEAKERS = 32;
export const VOLUME_MAX = 100;
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const SAYS_LINE = "What it says: a good-morning greeting, a new joke, the weather, today's birthdays and today's calendar.";

const READINESS: Record<string, string> = {
  sonos_off: 'Sonos is off. Switch it on in Settings > Speakers.',
  no_speakers: 'No Sonos speaker was found.',
  no_voice: 'Set up a voice in Settings > Models > Jobs > Read aloud on your computer first.',
  ceiling_zero: 'Your Sonos volume limit is 0.',
};
export const readinessLine = (reason: string): string => (!reason ? '' : READINESS[reason] || 'The briefing is not ready.');

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function readSlot(v: unknown): Slot | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  const days = Array.isArray(s.days) ? s.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  return { days, time: str(s.time) };
}

function readMark(v: unknown): RunMark | null {
  if (!v || typeof v !== 'object') return null;
  const m = v as Record<string, unknown>;
  if (!str(m.outcome)) return null;
  return {
    outcome: str(m.outcome), reason: str(m.reason) || undefined, slot: str(m.slot) || undefined,
    played: typeof m.played === 'number' ? m.played : undefined,
    failed: m.failed && typeof m.failed === 'object' ? (m.failed as Record<string, unknown>) : undefined,
    phone_paused: Array.isArray(m.phone_paused) ? m.phone_paused.filter((x): x is string => typeof x === 'string') : undefined,
  };
}

export function readBriefingStatus(body: unknown): BriefingStatus {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const briefings: Briefing[] = [];
  for (const v of Array.isArray(b.briefings) ? b.briefings : []) {
    if (!v || typeof v !== 'object') continue;
    const x = v as Record<string, unknown>;
    if (!str(x.kind)) continue;
    briefings.push({
      kind: str(x.kind), enabled: x.enabled === true,
      slots: (Array.isArray(x.slots) ? x.slots : []).map(readSlot).filter((s): s is Slot => !!s),
      speakers: Array.isArray(x.speakers) ? x.speakers.filter((s): s is string => typeof s === 'string') : null,
      volume: typeof x.volume === 'number' ? x.volume : 0,
      next_run: str(x.next_run) || null, last_run: readMark(x.last_run), last_skip: readMark(x.last_skip),
      state: str(x.state) || 'idle', ready: x.ready === true, reason: str(x.reason),
    });
  }
  return {
    briefings, ready: b.ready === true, reason: str(b.reason), ceiling: typeof b.ceiling === 'number' ? b.ceiling : 0,
    rooms: Array.isArray(b.rooms) ? b.rooms.filter((r): r is string => typeof r === 'string') : [],
    hosted: str(b.hosted), error: str(b.error),
  };
}

/** "06:45" as "6:45 AM". */
export function clock12(time: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m) return time;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Days as "Mon–Fri" for a run of three or more, else a comma list ("Sat, Sun"). */
export function daysLabel(days: number[]): string {
  const d = [...new Set(days)].sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const x of d) {
    const last = runs[runs.length - 1];
    if (last && last[1] === x - 1) last[1] = x; else runs.push([x, x]);
  }
  return runs.flatMap(([a, b]) => (b - a >= 2 ? [`${DAY_NAMES[a]}–${DAY_NAMES[b]}`] : Array.from({ length: b - a + 1 }, (_, i) => DAY_NAMES[a + i]))).join(', ');
}

/** "Mon–Fri at 6:45 AM · Sat, Sun at 8:30 AM". */
export const scheduleLabel = (slots: Slot[]): string => slots.map(s => `${daysLabel(s.days)} at ${clock12(s.time)}`).join(' · ');

const SKIP_WHY: Record<string, string> = {
  sonos_off: 'Sonos is off', no_speakers: 'no Sonos speaker was found', no_voice: 'no voice is set up', ceiling_zero: 'your Sonos volume limit is 0',
};
const list = (names: string[]) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** The last run in words, or ''. */
export function lastRunLine(lastRun: RunMark | null, lastSkip: RunMark | null): string {
  const r = lastRun || lastSkip;
  if (!r) return '';
  if (r.outcome === 'played') {
    const n = r.played || 0;
    let line = `played on ${n} ${n === 1 ? 'speaker' : 'speakers'}`;
    const failed = Object.keys(r.failed || {});
    if (failed.length) line += `; ${list(failed)} did not answer`;
    for (const p of r.phone_paused || []) line += `; ${p} was playing from a phone: press play there to resume.`;
    return line;
  }
  if (r.outcome === 'skipped_late') {
    const m = /T(\d{2}):(\d{2})/.exec(r.slot || '');
    return m ? `skipped: ZenBot was not running at ${Number(m[1])}:${m[2]}` : 'skipped: ZenBot was not running';
  }
  if (r.outcome === 'skipped') return r.reason && SKIP_WHY[r.reason] ? `skipped: ${SKIP_WHY[r.reason]}` : 'skipped';
  if (r.outcome === 'failed') return r.reason ? `failed: ${r.reason}` : 'failed';
  return '';
}

/** The computer's sentence for a form it would refuse, else ''. */
export function validate(form: BriefingForm, ceiling: number): string {
  const slots = form.slots;
  if (!slots.length) return 'Add at least one day and time.';
  if (slots.length > MAX_SLOTS) return `Use at most ${MAX_SLOTS} lines.`;
  const seen = new Set<number>();
  for (const s of slots) {
    if (!s.days.length) return 'Pick at least one day for each line.';
    if (!TIME_RE.test(s.time)) return 'Enter each time as HH:MM, from 00:00 to 23:59.';
    if (new Set(s.days).size !== s.days.length || s.days.some(d => seen.has(d))) return 'Each day can have only one time.';
    s.days.forEach(d => seen.add(d));
  }
  if (form.enabled && !(ceiling >= 1)) return READINESS.ceiling_zero;
  const top = form.enabled ? Math.min(ceiling, VOLUME_MAX) : VOLUME_MAX;
  if (!Number.isInteger(form.volume) || form.volume < 1 || form.volume > top) return `Pick a volume from 1 to ${top}.`;
  if (form.speakers !== null) {
    if (form.speakers.length < 1 || form.speakers.length > MAX_SPEAKERS) return `Pick from 1 to ${MAX_SPEAKERS} speakers, or use every speaker.`;
  }
  return '';
}

/** Weekdays at 06:45 on every speaker, at volume min(25, the limit). */
export const defaultForm = (ceiling: number): BriefingForm => ({
  enabled: true, slots: [{ days: [0, 1, 2, 3, 4], time: '06:45' }], speakers: null, volume: Math.max(1, Math.min(25, ceiling)),
});

export const toForm = (b: Briefing): BriefingForm => ({
  enabled: b.enabled, slots: b.slots.map(s => ({ days: [...s.days], time: s.time })), speakers: b.speakers ? [...b.speakers] : null, volume: b.volume,
});

/** The body the switch on the Notifications page saves: the saved volume to switch off, min(volume, limit) to switch on. */
export const toggleBody = (b: Briefing, enabled: boolean, ceiling: number): BriefingForm => ({
  enabled, slots: b.slots, speakers: b.speakers, volume: enabled ? Math.min(b.volume, Math.max(0, ceiling)) : b.volume,
});

/** Day `d` ticked or unticked on line `i`. Ticking it takes it off any other line, so a day has one time. */
export function pickDay(slots: Slot[], i: number, d: number): Slot[] {
  const on = slots[i].days.includes(d);
  return slots.map((s, j) => {
    if (j === i) return { ...s, days: on ? s.days.filter(x => x !== d) : [...s.days, d].sort((a, b) => a - b) };
    return on ? s : { ...s, days: s.days.filter(x => x !== d) };
  });
}

/** A new line: the days no other line has, at 08:00; null when every day is taken or there are 7 lines. */
export function addLine(slots: Slot[]): Slot[] | null {
  if (slots.length >= MAX_SLOTS) return null;
  const taken = new Set(slots.flatMap(s => s.days));
  const free = [0, 1, 2, 3, 4, 5, 6].filter(d => !taken.has(d));
  return free.length ? [...slots, { days: free, time: '08:00' }] : null;
}

/** The speakers offered: those that answer now, then any saved one that does not (so it can be unticked). */
export function speakerChoices(rooms: string[], chosen: string[] | null): { name: string; missing: boolean }[] {
  const seen = new Set(rooms);
  const missing = (chosen ?? []).filter(n => !seen.has(n) && seen.add(n));
  return [...rooms.map(name => ({ name, missing: false })), ...missing.map(name => ({ name, missing: true }))];
}

export const stepVolume = (v: number, by: number, top: number): number => Math.min(top, Math.max(1, v + by));

/** Play now is offered while nothing is under way and the briefing could play. */
export const canPlay = (b: Briefing | undefined): boolean => b?.state === 'idle' && b?.ready === true;

/** The note about a hosted voice, or ''. */
export const hostedNote = (provider: string): string => (!provider || provider === 'kokoro' ? ''
  : `Your briefing, including calendar titles and birthday names, is sent to ${provider} to be spoken. Kokoro keeps it on your computer.`);

export const sameForm = (a: BriefingForm, b: BriefingForm): boolean => JSON.stringify(a) === JSON.stringify(b);
