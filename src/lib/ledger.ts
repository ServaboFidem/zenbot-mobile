// Settings › Ledger: the newest entries of the computer's ledger (GET /ledger?n=50[&kind=]), read only. An entry's
// data is whatever its writer put there (ids, counts, error kinds): shown as plain text, never acted on.

export interface LedgerEntry {
  id: string;
  ts: string;
  kind: string;
  bot_id: string;
  session_id: string;
  data: Record<string, unknown>;
}

export const LIMIT = 50;

/** The kinds offered as filters: the ones an owner most often looks for. "All" is the empty kind. */
export const KINDS: { kind: string; label: string }[] = [
  { kind: '', label: 'All' },
  { kind: 'session', label: 'Tasks' },
  { kind: 'approval_request', label: 'Approvals asked' },
  { kind: 'approval_decision', label: 'Approvals decided' },
  { kind: 'tool_call', label: 'Tools' },
  { kind: 'error', label: 'Errors' },
  { kind: 'routine', label: 'Routines' },
  { kind: 'memory', label: 'Memory' },
  { kind: 'dream', label: 'Dreaming' },
  { kind: 'settings', label: 'Settings' },
  { kind: 'calendar', label: 'Calendar' },
  { kind: 'mcp', label: 'MCP' },
  { kind: 'unifi', label: 'UniFi' },
  { kind: 'prompttuner', label: 'Prompt refinements' },
];

export const ledgerPath = (kind: string): string => `/ledger?n=${LIMIT}${kind ? `&kind=${encodeURIComponent(kind)}` : ''}`;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Newest first. */
export function readLedger(body: unknown): LedgerEntry[] {
  return (Array.isArray(body) ? body : [])
    .map(v => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null))
    .filter((e): e is Record<string, unknown> => !!e && !!str(e.id) && !!str(e.kind))
    .map(e => ({ id: str(e.id), ts: str(e.ts), kind: str(e.kind), bot_id: str(e.bot_id), session_id: str(e.session_id),
      data: e.data && typeof e.data === 'object' && !Array.isArray(e.data) ? (e.data as Record<string, unknown>) : {} }))
    .sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));
}

const MAX_VALUE = 80;
const MAX_LINE = 240;

function valueText(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  const s = typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
  const flat = s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
  return flat.length > MAX_VALUE ? `${flat.slice(0, MAX_VALUE - 1)}…` : flat;
}

/** "event: pass_end · facts: 2", the entry's data in one line, cut to a readable length. */
export function dataLine(data: Record<string, unknown>): string {
  const line = Object.entries(data).map(([k, v]) => [k, valueText(v)]).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' · ');
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line;
}

/** "3:12 AM" today, else "18 Nov, 3:12 AM", in the phone's clock. */
export function stampText(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? time : `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}, ${time}`;
}

export const kindLabel = (kind: string): string => KINDS.find(k => k.kind === kind)?.label ?? kind.replace(/_/g, ' ');

/** An entry's own title: its kind in words ("Tool call", "Approval request"). */
export const entryTitle = (kind: string): string => {
  const words = kind.replace(/_/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Entry';
};
