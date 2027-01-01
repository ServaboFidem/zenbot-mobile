// Settings › Prompt refinements: PromptTuner's switch (GET /prompttuner/status, PUT /prompttuner/settings), Check now
// (POST /prompttuner/run) and its suggestions (GET /prompttuner/suggestions, POST .../approve and .../reject). A port of
// the desktop's `src/gui/prompttuner.js`: keep the sentences equal (its cards are below the privacy line, the phone's above it). A suggestion's words come from a model that read
// the owner's chats: plain text, and nothing of them is applied until it is approved.
import { stampText } from './ledger';

export interface PromptTunerStatus {
  enabled: boolean; ready: boolean; why_not: string; last_pass_at: string; error: string; pending: number; waiting: number; waiting_servers: number;
}
export interface Refinement {
  id: string; bot_name: string; bot_exists: boolean;
  /** The server it would add to the bot, '' for words alone. */
  mcp: string;
  source: string; title: string; reason: string; addition: string; current_instructions: string;
}

/** The longest addition the computer takes. */
export const ADDITION_MAX = 1000;
export const PRIVACY =
  'Reads the messages you typed in quiet one-to-one bot conversations along with that bot’s current instructions (filtered for secrets), and counts from the activity log which servers each bot used, using PromptTuner’s model or your dreaming model. No bot prompt or server list is ever changed until you review and approve a suggestion.';
export const NEED_DREAMING = 'Dreaming is off. PromptTuner runs only while ZenBot dreams. Turn it on in Settings › Memory.';
export const TOO_OLD = 'Prompt refinements need a newer ZenBot on your computer.';
export const NO_BOT = 'This bot is no longer on your computer, so this can only be rejected.';
export const NO_CHANGE = 'No change to the prompt';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const count = (v: unknown): number => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function readPromptTuner(body: unknown): PromptTunerStatus {
  const b = obj(body);
  return {
    enabled: b.enabled === true, ready: b.ready === true, why_not: str(b.why_not), last_pass_at: str(b.last_pass_at), error: str(b.error),
    pending: count(b.pending), waiting: count(b.waiting), waiting_servers: count(b.waiting_servers),
  };
}

export const readRefinements = (body: unknown): Refinement[] =>
  (Array.isArray(body) ? body : []).map(obj).filter(s => str(s.id)).map(s => ({
    id: str(s.id), bot_name: str(s.bot_name) || str(s.bot_id) || 'this bot', bot_exists: s.bot_exists !== false, mcp: str(s.mcp), source: str(s.source),
    title: str(s.title), reason: str(s.reason), addition: str(s.addition), current_instructions: str(s.current_instructions),
  }));

/** Why it cannot be switched on: it runs inside dreaming. */
export const needsDreaming = (s: PromptTunerStatus): boolean => !s.enabled && s.why_not === 'Switch on dreaming first.';

const many = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;

/** The line under the switch. The time is the phone's own. */
export function statusLine(s: PromptTunerStatus, now = new Date()): string {
  if (!s.enabled) return 'Off.';
  if (s.why_not) return s.why_not;
  const quiet = s.waiting - s.waiting_servers;
  const checked = stampText(s.last_pass_at, now);
  return [
    s.pending ? `${many(s.pending, 'suggestion')} waiting for your approval` : 'No pending suggestions',
    quiet > 0 ? `${many(quiet, 'quiet conversation')} waiting` : '',
    s.waiting_servers ? `${many(s.waiting_servers, 'server suggestion')} ready` : '',
    checked ? `last checked ${checked}` : '',
  ].filter(Boolean).join(' · ');
}

export function errorLine(s: PromptTunerStatus): string {
  switch (s.error) {
    case '': return '';
    case 'unreachable': return 'PromptTuner’s model could not be reached. Trying again tomorrow.';
    case 'model_provider': return 'PromptTuner’s model provider refused the request. Check its key and limits. Trying again tomorrow.';
    case 'store': return 'A prompt suggestion could not be saved. Trying again tomorrow.';
    default: return `PromptTuner error: ${s.error}.`;
  }
}

/** "Adds server: github · From your usage", '' for a suggestion of words alone. */
export function serverLine(r: Refinement): string {
  if (!r.mcp) return '';
  const from = r.source === 'evidence' ? 'From your usage' : r.source === 'judgement' ? 'From your conversations' : '';
  return [`Adds server: ${r.mcp}`, from].filter(Boolean).join(' · ');
}

/** The bot's instructions as they would be with `addition`, added as the computer adds it. */
export function afterApproval(r: Refinement, addition: string): string {
  const more = addition.trim();
  if (!more) return NO_CHANGE;
  return r.current_instructions ? `${r.current_instructions.trimEnd()}\n\n${more}` : more;
}

/** Whether Approve has something to do: words, or a server to add without any. */
export const canApprove = (r: Refinement, addition: string): boolean => r.bot_exists && (!!addition.trim() || !!r.mcp);

export const doneText = (r: Refinement): string => (r.mcp ? `Updated ${r.bot_name}` : `Updated ${r.bot_name}'s prompt`);
