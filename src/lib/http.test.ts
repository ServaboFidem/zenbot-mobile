import { HttpError, SignedOut, Unreachable, isSignInRequired, makeClient } from './http';

const answer = (status: number, body: string) => Promise.resolve(new Response(body, { status }));

describe('isSignInRequired', () => {
  it('is only the exact body', () => {
    expect(isSignInRequired(401, { detail: 'Sign in required.' })).toBe(true);
    expect(isSignInRequired(401, { detail: 'Telnyx no longer accepts the saved key. Save a new one.' })).toBe(false);
    expect(isSignInRequired(401, { detail: 'Sign in required.', more: 1 })).toBe(false);
    expect(isSignInRequired(403, { detail: 'Sign in required.' })).toBe(false);
    expect(isSignInRequired(401, null)).toBe(false);
  });
});

describe('makeClient', () => {
  it('sends the credential and a JSON body on a POST', async () => {
    const f = jest.fn((url: string, init?: RequestInit) => answer(200, '{"ok":true}'));
    const c = makeClient({ host: 'a.b.ts.net', credential: 'ozp_x', fetch: f });
    await expect(c.request('POST', '/approvals/1/decide', { approved: true })).resolves.toEqual({ ok: true });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://a.b.ts.net/approvals/1/decide');
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer ozp_x');
    expect(init!.body).toBe('{"approved":true}');
  });
  it('sends {} when a POST needs nothing', async () => {
    const f = jest.fn((url: string, init?: RequestInit) => answer(200, '{}'));
    await makeClient({ host: 'a.b.ts.net', fetch: f }).request('POST', '/phones/revoke-all');
    expect(f.mock.calls[0][1]!.body).toBe('{}');
  });
  it('signs out on the exact 401 and calls back first', async () => {
    const onSignedOut = jest.fn();
    const c = makeClient({ host: 'a.b.ts.net', credential: 'x', fetch: () => answer(401, '{"detail":"Sign in required."}'), onSignedOut });
    await expect(c.request('GET', '/approvals')).rejects.toBeInstanceOf(SignedOut);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });
  it('treats another 401 as an ordinary error with its sentence', async () => {
    const onSignedOut = jest.fn();
    const c = makeClient({ host: 'a.b.ts.net', fetch: () => answer(401, '{"detail":"That pairing code is not valid. Make a new one in Settings."}'), onSignedOut });
    const err = (await c.request('POST', '/phones/pair', {}).catch(e => e)) as HttpError;
    expect(err).toBeInstanceOf(HttpError);
    expect(err.detail).toBe('That pairing code is not valid. Make a new one in Settings.');
    expect(onSignedOut).not.toHaveBeenCalled();
  });
  it('reads a network failure as unreachable', async () => {
    const c = makeClient({ host: 'a.b.ts.net', fetch: () => Promise.reject(new TypeError('Network request failed')) });
    await expect(c.request('GET', '/health')).rejects.toBeInstanceOf(Unreachable);
  });
  it("reads Tailscale's own 502 and the host check's 400 as unreachable", async () => {
    await expect(makeClient({ host: 'a.b.ts.net', fetch: () => answer(502, 'Bad Gateway') }).request('GET', '/health')).rejects.toBeInstanceOf(Unreachable);
    await expect(makeClient({ host: 'a.b.ts.net', fetch: () => answer(400, 'Invalid host header') }).request('GET', '/health')).rejects.toBeInstanceOf(Unreachable);
  });
  it("keeps the harness's own 502 as an error", async () => {
    const err = await makeClient({ host: 'a.b.ts.net', fetch: () => answer(502, '{"detail":"GitHub could not be reached."}') }).request('GET', '/x').catch(e => e);
    expect(err).toBeInstanceOf(HttpError);
  });
});
