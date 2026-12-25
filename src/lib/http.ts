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

/** A download that did not finish: `status` when the harness answered with one, none when the connection failed. */
export class DownloadFailed extends Error {
  constructor(readonly status?: number) {
    super(status ? `HTTP ${status}` : 'download failed');
    this.name = 'DownloadFailed';
  }
}

/** Writes a URL's body to a `file://` URI, reporting bytes written; rejects with DownloadFailed. */
export type Downloader = (url: string, dest: string,
  opts: { headers: Record<string, string>; onProgress: (bytes: number) => void; signal: AbortSignal }) => Promise<void>;

/** The HTTP status in expo-file-system's failed download ("response has status: 409"), or none for a failed
 *  connection, whose message may hold an address (a tailnet one starts with 100). */
export function downloadStatus(message: string): number | undefined {
  const m = /response has status: ([1-5]\d\d)\b/.exec(message);
  return m ? Number(m[1]) : undefined;
}

const noDownloader: Downloader = () => Promise.reject(new DownloadFailed());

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

/** A response's body: null when empty, undefined when it is not JSON. */
export async function readJson(res: { text(): Promise<string> }): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // not JSON: Tailscale's own error page, or the host check's plain text
  }
}

/** Which of the three failures a response that is not ok is, by its status and its body as `readJson` gave it. */
export function failureOf(status: number, body: unknown): SignedOut | Unreachable | HttpError {
  if (isSignInRequired(status, body)) return new SignedOut();
  // A 502 or 504 that is not the harness's JSON comes from Tailscale serve with nothing behind it; a 400 that is
  // not JSON is the host check, which refuses the tailnet name while the computer's serve is not on.
  if (body === undefined && [400, 502, 503, 504].includes(status)) return new Unreachable();
  return new HttpError(status, detailOf(body));
}

export interface Client {
  readonly host: string;
  request<T>(method: string, path: string, body?: unknown, opts?: { timeoutMs?: number; bare?: boolean }): Promise<T>;
  /** The full URL of a path on this harness. */
  url(path: string): string;
  /** Headers for a request made outside `request` (the event stream). */
  headers(): Record<string, string>;
  /** A file from the harness, written to `dest` (a `file://` URI). Fails as `request` does, and deletes `dest` on any
   *  failure. Gives up after TIMEOUT_MS with no bytes, however long the whole download takes. */
  download(path: string, dest: string, onProgress?: (bytes: number) => void, signal?: AbortSignal): Promise<void>;
}

export interface ClientOptions {
  host: string;
  credential?: string;
  fetch?: Fetch;
  /** Called once per SignedOut, before it is thrown: the app clears the credential and shows Signed out. */
  onSignedOut?: () => void;
  /** Writes a download to disk (`fileDownload.ts` in the app); `remove` deletes a file, missing or not. */
  downloader?: Downloader;
  remove?: (uri: string) => Promise<void>;
}

export function makeClient({ host, credential, fetch: f = globalThis.fetch as Fetch, onSignedOut,
  downloader = noDownloader, remove = async () => {} }: ClientOptions): Client {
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
    const failure = failureOf(res.status, data);
    if (failure instanceof SignedOut) onSignedOut?.();
    throw failure;
  }

  async function download(path: string, dest: string, onProgress?: (bytes: number) => void, signal?: AbortSignal) {
    const ctrl = new AbortController();
    let timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const moved = (bytes: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      onProgress?.(bytes);
    };
    const cancel = () => ctrl.abort();
    signal?.addEventListener('abort', cancel);
    if (signal?.aborted) ctrl.abort();
    try {
      await downloader(`${base}${path}`, dest, { headers: headers(), onProgress: moved, signal: ctrl.signal });
    } catch (e) {
      await remove(dest).catch(() => {});
      const status = e instanceof DownloadFailed ? e.status : undefined;
      if (!status || ctrl.signal.aborted) throw new Unreachable();
      // the download's own failure carries no body: ask once more through `request`, which reads the sentence and
      // decides signed out by the exact body
      if (status === 401) await request('GET', '/speech/phone/status');
      throw new HttpError(status, '');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  }

  return { host, request, url: path => `${base}${path}`, headers, download };
}
