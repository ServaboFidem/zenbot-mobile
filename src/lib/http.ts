// The one HTTP client. Every request to the harness goes through `request`, which adds the phone's credential and
// sorts every failure into one of three kinds: the harness could not be reached, this phone is signed out, or the
// harness refused with a sentence. Signed out is decided here and nowhere else.

export const SIGN_IN_REQUIRED = 'Sign in required.';
export const TIMEOUT_MS = 15_000;

/** The phone could not get to the harness: the computer is off, ZenBot is not running, or Tailscale is off. */
export class Unreachable extends Error {
  constructor(message = 'unreachable') {
    super(message);
    this.name = 'Unreachable';
  }
}

/** The harness answered 401 with exactly `{"detail": "Sign in required."}`: this phone's credential no longer works. */
export class SignedOut extends Error {
  constructor() {
    super(SIGN_IN_REQUIRED);
    this.name = 'SignedOut';
  }
}

/** Any other refusal. `detail` is the harness's own sentence when it sent one; show it as given. */
export class HttpError extends Error {
  constructor(readonly status: number, readonly detail: string) {
    super(detail || `HTTP ${status}`);
    this.name = 'HttpError';
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** True only for the middleware's own answer: a body of one key, `detail`, with exactly that sentence. */
export function isSignInRequired(status: number, body: unknown): boolean {
  if (status !== 401 || !body || typeof body !== 'object' || Array.isArray(body)) return false;
  const keys = Object.keys(body);
  return keys.length === 1 && keys[0] === 'detail' && (body as { detail: unknown }).detail === SIGN_IN_REQUIRED;
}

/** The sentence from a FastAPI error body (`detail` a string), or ''. A validation list is not a sentence. */
export function detailOf(body: unknown): string {
  if (body && typeof body === 'object' && 'detail' in body) {
    const d = (body as { detail: unknown }).detail;
    if (typeof d === 'string') return d;
  }
  return '';
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // not JSON: Tailscale's own error page, or the host check's plain text
  }
}

export interface Client {
  readonly host: string;
  request<T>(method: string, path: string, body?: unknown, opts?: { timeoutMs?: number; bare?: boolean }): Promise<T>;
  /** The full URL of a path on this harness. */
  url(path: string): string;
  /** Headers for a request made outside `request` (the event stream). */
  headers(): Record<string, string>;
}

export interface ClientOptions {
  host: string;
  credential?: string;
  fetch?: Fetch;
  /** Called once per SignedOut, before it is thrown: the app clears the credential and shows Signed out. */
  onSignedOut?: () => void;
}

export function makeClient({ host, credential, fetch: f = globalThis.fetch as Fetch, onSignedOut }: ClientOptions): Client {
  const base = `https://${host}`;
  const headers = (): Record<string, string> => {
    const h: Record<string, string> = { Accept: 'application/json' };
    if (credential) h.Authorization = `Bearer ${credential}`;
    return h;
  };

  async function request<T>(method: string, path: string, body?: unknown, opts: { timeoutMs?: number; bare?: boolean } = {}): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? TIMEOUT_MS);
    const h = opts.bare ? { Accept: 'application/json' } : headers();
    // every POST, PUT and DELETE the harness takes has a JSON body; `{}` where it needs nothing
    const sends = method !== 'GET' && method !== 'HEAD';
    let res: Response;
    try {
      res = await f(`${base}${path}`, {
        method,
        headers: sends ? { ...h, 'Content-Type': 'application/json' } : h,
        body: sends ? JSON.stringify(body ?? {}) : undefined,
        signal: ctrl.signal,
      });
    } catch {
      throw new Unreachable();
    } finally {
      clearTimeout(timer);
    }
    let data: unknown;
    try {
      data = await readJson(res);
    } catch {
      throw new Unreachable();
    }
    if (res.ok) return data as T;
    if (isSignInRequired(res.status, data)) {
      onSignedOut?.();
      throw new SignedOut();
    }
    // A 502 or 504 that is not the harness's JSON comes from Tailscale serve with nothing behind it; a 400 that is
    // not JSON is the host check, which refuses the tailnet name while the computer's serve is not on.
    if (data === undefined && [400, 502, 503, 504].includes(res.status)) throw new Unreachable();
    throw new HttpError(res.status, detailOf(data));
  }

  return { host, request, url: path => `${base}${path}`, headers };
}
