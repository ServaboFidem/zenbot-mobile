import { makeClient } from './http';
import { SseParser, followSession, type LedgerEvent } from './sse';

describe('SseParser', () => {
  it('joins events split across chunks', () => {
    const p = new SseParser();
    expect(p.push('data: {"kind":"turn","id":"1"')).toEqual([]);
    expect(p.push('}\n\ndata: {"kind":"end","state":"done"}\n\n')).toEqual([{ kind: 'turn', id: '1' }, { kind: 'end', state: 'done' }]);
  });
  it('skips what it cannot read', () => {
    expect(new SseParser().push('data: nope\n\n: comment\n\ndata: {"no":"kind"}\n\n')).toEqual([]);
  });
  it('takes CRLF', () => {
    expect(new SseParser().push('data: {"kind":"x"}\r\n\r\n')).toEqual([{ kind: 'x' }]);
  });
});

function streamOf(chunks: string[]) {
  const enc = new TextEncoder();
  let i = 0;
  return { getReader: () => ({ read: async () => (i < chunks.length ? { done: false, value: enc.encode(chunks[i++]) } : { done: true }) }) };
}

describe('followSession', () => {
  const client = makeClient({ host: 'a.b.ts.net', credential: 'ozp_x' });
  it('reports each event once across a reconnect and stops at end', async () => {
    const bodies = [
      ['data: {"id":"1","kind":"turn"}\n\n'],
      ['data: {"id":"1","kind":"turn"}\n\ndata: {"id":"2","kind":"tool_start"}\n\n', 'data: {"kind":"end","state":"done"}\n\n'],
    ];
    let n = 0;
    const fetch = jest.fn(async () => ({ ok: true, status: 200, text: async () => '', body: streamOf(bodies[n++]) }));
    const seen: LedgerEvent[] = [];
    await new Promise<void>(resolve => followSession(client, 's1', { fetch, retryMs: 1, onEvent: e => { seen.push(e); if (e.kind === 'end') resolve(); } }));
    expect(seen.map(e => e.kind)).toEqual(['turn', 'reopen', 'tool_start', 'end']);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect((fetch.mock.calls[0] as any)[1].headers.Authorization).toBe('Bearer ozp_x');
  });
  it('passes every token on and does not report reopen for the first connection', async () => {
    const body = ['data: {"kind":"token","text":"a"}\n\ndata: {"kind":"token","text":"a"}\n\ndata: {"kind":"end","state":"done"}\n\n'];
    const fetch = jest.fn(async () => ({ ok: true, status: 200, text: async () => '', body: streamOf(body) }));
    const seen: LedgerEvent[] = [];
    await new Promise<void>(resolve => followSession(client, 's1', { fetch, retryMs: 1, onEvent: e => { seen.push(e); if (e.kind === 'end') resolve(); } }));
    expect(seen.map(e => e.kind)).toEqual(['token', 'token', 'end']);
  });
  it('reports signed out and does not retry', async () => {
    const onSignedOut = jest.fn();
    const fetch = jest.fn(async () => ({ ok: false, status: 401, text: async () => '{"detail":"Sign in required."}', body: null }));
    const e = await new Promise<LedgerEvent>(resolve => followSession(client, 's1', { fetch, retryMs: 1, onEvent: resolve, onSignedOut }));
    expect(e).toEqual({ kind: 'error', data: { reason: 'signed_out', message: 'Sign in required.' } });
    expect(onSignedOut).toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  const good = () => ({ ok: true, status: 200, text: async () => '', body: streamOf(['data: {"kind":"end","state":"done"}\n\n']) });
  const refusing = (status: number) => ({ ok: false, status, text: async () => '{"detail":"No."}', body: null });
  it('retries a 5xx like a dropped connection', async () => {
    const fetch = jest.fn<Promise<any>, any[]>(async () => good()).mockResolvedValueOnce(refusing(503));
    const seen: LedgerEvent[] = [];
    await new Promise<void>(resolve => followSession(client, 's1', { fetch, retryMs: 1, onEvent: e => { seen.push(e); if (e.kind === 'end' || e.kind === 'error') resolve(); } }));
    expect(seen).toEqual([{ kind: 'end', state: 'done' }]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("retries the host check's plain-text 400, and takes the harness's own 400 as a refusal", async () => {
    const plain = { ok: false, status: 400, text: async () => 'Invalid host header', body: null };
    const fetch = jest.fn<Promise<any>, any[]>(async () => good()).mockResolvedValueOnce(plain);
    const first = await new Promise<LedgerEvent>(resolve => followSession(client, 's1', { fetch, retryMs: 1, onEvent: resolve }));
    expect(first).toEqual({ kind: 'end', state: 'done' });
    expect(fetch).toHaveBeenCalledTimes(2);
    const own = await new Promise<LedgerEvent>(resolve => followSession(client, 's1', { fetch: async () => refusing(400), retryMs: 1, onEvent: resolve }));
    expect(own.data).toEqual({ reason: 'refused', message: 'No.' });
  });
  it('gives up as unreachable when the 5xx goes on', async () => {
    const fetch = jest.fn(async () => refusing(500));
    const e = await new Promise<LedgerEvent>(resolve => followSession(client, 's1', { fetch, retryMs: 1, maxRetries: 2, onEvent: resolve }));
    expect(e.data).toEqual({ reason: 'unreachable' });
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it('reports a 404 as refused, once, and does not retry', async () => {
    const fetch = jest.fn(async () => refusing(404));
    const seen: LedgerEvent[] = [];
    followSession(client, 's1', { fetch, retryMs: 1, onEvent: e => { seen.push(e); } });
    await new Promise(r => setTimeout(r, 30));
    expect(seen).toEqual([{ kind: 'error', data: { reason: 'refused', message: 'No.' } }]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('does not report reopen when the first connection to open follows a failed one', async () => {
    const fetch = jest.fn<Promise<any>, any[]>(async () => good()).mockRejectedValueOnce(new TypeError('down'));
    const seen: LedgerEvent[] = [];
    await new Promise<void>(resolve => followSession(client, 's1', { fetch, retryMs: 1, onEvent: e => { seen.push(e); if (e.kind === 'end') resolve(); } }));
    expect(seen.map(e => e.kind)).toEqual(['end']);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('gives up after repeated failures', async () => {
    const fetch = jest.fn(async () => { throw new TypeError('down'); });
    const e = await new Promise<LedgerEvent>(resolve => followSession(client, 's1', { fetch, retryMs: 1, maxRetries: 2, onEvent: resolve }));
    expect(e.data).toEqual({ reason: 'unreachable' });
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
