// Remember this: a finished reply stored as a fact in the computer's shared memory (`POST /memory`), with the desktop's
// rule and body. The lines say what became of it, so the owner is never unsure whether something was stored.
import type { Exchange } from './chat';
import { HttpError, SignedOut, Unreachable } from './http';

/** Where one reply's Remember this stands; a session with no entry has not been pressed. */
export type Remembering = 'busy' | 'done' | { line: string };

/** Longer than the client's default: the computer checks and stores the fact before it answers. */
export const REMEMBER_TIMEOUT_MS = 60_000;
export const REMEMBERED_TOAST = 'Remembered. It shows in Knowledge.';

export function canRemember(x: Pick<Exchange, 'outcome' | 'reply' | 'session_id'>, live: boolean): boolean {
  return !live && x.outcome === 'done' && !!x.reply && !!x.session_id;
}

export function rememberBody(x: Pick<Exchange, 'reply' | 'session_id'>) {
  return {
    text: x.reply, namespace: 'shared' as const, tier: 'project' as const,
    source: `session:${x.session_id}`, entities: [] as string[],
  };
}

/** The line to show under the reply, or '' when the app's own screen says it (signed out). A computer error (5xx)
 *  may have come after the write, so its sentence gives way to the warning. */
export function rememberFailure(e: unknown): string {
  if (e instanceof SignedOut) return '';
  if (e instanceof Unreachable) return 'Your computer did not answer. Check Knowledge before trying again.';
  if (e instanceof HttpError && e.status < 500 && e.detail) {
    return e.status === 422 && e.detail.startsWith('blocked at ingest')
      ? 'Not remembered: it looks like it holds a secret.'
      : e.detail;
  }
  return 'That did not work. Check Knowledge before trying again.';
}

export function rememberLabel(state: Remembering | undefined): string {
  if (state === 'busy') return 'Remembering…';
  return state === 'done' ? 'Remembered' : 'Remember this';
}

/** One press at a time, and none once remembered. A refused or lost one can be pressed again. */
export function mayPress(state: Remembering | undefined): boolean {
  return state !== 'busy' && state !== 'done';
}
