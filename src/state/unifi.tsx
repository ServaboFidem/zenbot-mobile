// UniFi as the whole app sees it: the computer's status, and, while UniFi is on, the doorbell. Unread rings are read
// every few seconds while the app is open, as approvals are, and a new one is shown in a banner over any screen. There
// is no push: nothing is read, and nothing shows, while the app is in the background. It belongs to one pairing.
import * as Haptics from 'expo-haptics';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { HttpError, SignedOut } from '@/lib/http';
import {
  nextRing, readAlerts, readPath, readStatus, REFRESH_TIMEOUT_MS, RINGS_PATH, type Alert, type UnifiStatus,
} from '@/lib/unifi';
import { APPROVALS_EVERY_MS, useApp } from './app';
import { useForeground } from './foreground';

const STATUS_EVERY_MS = 60_000;

interface UnifiValue {
  /** Null until it is first read. A computer too old to know UniFi reads as off. */
  status: UnifiStatus | null;
  on: boolean;
  /** The computer answers and the app is on screen: the live views may read. */
  live: boolean;
  /** Doorbell rings not marked read, by the computer's count. */
  unread: number;
  ring: Alert | null;
  /** When this phone last learned of a new ring (ms), 0 before the first. */
  rangAt: number;
  /** These throw, for the caller to show. */
  refreshStatus(): Promise<void>;
  /** Makes the computer ask the console again. */
  refreshLive(): Promise<void>;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
  /** Takes the banner away and leaves the ring unread. */
  hideRing(): void;
}

const Ctx = createContext<UnifiValue | null>(null);

export function useUnifi(): UnifiValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useUnifi outside UnifiProvider');
  return v;
}

export function UnifiProvider({ children }: { children: ReactNode }) {
  const { status: appStatus, connection, load } = useApp();
  const foreground = useForeground();
  const [status, setStatus] = useState<UnifiStatus | null>(null);
  const [unread, setUnread] = useState(0);
  const [ring, setRing] = useState<Alert | null>(null);
  const [rangAt, setRangAt] = useState(0);
  const statusSeq = useRef(0); // an older answer never replaces a newer one
  const ringSeq = useRef(0);
  const seen = useRef<ReadonlySet<string>>(new Set());
  const live = appStatus === 'ready' && connection === 'online' && foreground;
  const on = !!status?.active;

  const refreshStatus = useCallback(async () => {
    const mine = ++statusSeq.current;
    try {
      const body = await load(c => c.request<unknown>('GET', '/unifi/status'));
      if (mine === statusSeq.current) setStatus(readStatus(body));
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 404)) throw e;
      if (mine === statusSeq.current) setStatus(readStatus(null));
    }
  }, [load]);

  const refreshLive = useCallback(async () => {
    const mine = ++statusSeq.current;
    try {
      const body = await load(c => c.request<unknown>('POST', '/unifi/refresh', {}, { timeoutMs: REFRESH_TIMEOUT_MS }));
      if (mine === statusSeq.current) setStatus(readStatus(body));
    } catch (e) {
      // 409: it was switched off on the computer meanwhile
      if (e instanceof HttpError && e.status === 409) await refreshStatus();
      throw e;
    }
  }, [load, refreshStatus]);

  const readRings = useCallback(async () => {
    const mine = ++ringSeq.current;
    const got = readAlerts(await load(c => c.request<unknown>('GET', RINGS_PATH)));
    if (mine !== ringSeq.current) return;
    setUnread(got.unread);
    const now = Date.now();
    const known = seen.current;
    const { show: rang, seen: after } = nextRing(known, null, got.alerts, now);
    seen.current = after;
    setRing(current => nextRing(known, current, got.alerts, now).show);
    if (!rang) return;
    setRangAt(now);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  }, [load]);

  const mark = useCallback(async (path: string) => {
    const got = await load(c => c.request<{ unread?: unknown }>('POST', path, {}));
    ringSeq.current++; // a read begun before the mark still counts the ring as unread
    if (typeof got?.unread === 'number') setUnread(got.unread);
  }, [load]);

  const markRead = useCallback(async (id: string) => {
    setRing(r => (r?.id === id ? null : r));
    await mark(readPath(id));
  }, [mark]);

  const markAllRead = useCallback(async () => {
    setRing(null);
    await mark('/unifi/events/read-all');
  }, [mark]);

  const hideRing = useCallback(() => setRing(null), []);

  useEffect(() => (live ? every(STATUS_EVERY_MS, refreshStatus) : undefined), [live, refreshStatus]);
  useEffect(() => (live && on ? every(APPROVALS_EVERY_MS, readRings) : undefined), [live, on, readRings]);

  const value = useMemo<UnifiValue>(
    () => ({ status, on, live, unread, ring: on ? ring : null, rangAt, refreshStatus, refreshLive, markRead, markAllRead, hideRing }),
    [status, on, live, unread, ring, rangAt, refreshStatus, refreshLive, markRead, markAllRead, hideRing],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Runs `read` now and again `ms` after each one ends, until the returned function is called. A failed one is only
 *  tried again: the last answer stays, and `load` has already noted a computer that cannot be reached. */
function every(ms: number, read: () => Promise<void>): () => void {
  let stop = false;
  let timer: ReturnType<typeof setTimeout>;
  const run = async () => {
    try { await read(); } catch (e) { if (e instanceof SignedOut) return; }
    if (!stop) timer = setTimeout(run, ms);
  };
  void run();
  return () => { stop = true; clearTimeout(timer); };
}
