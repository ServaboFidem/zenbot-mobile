// Reading a session's server-sent events with fetch, since EventSource cannot send the credential.
// The harness writes `data: <json>\n\n` and replays the session's events from the start on every connection,
// so a reconnect dedupes by event id. `token` events are never replayed, so a reconnect loses the step being
// written; a `reopen` event says so. A stream ends after the `end` event.

import { HttpError, SignedOut, Unreachable, failureOf, readJson, type Client } from './http';

export interface LedgerEvent {
  id?: string;
  ts?: string;
  kind: string;
  bot_id?: string;
  session_id?: string;
  data?: Record<string, unknown>;
  state?: string; // on `end`
  text?: string; // on `token`
}

/** Splits a text stream into events. Push decoded text as it arrives; get back the complete events. */
export class SseParser {
  private buf = '';

  push(text: string): LedgerEvent[] {
    this.buf += text.replace(/\r\n?/g, '\n');
    const out: LedgerEvent[] = [];
    let at: number;
    while ((at = this.buf.indexOf('\n\n')) >= 0) {
      const block = this.buf.slice(0, at);
      this.buf = this.buf.slice(at + 2);
      const data = block
        .split('\n')
        .filter(l => l.startsWith('data:'))
        .map(l => l.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data) continue;
      try {
        const e = JSON.parse(data);
        if (e && typeof e === 'object' && typeof e.kind === 'string') out.push(e);
      } catch {
        // a line we cannot read is skipped, never fatal
      }
    }
    return out;
  }
}

type StreamFetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } } | null;
}>;

export interface StreamOptions {
  fetch: StreamFetch;
  onEvent: (e: LedgerEvent) => void;
  onSignedOut?: () => void;
  retryMs?: number;
  maxRetries?: number;
}

/**
 * Follows a session until its `end` event. Returns a stop function. A dropped connection, a 5xx, or a 400 that is not
 * the harness's JSON (the host check, while the computer's Tailscale serve is off) is tried again after `retryMs` (the
 * harness replays, so events already seen are skipped); after `maxRetries` in a row it gives up and reports
 * `{kind: 'error'}` with `data.reason: 'unreachable'`. Any other 4xx ends it at once, with `data.reason` `signed_out` or
 * `refused`. Each time a connection after the first opens, it
 * reports `{kind: 'reopen'}` before that connection's events.
 */
export function followSession(client: Client, sessionId: string, opts: StreamOptions): () => void {
  const ctrl = new AbortController();
  const seen = new Set<string>();
  const { retryMs = 2000, maxRetries = 5 } = opts;
  let tries = 0;
  let opened = 0;

  const run = async () => {
    while (!ctrl.signal.aborted) {
      try {
        const res = await opts.fetch(client.url(`/sessions/${encodeURIComponent(sessionId)}/events`), {
          headers: { ...client.headers(), Accept: 'text/event-stream' },
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const failure = failureOf(res.status, await readJson(res));
          if (failure instanceof SignedOut) opts.onSignedOut?.();
          throw failure;
        }
        if (!res.body) throw new Unreachable();
        if (opened > 0) opts.onEvent({ kind: 'reopen' });
        opened++;
        const reader = res.body.getReader();
        const parser = new SseParser();
        const decoder = new TextDecoder();
        tries = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          for (const e of parser.push(decoder.decode(value, { stream: true }))) {
            if (e.id) {
              if (seen.has(e.id)) continue;
              seen.add(e.id);
            }
            opts.onEvent(e);
            if (e.kind === 'end') { ctrl.abort(); return; }
          }
        }
        // the body ended without `end`: the connection dropped; open it again
      } catch (err) {
        if (ctrl.signal.aborted) return;
        // a 5xx is the computer out of order for now, not a refusal
        if (err instanceof SignedOut || (err instanceof HttpError && err.status < 500)) {
          opts.onEvent({ kind: 'error', data: { reason: err instanceof SignedOut ? 'signed_out' : 'refused', message: err.message } });
          return;
        }
      }
      if (++tries > maxRetries) {
        opts.onEvent({ kind: 'error', data: { reason: 'unreachable' } });
        return;
      }
      await new Promise(r => setTimeout(r, retryMs));
    }
  };
  run();
  return () => ctrl.abort();
}
