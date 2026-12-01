// Event discovery as the For you and All events tabs see it: the status, the newest digest of the scout's picks, the
// pool of every event the computer last read, and the actions on them. It belongs to one pairing, like the calendar.
// The status and the newest digest are cached for when the computer can't be reached; the pool (up to 5,000 rows) is
// not. Adding needs the computer: it checks the times against its own copy of the listing and keeps one calendar
// event per listing, so nothing here is held on the phone.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { readCache, writeCache } from '@/lib/cache';
import {
  addTimes, lookStep, withState, type Card, type Digest, type DiscoverStatus, type Listing, type PoolList, type PoolState,
} from '@/lib/discover';
import { HttpError, SignedOut, Unreachable } from '@/lib/http';
import { useApp } from './app';
import { useCalendar } from './calendar';

const OFFLINE = "Your computer can't be reached. Try again when it's back.";
const NO_TIME = "This listing's time can't be read, so it can't go on your calendar.";
const FAILED = 'That did not work. Try again.';
const LOOK_EVERY_MS = 5000;
const READ_EVERY_MS = 3000;
const READ_LIMIT_MS = 10 * 60 * 1000;
const enc = encodeURIComponent;

interface Cached { status: DiscoverStatus | null; digest: Digest | null }
interface Looking { known: string[]; since: number; mine: boolean; seenRunning: boolean }

interface DiscoverValue {
  status: DiscoverStatus | null;
  /** The newest digest, or null when there is none. */
  digest: Digest | null;
  /** The status and digests have answered once, from the computer or the cache. */
  loaded: boolean;
  /** Why the last read failed, '' when it worked. */
  error: string;
  /** The scout is being watched: a run this phone started, or one going when the tab opened. */
  looking: boolean;
  /** What the last watched run ended with ("New events are in."), until the next run. */
  lookNotice: string;
  pool: PoolList | null;
  poolError: string;
  /** A read of the sources (Refresh) is being watched. */
  reading: boolean;
  readNotice: string;
  reload(): Promise<void>;
  loadPool(): Promise<void>;
  run(): Promise<string | null>;
  refreshPool(): Promise<string | null>;
  addCard(card: Card): Promise<string | null>;
  dismiss(card: Card): Promise<string | null>;
  /** Add a pool event; answers the error sentence, or null with the event's new state applied. */
  addEvent(id: string, listing: Partial<Listing>): Promise<string | null>;
  /** A pool event's state as the list knows it, after any add made here. */
  stateOf(id: string): PoolState | undefined;
}

const Ctx = createContext<DiscoverValue | null>(null);

export function useDiscover(): DiscoverValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useDiscover outside DiscoverProvider');
  return v;
}

/** The sentence for a failed action: the computer's own when it sent one. */
function sentence(e: unknown): string {
  if (e instanceof Unreachable) return OFFLINE;
  if (e instanceof SignedOut) return '';
  if (e instanceof HttpError && e.detail) return e.detail;
  return FAILED;
}

export function DiscoverProvider({ children }: { children: ReactNode }) {
  const { load } = useApp();
  const calendar = useCalendar();
  const [status, setStatus] = useState<DiscoverStatus | null>(null);
  const [digest, setDigest] = useState<Digest | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [looking, setLooking] = useState<Looking | null>(null);
  const [lookNotice, setLookNotice] = useState('');
  const [pool, setPool] = useState<PoolList | null>(null);
  const [poolError, setPoolError] = useState('');
  const [reading, setReading] = useState<number | null>(null); // when the watched read began
  const [readNotice, setReadNotice] = useState('');
  const added = useRef(new Set<string>()); // pool ids added here: a list loaded before an add keeps the mark
  const readSeq = useRef(0);
  const poolSeq = useRef(0);
  const liveRead = useRef(false); // a live answer has been applied: the cache never replaces it
  const lookingNow = useRef<Looking | null>(null);
  const refreshCalendar = calendar.refresh;

  useEffect(() => {
    readCache<Cached>('discover').then(c => {
      if (!c || liveRead.current) return;
      setStatus(c.value.status);
      setDigest(c.value.digest);
      setLoaded(true);
    });
  }, []);

  /** The status and the newest few digests; answers them, or null when the read failed. */
  const read = useCallback(async (): Promise<{ status: DiscoverStatus; digests: Digest[] } | null> => {
    const n = ++readSeq.current;
    try {
      const [s, list] = await Promise.all([
        load(c => c.request<DiscoverStatus>('GET', '/discover/status')),
        load(c => c.request<Digest[]>('GET', '/discover/digests?limit=5')),
      ]);
      const digests = Array.isArray(list) ? list : [];
      if (n === readSeq.current && s && typeof s === 'object') {
        liveRead.current = true;
        setStatus(s);
        setDigest(digests[0] ?? null);
        setError('');
        setLoaded(true);
        writeCache<Cached>('discover', { status: s, digest: digests[0] ?? null }).catch(() => {});
      }
      return { status: s, digests };
    } catch (e) {
      if (n === readSeq.current) {
        setError(sentence(e));
        setLoaded(true);
      }
      return null;
    }
  }, [load]);

  const reload = useCallback(async () => {
    const got = await read();
    // a run going that this phone did not start (the weekly one): watch it, with the digests on hand as the known ones
    if (got?.status.running && !lookingNow.current) {
      const w = { known: got.digests.map(d => d.id), since: Date.now(), mine: false, seenRunning: true };
      lookingNow.current = w;
      setLooking(w);
      setLookNotice('');
    }
  }, [read]);

  // Watch the scout while it runs: a look every 5 s until lookStep says done.
  useEffect(() => {
    if (!looking) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    let seen = looking.seenRunning;
    const tick = async () => {
      const got = await read();
      if (stop) return;
      const step = lookStep({
        since: looking.since, now: Date.now(), known: looking.known, digests: got ? got.digests : null,
        running: got ? got.status.running : false, seenRunning: seen, mine: looking.mine,
      });
      seen = step.seenRunning;
      if (step.done) {
        lookingNow.current = null;
        setLooking(null);
        setLookNotice(step.notice);
        return;
      }
      timer = setTimeout(tick, LOOK_EVERY_MS);
    };
    timer = setTimeout(tick, LOOK_EVERY_MS);
    return () => { stop = true; clearTimeout(timer); };
  }, [looking, read]);

  const run = useCallback(async () => {
    const known = digest ? [digest.id] : [];
    try {
      const list = await load(c => c.request<Digest[]>('GET', '/discover/digests?limit=5'));
      if (Array.isArray(list)) known.splice(0, known.length, ...list.map(d => d.id));
      await load(c => c.request('POST', '/discover/run', {}));
    } catch (e) {
      return sentence(e);
    }
    const w = { known, since: Date.now(), mine: true, seenRunning: false };
    lookingNow.current = w;
    setLooking(w);
    setLookNotice('');
    return null;
  }, [digest, load]);

  const loadPool = useCallback(async () => {
    const n = ++poolSeq.current;
    try {
      const got = await load(c => c.request<PoolList>('GET', '/discover/events'));
      if (n !== poolSeq.current) return;
      const events = Array.isArray(got?.events) ? got.events : [];
      const late = added.current;
      setPool({
        events: late.size ? events.map(e => (late.has(e.id) && e.state !== 'added' ? { ...e, state: 'added' as const } : e)) : events,
        total: events.length,
        read_at: typeof got?.read_at === 'string' ? got.read_at : '',
      });
      setPoolError('');
    } catch (e) {
      if (n === poolSeq.current) setPoolError(sentence(e));
    }
  }, [load]);

  // Watch a read of the sources: the status every 3 s until it stops, then the list again; at most 10 minutes.
  useEffect(() => {
    if (reading === null) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (Date.now() - reading > READ_LIMIT_MS) {
        setReading(null);
        setReadNotice('The read has not finished. Check back later.');
        return;
      }
      const got = await read();
      if (stop) return;
      if (got && !got.status.refreshing) {
        setReading(null);
        await loadPool();
        return;
      }
      timer = setTimeout(tick, READ_EVERY_MS);
    };
    timer = setTimeout(tick, READ_EVERY_MS);
    return () => { stop = true; clearTimeout(timer); };
  }, [reading, read, loadPool]);

  const refreshPool = useCallback(async () => {
    try {
      const s = await load(c => c.request<DiscoverStatus>('POST', '/discover/refresh', {}));
      if (s && typeof s === 'object') setStatus(s);
    } catch (e) {
      return sentence(e);
    }
    setReadNotice('');
    setReading(Date.now());
    return null;
  }, [load]);

  const markPool = useCallback((id: string, state: PoolState) => {
    if (state === 'added') added.current.add(id);
    setPool(p => (p ? { ...p, events: withState(p.events, id, state) } : p));
  }, []);

  const putCard = useCallback((card: Card) => {
    setDigest(d => (d ? { ...d, cards: d.cards.map(c => (c.id === card.id ? card : c)) } : d));
  }, []);

  const addCard = useCallback(async (card: Card) => {
    const times = addTimes(card);
    if (!times) return NO_TIME;
    try {
      const got = await load(c => c.request<{ card: Card }>('POST', `/discover/cards/${enc(card.id)}/add`, times));
      putCard(got?.card && typeof got.card === 'object' ? got.card : { ...card, state: 'added' });
      markPool(card.event_id, 'added');
    } catch (e) {
      return sentence(e);
    }
    refreshCalendar().catch(() => {});
    return null;
  }, [load, putCard, markPool, refreshCalendar]);

  const dismiss = useCallback(async (card: Card) => {
    try {
      const got = await load(c => c.request<Card>('POST', `/discover/cards/${enc(card.id)}/dismiss`, {}));
      putCard(got && typeof got === 'object' && got.id === card.id ? got : { ...card, state: 'dismissed' });
    } catch (e) {
      return sentence(e);
    }
    return null;
  }, [load, putCard]);

  const addEvent = useCallback(async (id: string, listing: Partial<Listing>) => {
    const times = addTimes(listing);
    if (!times) return NO_TIME;
    try {
      await load(c => c.request('POST', `/discover/events/${enc(id)}/add`, times));
    } catch (e) {
      return sentence(e);
    }
    markPool(id, 'added');
    setDigest(d => (d ? { ...d, cards: d.cards.map(c => (c.event_id === id && c.state === 'new' ? { ...c, state: 'added' } : c)) } : d));
    refreshCalendar().catch(() => {});
    return null;
  }, [load, markPool, refreshCalendar]);

  const stateOf = useCallback((id: string) => pool?.events.find(e => e.id === id)?.state, [pool]);

  const value: DiscoverValue = {
    status, digest, loaded, error, looking: !!looking, lookNotice, pool, poolError, reading: reading !== null, readNotice,
    reload, loadPool, run, refreshPool, addCard, dismiss, addEvent, stateOf,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

