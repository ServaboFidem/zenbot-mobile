// Routines: a bot runs one of its attached skills on a schedule, kept and run by the computer's scheduler
// (GET/POST /routines, PUT/DELETE /routines/{id}, POST /routines/{id}/run). A schedule is weekly on chosen days, daily,
// or every N hours (1 to 168, as the desktop); its times are the computer's clock. The phone never works out a next
// run itself: the computer's `next_run` is shown. Ported in part from the desktop's `src/gui/routine-schedule.js`.
import { clockText } from '@/lib/discover';

export type Kind = 'weekly' | 'daily' | 'interval';

export interface Schedule {
  kind: Kind;
  days: number[]; // 0 = Monday .. 6 = Sunday
  time: string; // HH:MM, 24-hour
  hours: number;
}

export interface RunMark {
  at: string;
  outcome: string;
  reason?: string;
  session_id?: string;
}

export interface Routine {
  id: string;
  name: string;
  bot: string;
  skill: string;
  enabled: boolean;
  schedule: Schedule;
  managed_by: string;
  last_run: RunMark | null;
  last_skip: RunMark | null;
  next_run: string | null;
  error: string;
}

export interface RoutineForm {
  name: string;
  bot: string;
  skill: string;
  enabled: boolean;
  schedule: Schedule;
  managed_by: string;
}

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const MIN_HOURS = 1;
export const MAX_HOURS = 168;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function readMark(v: unknown): RunMark | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (!str(r.at)) return null;
  return { at: str(r.at), outcome: str(r.outcome), reason: str(r.reason) || undefined, session_id: str(r.session_id) || undefined };
}

function readSchedule(v: unknown): Schedule {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const kind: Kind = r.kind === 'daily' || r.kind === 'interval' ? r.kind : 'weekly';
  const days = Array.isArray(r.days) ? r.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  return { kind, days: [...new Set(days)].sort((a, b) => a - b), time: str(r.time) || '09:00', hours: typeof r.hours === 'number' ? r.hours : 0 };
}

/** The answer of GET /routines, keeping well-formed routines in the computer's order. */
export function readRoutines(body: unknown): Routine[] {
  const list = Array.isArray(body) ? body : [];
  const out: Routine[] = [];
  for (const x of list) {
    if (!x || typeof x !== 'object') continue;
    const r = x as Record<string, unknown>;
    if (!str(r.id)) continue;
    out.push({
      id: str(r.id), name: str(r.name) || 'A routine', bot: str(r.bot), skill: str(r.skill), enabled: r.enabled === true,
      schedule: readSchedule(r.schedule), managed_by: str(r.managed_by), last_run: readMark(r.last_run), last_skip: readMark(r.last_skip),
      next_run: str(r.next_run) || null, error: str(r.error),
    });
  }
  return out;
}

/** "Every Thursday at 9:00 AM", "Weekdays at 7:00 AM", "Every day at 6:30 PM", "Every 6 hours". */
export function scheduleSentence(s: Schedule): string {
  if (s.kind === 'interval') return s.hours === 1 ? 'Every hour' : `Every ${s.hours} hours`;
  const at = clockText(s.time) || s.time;
  if (s.kind === 'daily') return `Every day at ${at}`;
  const d = [...new Set(s.days)].sort((a, b) => a - b);
  if (!d.length) return 'No days chosen';
  if (d.length === 7) return `Every day at ${at}`;
  if (d.join() === '0,1,2,3,4') return `Weekdays at ${at}`;
  if (d.join() === '5,6') return `Weekends at ${at}`;
  if (d.length === 1) return `Every ${DAYS[d[0]]} at ${at}`;
  const names = d.map(i => DAYS[i].slice(0, 3));
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} at ${at}`;
}

const OUTCOMES: Record<string, string> = {
  started: 'running', ok: 'finished', failed: 'failed',
  skipped_overlap: 'skipped, the last run was still running', skipped_missed: 'skipped, missed while ZenBot was off',
};

/** "finished", or "failed: the skill is gone". */
export function outcomeText(m: RunMark): string {
  const word = OUTCOMES[m.outcome] || m.outcome;
  return m.outcome === 'failed' && m.reason ? `${word}: ${m.reason}` : word;
}

/** "Thu 3 Dec, 9:00 AM" in the phone's own clock; empty when unreadable. */
export function whenText(iso: string | null | undefined): string {
  const t = Date.parse(iso || '');
  if (Number.isNaN(t)) return '';
  const d = new Date(t);
  const day = `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}`;
  return `${day}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

/** "Next: Thu 3 Dec, 9:00 AM", "Next: paused" or "Next: none". */
export function nextLine(r: Routine): string {
  if (r.error) return 'Next: none';
  if (!r.enabled) return 'Next: paused';
  return `Next: ${whenText(r.next_run) || 'none'}`;
}

/** "Last: Mon 30 Nov, 9:00 AM, finished" or "Last: never". */
export function lastLine(r: Routine): string {
  return r.last_run ? `Last: ${whenText(r.last_run.at)}, ${outcomeText(r.last_run)}` : 'Last: never';
}

/** A run the computer has started and not yet settled. */
export const isRunning = (r: Routine): boolean => r.last_run?.outcome === 'started';

/** The slugs of skills attached to a bot that the catalog lists as skills (not MCP tools), with their names. */
export function botSkills(bot: { skills?: unknown } | undefined, catalog: unknown): { slug: string; name: string }[] {
  const attached = Array.isArray(bot?.skills) ? bot.skills.filter((s): s is string => typeof s === 'string') : [];
  const entries = Array.isArray(catalog) ? catalog : [];
  const names = new Map<string, string>();
  for (const e of entries) {
    if (e && typeof e === 'object' && (e as Record<string, unknown>).kind === 'skill') {
      const ref = str((e as Record<string, unknown>).ref);
      if (ref) names.set(ref, str((e as Record<string, unknown>).name) || ref);
    }
  }
  return attached.filter(s => names.has(s)).map(s => ({ slug: s, name: names.get(s)! }));
}

export function newForm(bot = '', skill = ''): RoutineForm {
  return { name: '', bot, skill, enabled: true, schedule: { kind: 'weekly', days: [3], time: '09:00', hours: 24 }, managed_by: '' };
}

export function routineToForm(r: Routine): RoutineForm {
  return { name: r.name, bot: r.bot, skill: r.skill, enabled: r.enabled, schedule: { ...r.schedule, hours: r.schedule.hours || 24 }, managed_by: r.managed_by };
}

/** The sentence that stops a save, or "". `offered`: the slugs of the chosen bot's skills (not checked when managed). */
export function formProblem(f: RoutineForm, offered: string[]): string {
  if (!f.name.trim()) return 'Give this routine a name.';
  if (!f.bot || !f.skill) return 'Choose a bot and a skill.';
  if (!f.managed_by && !offered.includes(f.skill)) return "Choose one of this bot's skills.";
  const s = f.schedule;
  if (s.kind === 'interval') {
    return Number.isInteger(s.hours) && s.hours >= MIN_HOURS && s.hours <= MAX_HOURS ? '' : `Choose ${MIN_HOURS} to ${MAX_HOURS} hours.`;
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) return 'Choose a time.';
  if (s.kind === 'weekly' && !s.days.length) return 'Choose at least one day.';
  return '';
}

/** The body of POST /routines and PUT /routines/{id}. */
export function formToBody(f: RoutineForm): RoutineForm {
  const s = f.schedule;
  return {
    name: f.name.trim(), bot: f.bot, skill: f.skill, enabled: f.enabled, managed_by: f.managed_by,
    schedule: { kind: s.kind, days: s.kind === 'weekly' ? [...new Set(s.days)].sort((a, b) => a - b) : [], time: s.time, hours: s.kind === 'interval' ? s.hours : s.hours || 24 },
  };
}

export const toggleDay = (days: number[], d: number): number[] =>
  (days.includes(d) ? days.filter(x => x !== d) : [...days, d].sort((a, b) => a - b));

export const stepHours = (h: number, by: number): number => Math.min(MAX_HOURS, Math.max(MIN_HOURS, (h || 0) + by));

/** Whether the form differs from what it started as (the editor asks before leaving). */
export const formChanged = (a: RoutineForm, b: RoutineForm): boolean => JSON.stringify(formToBody(a)) !== JSON.stringify(formToBody(b));
