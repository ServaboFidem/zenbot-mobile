// The thread: a conversation record from the harness (GET /conversations/{id}) plus, for the reply being made, the
// session's live events (GET /sessions/{id}/events). Pure, so it tests without a phone.

import type { LedgerEvent } from './sse';
import { NETWORK_ENGINEER_ID } from './unifi';

export interface Attachment {
  id: string;
  title?: string;
  name?: string;
  kind?: string;
  site?: boolean;
  design?: string;
  page?: string;
  version?: number;
}

export interface FileRef {
  id: string;
  name: string;
  kind: string;
}

export interface Exchange {
  user: string;
  session_id: string;
  reply: string;
  outcome: string; // pending|done|cut_short|failed|stopped|interrupted|routed|edit
  at: string;
  attachments?: Attachment[];
  files?: FileRef[];
  answers_to?: string;
  bot_name?: string;
  /** Why the task was stopped before it finished, on a cut_short exchange. */
  stop_note?: string;
  context_overrun?: boolean;
  set_aside?: boolean;
}

export interface Conversation {
  id: string;
  owner: string;
  title?: string;
  exchanges: Exchange[];
}

export interface Step {
  key: string;
  tool: string;
  detail: string;
  done: boolean;
  ok: boolean;
}

export interface Live {
  steps: Step[];
  /** The last whole step's model text of this session. */
  text: string;
  /** The step being written, token by token; empty once its turn arrives. */
  stream: string;
  /** Why the session is paused, while it is. `halted` is null until the list says. */
  paused: { reason: string; halted: boolean | null } | null;
  /** The approval this session waits on, while it waits. */
  approvalId: string | null;
  approvalTitle: string;
  /** Approvals this session asked for and the user decided: shown as muted lines. */
  decided: { id: string; title: string; state: string }[];
  error: string;
  ended: boolean;
  endState: string;
}

export const emptyLive = (): Live => ({
  steps: [], text: '', stream: '', paused: null, approvalId: null, approvalTitle: '', decided: [], error: '', ended: false, endState: '',
});

/** What the reply reads as now: the step being written, else the last whole one. */
export const shownText = (live: Live) => live.stream || live.text;

/** A bot the phone can chat with: not one that is asked directly by the harness, closed, or a design studio.
 *  NetworkEngineer is closed to other bots and rooms, but the owner talks to it, as on the desktop. */
export const chattable = (b: { id?: string; narrates?: boolean; tunes_skills?: boolean; tunes_prompts?: boolean; closed?: boolean; studio?: boolean }) =>
  !b.narrates && !b.tunes_skills && !b.tunes_prompts && (!b.closed || b.id === NETWORK_ENGINEER_ID) && !b.studio;

/** One line for a tool call's arguments: its first string argument, else its keys. Shown in full, wrapped. */
export function argLine(args: unknown): string {
  if (!args || typeof args !== 'object') return '';
  for (const v of Object.values(args as Record<string, unknown>)) if (typeof v === 'string' && v) return v.replace(/\s+/g, ' ');
  return Object.keys(args as object).join(', ');
}

/** Folds one event into the live state. Unknown kinds change nothing. */
export function fold(live: Live, e: LedgerEvent): Live {
  const d = (e.data ?? {}) as Record<string, any>;
  switch (e.kind) {
    case 'token':
      return typeof e.text === 'string' ? { ...live, stream: live.stream + e.text } : live;
    case 'turn': {
      if (d.role !== 'assistant') return live;
      const whole = typeof d.content === 'string' && d.content.trim() ? d.content : live.text;
      return { ...live, stream: '', text: whole };
    }
    case 'pause': {
      // the event does not say whether the supervisor halted it: keep what the list said of this same pause
      const reason = String(d.reason ?? '');
      return { ...live, stream: '', paused: { reason, halted: live.paused?.reason === reason ? live.paused.halted : null } };
    }
    case 'resume':
      return { ...live, paused: null };
    case 'reopen':
      return { ...live, stream: '' };
    case 'tool_start':
      return {
        ...live,
        steps: [...live.steps, { key: e.id ?? `${live.steps.length}`, tool: String(d.tool ?? ''), detail: argLine(d.arguments), done: false, ok: true }],
      };
    case 'tool_call': {
      const steps = [...live.steps];
      const detail = argLine(d.arguments);
      // steps of one tool can run side by side and finish out of order: match the argument first
      let at = steps.findIndex(s => !s.done && s.tool === d.tool && s.detail === detail);
      if (at < 0) at = steps.findIndex(s => !s.done && s.tool === d.tool);
      const done = { tool: String(d.tool ?? ''), detail, done: true, ok: d.ok !== false };
      if (at >= 0) steps[at] = { ...steps[at], ...done };
      else steps.push({ key: e.id ?? `${steps.length}`, ...done });
      return { ...live, steps };
    }
    case 'approval_request':
      return { ...live, approvalId: String(d.approval_id ?? ''), approvalTitle: String(d.title ?? '') };
    case 'approval_decision': {
      const id = String(d.approval_id ?? '');
      return {
        ...live,
        approvalId: live.approvalId === id ? null : live.approvalId,
        decided: [...live.decided, { id, title: live.approvalId === id ? live.approvalTitle : '', state: String(d.decision ?? '') }],
      };
    }
    case 'error':
      return { ...live, error: String(d.message ?? d.error ?? d.reason ?? 'error') };
    case 'end':
      return { ...live, ended: true, endState: String(e.state ?? '') };
    default:
      return live;
  }
}

const NAMES: Record<string, string> = {
  shell: 'ran a command',
  attach_file: 'attached a file',
  delegate: 'handed work to a coding agent',
  recall: 'searched memory',
  remember: 'saved to memory',
  memory_search: 'searched memory',
  calendar_list: 'listed your calendars',
  calendar_events: 'read your calendar',
  unifi_status: 'checked your network',
  unifi_cameras: 'listed your cameras',
  unifi_recent_events: 'read the UniFi alerts',
  unifi_doorbell_history: 'read the doorbell history',
};

/** "3 steps · ran a command, files.read_file, …" */
export function stepsSummary(steps: Step[]): string {
  if (!steps.length) return '';
  const running = steps.find(s => !s.done);
  if (running) return `${NAMES[running.tool] ?? running.tool}…`;
  const names = [...new Set(steps.map(s => NAMES[s.tool] ?? s.tool))];
  const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ', …' : '');
  return `${steps.length} ${steps.length === 1 ? 'step' : 'steps'} · ${shown}`;
}

/** The harness's note for a message ZenBot sent on: "(Sent to the room 'Holiday planning'.)" */
export function routedNote(reply: string): string {
  const m = /^\(Sent to (?:the room )?['"]?(.+?)['"]?\.\)$/.exec(reply.trim());
  return m ? `ZenBot handed this to ${m[1]}` : reply.replace(/^\(|\)$/g, '');
}

export type AttachmentShape = 'picture' | 'page' | 'design' | 'file';

const PAGE = /\.(html?|xhtml?|xht|shtml|xml|svgz?|mht|mhtml)$/i; // api.CLOSED_SUFFIXES: pages stay closed
const PICTURE = /\.(png|jpe?g|webp|gif)$/i;

export function attachmentShape(a: Attachment): AttachmentShape {
  if (a.site || a.design) return 'design';
  const name = a.name || a.title || '';
  if (PAGE.test(name)) return 'page';
  if (PICTURE.test(name) || a.kind === 'image') return 'picture';
  return 'file';
}

/** The user's message as it reads in the thread: a form's answers stay as sent. */
export const userText = (ex: Exchange) => ex.user;

/** Whether a finished exchange's question form is still live: only on the newest exchange, while nothing runs. */
export function formLive(exchanges: Exchange[], index: number, busy: boolean): boolean {
  return !busy && index === exchanges.length - 1 && exchanges[index].outcome === 'done';
}

export const STOP_NOTE_HEADING = 'Why this stopped';
export const OVERRUN_NOTICE =
  "Earlier turns could not be summarised: the summary model's context is too small. Change the summary model on your computer.";

/** Why a task stopped with its best answer as the reply; shown under it. */
export const stopNote = (x: Exchange) => (x.outcome === 'cut_short' ? x.stop_note || '' : '');

/** Why there is no reply. A port of emptyReplyNote in src/gui/actions.js in open-zenbot. */
export function emptyReplyNote(x: Exchange): string {
  if (x.reply) return '';
  if (x.outcome === 'stopped') return 'Stopped before finishing.';
  if (x.outcome === 'interrupted') return 'Interrupted: the app closed before this finished.';
  return '';
}

const LABELS: Record<string, string> = {
  cut_short: 'Cut short',
  stopped: 'Stopped.',
  interrupted: 'Interrupted.',
  failed: 'This task failed.',
};

/** An exchange's badge in words; empty for one that finished. After outcomeLabel in src/gui/actions.js in open-zenbot,
 *  in the phone's words. */
export const outcomeLabel = (x: Exchange) => LABELS[x.outcome] ?? '';

/** Retry sends the user's message again, when the task did not finish. A message may be files with no words. */
export const canRetry = (x: Exchange) => ['stopped', 'interrupted', 'failed'].includes(x.outcome) && (!!x.user || !!x.files?.length);

const NEAR_END = 80;

/** Whether the thread keeps to its end as text arrives, after a scroll from `lastY`. Only moving up, away from the end,
 *  stops it: the thread's own scroll passes places far from the end too, but always on the way down. */
export function followsEnd(was: boolean, lastY: number, at: { y: number; height: number; content: number }): boolean {
  if (at.y + at.height >= at.content - NEAR_END) return true;
  return was && at.y >= lastY;
}
