// The app's shared state: this phone's pairing, whether the computer answers, and the approvals poll.
// Signed out is decided in the HTTP client and handled here, once.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState as RNAppState, type AppStateStatus } from 'react-native';
import * as Haptics from 'expo-haptics';

import { clearPairing, loadPairing, savePairing, type Pairing } from '@/lib/auth';
import { pendingOf, newlyPending, type Approval } from '@/lib/approvals';
import { clearCache, readCache, writeCache } from '@/lib/cache';
import { downloadFile, removeFile } from '@/lib/fileDownload';
import { HttpError, SignedOut, Unreachable, makeClient, type Client } from '@/lib/http';
import { BAD_BODY, cleanName } from '@/lib/pairing';

export type Status = 'loading' | 'unpaired' | 'paired' | 'signedOut' | 'ready';
export type Connection = 'unknown' | 'online' | 'unreachable' | 'starting';

export interface Warm {
  state: string;
  done: number;
  total: number;
  step: string;
  stepElapsed: number;
  stepExpected: number;
}

export const APPROVALS_EVERY_MS = 4000;
export const RETRY_EVERY_MS = 30_000;
export const WARM_EVERY_MS = 1000;

interface AppValue {
  status: Status;
  pairing: Pairing | null;
  client: Client | null;
  connection: Connection;
  warm: Warm | null;
  /** When something last loaded from the computer (ms), for the offline bar. */
  loadedAt: number | null;
  approvals: Approval[];
  approvalsCheckedAt: number | null;
  banner: Approval | null;
  toast: string;
  pair(host: string, code: string, name: string): Promise<string | null>;
  continueAfterPairing(): void;
  pairAgain(): void;
  /** After the phone's own sign-out (DELETE /phones/{own id}): forget the credential and show Signed out. */
  signedOut(): Promise<void>;
  retry(): void;
  refreshApprovals(): Promise<void>;
  decide(id: string, approved: boolean): Promise<Approval>;
  dismissBanner(): void;
  showToast(text: string): void;
  /** Wrap a read: marks the computer reachable or not, and passes the value through. */
  load<T>(fn: (c: Client) => Promise<T>): Promise<T>;
}

const Ctx = createContext<AppValue | null>(null);

export function useApp(): AppValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [connection, setConnection] = useState<Connection>('unknown');
  const [warm, setWarm] = useState<Warm | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [approvalsCheckedAt, setApprovalsCheckedAt] = useState<number | null>(null);
  const [banner, setBanner] = useState<Approval | null>(null);
  const [toast, setToast] = useState('');
  const [foreground, setForeground] = useState(RNAppState.currentState === 'active');
  const [tick, setTick] = useState(0); // bumped by Retry to check at once
  const knownApprovals = useRef<Approval[] | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onSignedOut = useCallback(() => {
    // the credential no longer works: forget it before anything else, then show Signed out
    clearPairing().catch(() => {});
    clearCache().catch(() => {});
    knownApprovals.current = null;
    setApprovals([]);
    setBanner(null);
    setPairing(null);
    setStatus('signedOut');
  }, []);

  const client = useMemo(
    // onSignedOut is only called later, from a request's answer, never while rendering
    // eslint-disable-next-line react-hooks/refs
    () => (pairing ? makeClient({ host: pairing.host, credential: pairing.credential, onSignedOut, downloader: downloadFile, remove: removeFile }) : null),
    [pairing, onSignedOut],
  );

  // start: read the pairing, and the approvals last seen so the badge shows at once
  useEffect(() => {
    (async () => {
      const p = await loadPairing();
      if (!p) { setStatus('unpaired'); return; }
      const cached = await readCache<Approval[]>('approvals');
      if (cached) { setApprovals(cached.value); setLoadedAt(cached.at); }
      setPairing(p);
      setStatus('ready');
    })();
  }, []);

  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (s: AppStateStatus) => {
      const active = s === 'active';
      setForeground(active);
      if (active) setTick(t => t + 1); // coming back: check at once
    });
    return () => sub.remove();
  }, []);

  const load = useCallback(async <T,>(fn: (c: Client) => Promise<T>): Promise<T> => {
    if (!client) throw new Unreachable('not paired');
    try {
      const v = await fn(client);
      setConnection(c => (c === 'starting' ? c : 'online'));
      setLoadedAt(Date.now());
      return v;
    } catch (e) {
      if (e instanceof Unreachable) setConnection('unreachable');
      throw e;
    }
  }, [client]);

  // Health and warm-up: while ready and in the foreground. Unreachable retries every 30 s; starting reads the
  // warm-up every second until memory is ready.
  useEffect(() => {
    if (status !== 'ready' || !client || !foreground) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      let next = RETRY_EVERY_MS;
      try {
        const health = await client.request<{ warmup?: string }>('GET', '/health');
        if (health.warmup === 'warming' || health.warmup === 'pending') {
          const w = await client.request<Record<string, any>>('GET', '/warmup');
          if (stop) return;
          setWarm({
            state: String(w.state ?? ''), done: Number(w.done ?? 0), total: Number(w.total ?? 0), step: String(w.step ?? ''),
            stepElapsed: Number(w.step_elapsed_s ?? 0), stepExpected: Number(w.step_expected_s ?? 0),
          });
          setConnection('starting');
          next = WARM_EVERY_MS;
        } else {
          if (stop) return;
          setWarm(null);
          setConnection('online');
          setLoadedAt(Date.now());
          next = RETRY_EVERY_MS;
        }
      } catch (e) {
        if (stop || e instanceof SignedOut) return;
        setConnection(e instanceof Unreachable ? 'unreachable' : 'online');
      }
      if (!stop) timer = setTimeout(check, next);
    };
    check();
    return () => { stop = true; clearTimeout(timer); };
  }, [status, client, foreground, tick]);

  const refreshApprovals = useCallback(async () => {
    if (!client) return;
    const list = await client.request<Approval[]>('GET', '/approvals');
    if (!Array.isArray(list)) return;
    const fresh = newlyPending(knownApprovals.current, list);
    knownApprovals.current = list;
    setApprovals(list);
    setApprovalsCheckedAt(Date.now());
    setConnection(c => (c === 'unreachable' ? 'online' : c));
    setLoadedAt(Date.now());
    writeCache('approvals', list);
    if (fresh.length) {
      setBanner(fresh[fresh.length - 1]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    }
  }, [client]);

  // the approvals poll: every few seconds while the app is open, as the desktop does; stops in the background
  useEffect(() => {
    if (status !== 'ready' || !client || !foreground || connection === 'unreachable') return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      try { await refreshApprovals(); } catch (e) { if (e instanceof Unreachable && !stop) setConnection('unreachable'); }
      if (!stop) timer = setTimeout(run, APPROVALS_EVERY_MS);
    };
    run();
    return () => { stop = true; clearTimeout(timer); };
  }, [status, client, foreground, connection, refreshApprovals]);

  const decide = useCallback(async (id: string, approved: boolean) => {
    if (!client) throw new Unreachable('not paired');
    const req = await client.request<Approval>('POST', `/approvals/${encodeURIComponent(id)}/decide`, { approved });
    setApprovals(list => list.map(a => (a.id === id ? req : a)));
    setBanner(b => (b?.id === id ? null : b));
    refreshApprovals().catch(() => {});
    return req;
  }, [client, refreshApprovals]);

  const pair = useCallback(async (host: string, code: string, name: string): Promise<string | null> => {
    const clean = cleanName(name);
    const c = makeClient({ host });
    try {
      const r = await c.request<{ id: string; name: string; credential: string }>('POST', '/phones/pair', { code, name: clean }, { bare: true });
      if (!r || typeof r.credential !== 'string' || !r.credential.startsWith('ozp_') || typeof r.id !== 'string') return BAD_BODY;
      const p: Pairing = { host, phoneId: r.id, name: r.name || clean, credential: r.credential };
      await savePairing(p);
      knownApprovals.current = null;
      setPairing(p);
      setStatus('paired');
      return null;
    } catch (e) {
      if (e instanceof HttpError && e.detail) return e.detail; // the harness's own sentence, as given
      if (e instanceof Unreachable) return UNREACHABLE_PAIR;
      return e instanceof Error ? e.message : String(e);
    }
  }, []);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2600);
  }, []);

  const value: AppValue = {
    status, pairing, client, connection, warm, loadedAt, approvals, approvalsCheckedAt, banner, toast,
    pair,
    continueAfterPairing: () => setStatus('ready'),
    pairAgain: () => setStatus('unpaired'),
    signedOut: async () => onSignedOut(),
    retry: () => setTick(t => t + 1),
    refreshApprovals,
    decide,
    dismissBanner: () => setBanner(null),
    showToast,
    load,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const UNREACHABLE_PAIR = "This phone can't reach that computer. Check that Tailscale is on on this phone and that ZenBot is running.";

/** The pending approvals, in the harness's order. */
export const usePending = () => pendingOf(useApp().approvals);
