// What an approval request says, in the phone's words. The harness sends {id, bot_id, session_id, title, detail,
// rule, tool, state, created_at, decided_at} (src/harness/approvals.py). The title is `<tool>: <first argument>`,
// cut at 120 characters by the harness (loop.py `_summary`); `arguments`, when a later harness sends it, is the whole
// call and is shown instead, in full.

export interface Approval {
  id: string;
  bot_id: string;
  session_id: string;
  title: string;
  detail: string;
  rule: string;
  tool: string;
  state: 'pending' | 'approved' | 'rejected' | string;
  created_at: string;
  decided_at: string | null;
  arguments?: Record<string, unknown>;
}

export const SUMMARY_CUT = 120; // loop.py `_summary`

export interface Described {
  /** One line for lists: "Run a command". */
  kind: string;
  /** After the bot's name: "wants to run a command that writes outside its folders." */
  what: string;
  /** The block's label: "Command", "Instructions for Claude Code", "Request". */
  label: string;
  /** What will run, exactly as the harness sent it. Never shortened by the phone. */
  body: string;
  /** The harness cut the body before it reached the phone. */
  cut: boolean;
  /** The harness's reason, shown as plain text; empty when the body already holds it. */
  why: string;
}

function afterTool(title: string, tool: string): string {
  const prefix = `${tool}: `;
  return title.startsWith(prefix) ? title.slice(prefix.length) : title;
}

function fromArguments(args: Record<string, unknown>, key: string): string | null {
  const v = args[key];
  return typeof v === 'string' ? v : null;
}

export function describe(a: Approval): Described {
  const args = a.arguments && typeof a.arguments === 'object' ? a.arguments : undefined;
  if (a.tool === 'shell') {
    const full = args ? fromArguments(args, 'command') : null;
    const body = full ?? afterTool(a.title, a.tool);
    const what =
      a.rule === 'shell:writes-outside-allowed-folders' ? 'wants to run a command that may write outside its folders.'
      : a.rule === 'shell:reaches-protected-folders' ? "wants to run a command that reaches ZenBot's private folders."
      : 'wants to run a command.';
    return { kind: 'Run a command', what, label: 'Command', body, cut: full === null && body.length >= SUMMARY_CUT, why: a.detail };
  }
  if (a.tool === 'delegate') {
    // the detail is the whole hand-off: the agent, the folder, the model and the task, uncut
    const agent = a.rule === 'delegate:codex' ? 'Codex' : 'Claude Code';
    return {
      kind: `Hand work to ${agent}`,
      what: `wants to hand work to ${agent} on your computer.`,
      label: `Instructions for ${agent}`,
      body: a.detail || afterTool(a.title, a.tool),
      cut: !a.detail,
      why: '',
    };
  }
  if (a.tool === 'learn_page') {
    return { kind: 'Remember something', what: 'wants to remember something it found.', label: 'Request', body: a.title, cut: false, why: a.detail };
  }
  const body = args ? JSON.stringify(args, null, 2) : afterTool(a.title, a.tool);
  return {
    kind: `Use ${a.tool}`,
    what: `wants to use ${a.tool}.`,
    label: 'Request',
    body,
    cut: !args && body.length >= SUMMARY_CUT,
    why: a.detail,
  };
}

/** Pending first in the order they arrived, as the harness lists them. */
export const pendingOf = (all: Approval[]) => all.filter(a => a.state === 'pending');

/** Decided today (local day), newest first. */
export function decidedToday(all: Approval[], now = new Date()): Approval[] {
  const day = now.toDateString();
  return all
    .filter(a => a.state !== 'pending' && a.decided_at && new Date(a.decided_at).toDateString() === day)
    .sort((x, y) => (y.decided_at ?? '').localeCompare(x.decided_at ?? ''));
}

/** Ids in `next` that were not pending in `before`: the ones a banner announces. */
export function newlyPending(before: Approval[] | null, next: Approval[]): Approval[] {
  if (before === null) return []; // the first read announces nothing: those were already waiting
  const known = new Set(before.map(a => a.id));
  return pendingOf(next).filter(a => !known.has(a.id));
}

/** A bot's initial for its tile. */
export const initialOf = (name: string) => (name.trim()[0] ?? '?').toUpperCase();
