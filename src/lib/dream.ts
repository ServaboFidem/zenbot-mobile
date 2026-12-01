// Settings › Memory › Dreaming: while the computer is idle, ZenBot reads the owner's own messages and writes a few
// facts into memory (GET /dream/status, PUT /dream/settings, POST /dream/run, GET /dream/facts; a fact is forgotten
// with DELETE /memory/{id}). Fact text is plain text. A port in part of the desktop's `src/gui/dream.js`.

export interface DreamStatus {
  enabled: boolean;
  idle_minutes: number;
  model: string;
  ready: boolean;
  dreaming: boolean;
  waiting: number;
  last_dream_at: string;
  learned: number;
  error: string;
  idle_reported: boolean;
}

export interface DreamFact {
  id: string;
  text: string;
  at: string;
  title: string;
}

export const MIN_MINUTES = 1;
export const MAX_MINUTES = 120;
export const PRIVACY = "Only the messages you typed are read, never a bot's reply. They are sent to the dreaming model chosen on your computer: a hosted model's provider receives them, a local model reads them on your computer.";
export const NO_MODEL = 'Choose a dreaming model on your computer first: Settings > Memory > Dreaming model.';
export const NO_REPORT = 'Dreaming starts on its own only while the desktop app is open on your computer. Dream now works from here.';

const ERRORS: Record<string, string> = {
  unreachable: 'The dreaming model could not be reached. Trying again in 10 minutes.',
  model: 'The dreaming model gave an answer that could not be used.',
  provider: "The dreaming model's provider refused the request. Check its key and limits. Trying again in 10 minutes.",
  store: 'A fact could not be saved to memory. Trying again in 10 minutes.',
  setup: 'The dreaming model cannot be used. Pick it again on your computer.',
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

export function readDreamStatus(body: unknown): DreamStatus {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return {
    enabled: b.enabled === true, idle_minutes: num(b.idle_minutes) || 5, model: str(b.model), ready: b.ready === true,
    dreaming: b.dreaming === true, waiting: num(b.waiting), last_dream_at: str(b.last_dream_at), learned: num(b.learned),
    error: str(b.error), idle_reported: b.idle_reported === true,
  };
}

export function readDreamFacts(body: unknown): DreamFact[] {
  return (Array.isArray(body) ? body : [])
    .map(v => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null))
    .filter((f): f is Record<string, unknown> => !!f && !!str(f.id) && !!str(f.text))
    .map(f => ({ id: str(f.id), text: str(f.text), at: str(f.at), title: str(f.title) }));
}

/** "today 3:12 AM", or "18 Nov, 3:12 AM" on another day, in the phone's clock. */
export function whenText(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return 'never';
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `today ${time}`;
  return `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}, ${time}`;
}

export function statusLine(s: DreamStatus | null, now = new Date()): string {
  if (!s) return '';
  if (s.dreaming) return 'Dreaming now…';
  const w = s.waiting;
  const l = s.learned;
  return `Waiting: ${w} ${w === 1 ? 'conversation' : 'conversations'} · Learned so far: ${l} ${l === 1 ? 'fact' : 'facts'} · Last dream: ${s.last_dream_at ? whenText(s.last_dream_at, now) : 'never'}`;
}

export const errorLine = (s: DreamStatus | null): string => ERRORS[s?.error ?? ''] ?? '';
export const canEnable = (s: DreamStatus | null): boolean => !!s?.model;
export const canRunNow = (s: DreamStatus | null, online: boolean): boolean => !!s?.ready && online && !s.dreaming;
export const needsDesktopNote = (s: DreamStatus | null): boolean => !!s?.enabled && !s.idle_reported;
export const stepMinutes = (m: number, by: number): number => Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, m + by));
