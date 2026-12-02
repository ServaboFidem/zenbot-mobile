import { DownloadFailed, HttpError, SignedOut, Unreachable, downloadStatus, isSignInRequired, makeClient } from './http';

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

describe('download', () => {
  type Opts = { headers: Record<string, string>; onProgress: (bytes: number) => void; signal: AbortSignal };
  const removed: string[] = [];
  const remove = async (uri: string) => { removed.push(uri); };
  beforeEach(() => { removed.length = 0; });

  it('writes the body and reports progress', async () => {
    const seen: number[] = [];
    const downloader = jest.fn(async (url: string, dest: string, o: Opts) => { o.onProgress(10); o.onProgress(20); });
    const c = makeClient({ host: 'a.b.ts.net', credential: 'ozp_x', downloader, remove });
    await c.download('/speech/phone/files/config.json', 'file:///d/config.json.part', b => seen.push(b));
    expect(downloader.mock.calls[0][0]).toBe('https://a.b.ts.net/speech/phone/files/config.json');
    expect(downloader.mock.calls[0][1]).toBe('file:///d/config.json.part');
    expect(seen).toEqual([10, 20]);
    expect(removed).toEqual([]);
  });

  it('sends the bearer', async () => {
    const downloader = jest.fn(async (url: string, dest: string, o: Opts) => {});
    await makeClient({ host: 'a.b.ts.net', credential: 'ozp_x', downloader, remove }).download('/x', 'file:///d/x');
    expect(downloader.mock.calls[0][2].headers.Authorization).toBe('Bearer ozp_x');
  });

  it('a 401 Sign in required signs out and deletes dest', async () => {
    const onSignedOut = jest.fn();
    const downloader = async () => { throw new DownloadFailed(401); };
    const f = () => answer(401, '{"detail":"Sign in required."}');
    const c = makeClient({ host: 'a.b.ts.net', credential: 'x', fetch: f, downloader, remove, onSignedOut });
    await expect(c.download('/x', 'file:///d/x.part')).rejects.toBeInstanceOf(SignedOut);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
    expect(removed).toEqual(['file:///d/x.part']);
  });

  it("a 409 is the harness's refusal and deletes dest", async () => {
    const downloader = async () => { throw new DownloadFailed(409); };
    const c = makeClient({ host: 'a.b.ts.net', downloader, remove, fetch: () => answer(200, '{}') });
    const err = await c.download('/x', 'file:///d/x.part').catch(e => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(409);
    expect(removed).toEqual(['file:///d/x.part']);
  });

  it('a body that drops is Unreachable and deletes dest', async () => {
    const downloader = async () => { throw new DownloadFailed(); };
    const c = makeClient({ host: 'a.b.ts.net', downloader, remove });
    await expect(c.download('/x', 'file:///d/x.part')).rejects.toBeInstanceOf(Unreachable);
    expect(removed).toEqual(['file:///d/x.part']);
  });

  it('gives up after 15 s with no bytes, not on a long download that keeps moving', async () => {
    jest.useFakeTimers();
    try {
      let progress: ((b: number) => void) | undefined;
      const downloader = (url: string, dest: string, o: Opts) => new Promise<void>((resolve, reject) => {
        progress = o.onProgress;
        o.signal.addEventListener('abort', () => reject(new DownloadFailed()));
      });
      const c = makeClient({ host: 'a.b.ts.net', downloader, remove });
      const p = c.download('/x', 'file:///d/x.part').catch(e => e);
      for (let i = 0; i < 4; i++) {
        jest.advanceTimersByTime(10_000);
        progress!(i + 1);
      }
      jest.advanceTimersByTime(15_001);
      expect(await p).toBeInstanceOf(Unreachable);
    } finally {
      jest.useRealTimers();
    }
  });

  it('stops when its signal is aborted', async () => {
    const ctrl = new AbortController();
    const downloader = (url: string, dest: string, o: Opts) => new Promise<void>((_, reject) => {
      o.signal.addEventListener('abort', () => reject(new DownloadFailed()));
    });
    const c = makeClient({ host: 'a.b.ts.net', downloader, remove });
    const p = c.download('/x', 'file:///d/x.part', undefined, ctrl.signal).catch(e => e);
    ctrl.abort();
    expect(await p).toBeInstanceOf(Unreachable);
    expect(removed).toEqual(['file:///d/x.part']);
  });
});

describe('downloadStatus', () => {
  it("reads the status only from expo-file-system's own words", () => {
    expect(downloadStatus('Unable to download a file: response has status: 409')).toBe(409);
    expect(downloadStatus('response has status: 401')).toBe(401);
  });
  it('is no status for a failed connection, even one naming a tailnet address', () => {
    expect(downloadStatus('Failed to connect to zen.tail1234.ts.net/100.99.159.80:8443')).toBeUndefined();
    expect(downloadStatus('timeout after 200 ms')).toBeUndefined();
    expect(downloadStatus('')).toBeUndefined();
  });
});
