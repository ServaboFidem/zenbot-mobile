// Settings › About: what GET /health says, with the phone's credential, about the computer: whether it is ready and
// what it runs. Only the fields named here are read.

export interface Health {
  warmup: string;
  provider: string;
  scorer: string;
  memory: string;
  bots: number;
  mcps: number;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function readHealth(body: unknown): Health {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return { warmup: str(b.warmup), provider: str(b.provider), scorer: str(b.scorer), memory: str(b.memory), bots: num(b.bots), mcps: num(b.mcps) };
}

const READY: Record<string, string> = {
  ready: 'Ready.',
  skipped: 'Ready.',
  pending: 'Getting ready…',
  warming: 'Getting ready…',
  failed: 'Running, but its memory did not start. See the computer.',
};

/** The lines under the computer: ready or not, then what it runs. */
export function healthLines(h: Health): string[] {
  const ready = READY[h.warmup] ?? '';
  const runs = [
    h.provider && `models through ${h.provider}`,
    `decisions ${h.scorer ? `by ${h.scorer}` : 'off'}`,
    h.memory && `memory in ${h.memory}`,
  ].filter(Boolean).join(', ');
  const counts = `${h.bots} ${h.bots === 1 ? 'bot' : 'bots'}, ${h.mcps} MCP ${h.mcps === 1 ? 'server' : 'servers'} connected`;
  return [ready, `Runs ${runs}.`, `${counts}.`].filter(Boolean);
}
