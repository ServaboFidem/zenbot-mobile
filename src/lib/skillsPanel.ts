// Settings › Skills: the catalog (GET /skills, read only), SkillTuner's switch (GET /skilltuner/status,
// PUT /skilltuner/settings) and its suggestions (GET /skilltuner/suggestions, POST .../approve and .../reject), with
// "Which bots?" after an Approve (POST /fits/{id}/confirm, PATCH /bots/{id}). A port in part of the desktop's
// `src/gui/skilltuner.js`: keep the sentences and the attach rules equal. A suggestion's text is untrusted: plain text.

export interface CatalogSkill { ref: string; name: string; use: string }

export interface TunerStatus {
  enabled: boolean;
  ready: boolean;
  why_not: string;
  last_pass_at: string;
  error: string;
  error_source: string;
  pending: number;
  spent_today: number;
  budget: number;
}

export interface Suggestion {
  id: string;
  slug: string;
  name: string;
  use: string;
  topic: string;
  license: string;
  source: string;
  left_out: boolean;
}

export interface Fit { id: string; skill: string; bot_ids: string[] }

export interface BotLite {
  id: string;
  name: string;
  skills: string[];
  narrates: boolean;
  tunes_skills: boolean;
  tunes_prompts: boolean;
  closed: boolean;
  studio: boolean;
}

/** What Done has already done, so a retry skips it. */
export interface Progress { confirmed: string[]; updated: string[] }

export const BUDGET = 40;
export const SEARCH_PRIVACY = 'Repositories are searched on your computer: only agentskills.finance and the decision model you chose receive the words of a need.';
export const PRIVACY = `SkillTuner reads what you asked for while the computer dreams, and looks for a skill that fits in agentskills.finance and in the GitHub repositories you add. ${SEARCH_PRIVACY} Nothing is installed until you approve it.`;
export const LEFT_OUT = 'This skill came with scripts or other files that were not brought over.';
export const NEED_DREAMING = 'Dreaming is off. SkillTuner runs only while ZenBot dreams. Turn it on in Settings › Memory.';
export const REPOS_NOTE = 'GitHub repositories to search are added on your computer.';

const NET = new Set(['network', 'refused', 'provider', 'source_changed']);
const MODEL = new Set(['unreachable', 'model', 'model_provider']);

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The catalog's skills, by name; MCP tools are left out (they are listed on the computer). */
export function readCatalog(body: unknown): CatalogSkill[] {
  return (Array.isArray(body) ? body : []).map(obj)
    .filter(e => e.kind === 'skill' && str(e.ref))
    .map(e => ({ ref: str(e.ref), name: str(e.name) || str(e.ref), use: str(e.use) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function readTunerStatus(body: unknown): TunerStatus {
  const b = obj(body);
  return {
    enabled: b.enabled === true, ready: b.ready === true, why_not: str(b.why_not), last_pass_at: str(b.last_pass_at),
    error: str(b.error), error_source: str(b.error_source), pending: Number.isInteger(b.pending) ? (b.pending as number) : 0,
    spent_today: num(b.spent_today), budget: num(b.budget) || BUDGET,
  };
}

export function readSuggestions(body: unknown): Suggestion[] {
  return (Array.isArray(body) ? body : []).map(obj).filter(s => str(s.id) && str(s.slug)).map(s => ({
    id: str(s.id), slug: str(s.slug), name: str(s.name) || str(s.slug), use: str(s.use), topic: str(s.topic),
    license: str(s.license), source: str(s.source), left_out: s.left_out === true,
  }));
}

export function readFit(v: unknown): Fit | null {
  const f = obj(v);
  return str(f.id) ? { id: str(f.id), skill: str(f.skill), bot_ids: strs(f.bot_ids) } : null;
}

export function readBots(body: unknown): BotLite[] {
  return (Array.isArray(body) ? body : []).map(obj).filter(b => str(b.id)).map(b => ({
    id: str(b.id), name: str(b.name) || str(b.id), skills: strs(b.skills), narrates: b.narrates === true,
    tunes_skills: b.tunes_skills === true, tunes_prompts: b.tunes_prompts === true, closed: b.closed === true, studio: b.studio === true,
  }));
}

/** The line under SkillTuner's switch. */
export function statusLine(s: TunerStatus | null): string {
  if (!s) return '';
  if (!s.enabled) return 'SkillTuner is off.';
  if (!s.ready) return s.why_not || 'SkillTuner is not ready.';
  if (s.error_source === 'github' && (s.error === 'budget' || NET.has(s.error))) {
    return `${s.error === 'budget' ? "Today's GitHub reads are used up." : 'GitHub could not be reached.'} Trying again tomorrow.`;
  }
  if (NET.has(s.error)) return 'agentskills.finance could not be reached. Trying again tomorrow.';
  if (MODEL.has(s.error)) return "SkillTuner's model could not be reached. Trying again tomorrow.";
  if (s.error === 'decider') return 'The decision model could not be reached. Trying again tomorrow.';
  if (s.error === 'store') return 'A suggestion could not be saved. Trying again tomorrow.';
  const d = s.last_pass_at ? new Date(s.last_pass_at) : null;
  const when = d && !Number.isNaN(d.getTime()) ? `Last looked ${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}.` : 'Has not looked yet.';
  const n = s.pending;
  return `${when} ${n} ${n === 1 ? 'suggestion' : 'suggestions'} waiting. ${s.spent_today} of ${s.budget} requests used today.`;
}

/** "From github.com/o/r · MIT", agentskills.finance when the suggestion names no source. */
export const cardSource = (s: Suggestion): string => [`From ${s.source || 'agentskills.finance'}`, s.license].filter(Boolean).join(' · ');

/** The bots a skill may be given to: not the Narrator, SkillTuner, PromptTuner, a closed bot or a studio bot. */
export const offeredBots = (bots: BotLite[]): BotLite[] => bots.filter(b => !b.narrates && !b.tunes_skills && !b.tunes_prompts && !b.closed && !b.studio);

/** The bots ticked at first: those the fit proposed, among the offered ones. */
export function initialPicks(bots: BotLite[], fit: Fit | null): string[] {
  const offered = new Set(offeredBots(bots).map(b => b.id));
  return (fit?.bot_ids ?? []).filter(id => offered.has(id));
}

/**
 * What Done still has to do. A fit can be confirmed once, for one bot: the first ticked bot it proposed. Every other
 * ticked bot gets the skill through a bot update carrying its whole skills list, read fresh. Steps already done are
 * skipped, and once the fit was confirmed nothing is confirmed again.
 */
export function nextSteps(fit: Fit | null, picks: string[], bots: BotLite[], slug: string, done: Progress) {
  const skill = fit?.skill || slug;
  const proposed = new Set(done.confirmed.length ? [] : fit?.bot_ids ?? []);
  const ticked = bots.filter(b => picks.includes(b.id));
  const first = fit ? ticked.find(b => proposed.has(b.id)) : undefined;
  const update = ticked.filter(b => b !== first && !b.skills.includes(skill) && !done.updated.includes(b.id) && !done.confirmed.includes(b.id))
    .map(b => ({ id: b.id, skills: [...b.skills, skill] }));
  return { confirm: first && !done.confirmed.includes(first.id) ? [first.id] : [], update };
}

export function doneLine(names: string[]): string {
  if (!names.length) return 'Not added to any bot yet.';
  if (names.length === 1) return `Added to ${names[0]}.`;
  return `Added to ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}.`;
}
