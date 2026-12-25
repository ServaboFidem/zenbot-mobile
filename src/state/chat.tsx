// Chat: each bot's current conversation and every reply being made, started here or on the computer. The live sessions
// live here, not in the thread screen, so leaving a thread keeps following them (the working strip shows them) and
// coming back shows them. What to follow and what to show is decided in src/lib/sessions.ts.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { fetch as streamFetch } from 'expo/fetch';
import { router } from 'expo-router';

import { makeBatcher } from '@/lib/batch';
import { chattable, type Conversation } from '@/lib/chat';
import { HttpError, Unreachable } from '@/lib/http';
import { writeCache, readCache } from '@/lib/cache';
import {
  apply, begin, finish, fromSession, oneAtATime, ownerOf, runningFor as newestFor, settle, started, toFollow, waitsAnew,
  type RunMap, type Running, type SessionBrief,
} from '@/lib/sessions';
import { followSession, type LedgerEvent } from '@/lib/sse';
import { useApp } from './app';

export const ASSISTANT_ID = 'personal-assistant';

export interface Bot {
  id: string;
  name: string;
  role: string;
  studio?: boolean;
  closed?: boolean;
  narrates?: boolean;
  tunes_skills?: boolean;
  tunes_prompts?: boolean;
  /** The slugs of the skills attached to it. */
  skills?: string[];
}

export { chattable } from '@/lib/chat';

const LOST_TOUCH = 'Lost touch with ZenBot while it was replying. The reply shows here once it can be reached.';

/** One session's open stream, and the events gathered from it until the screen is next redrawn. */
interface Stream {
  stop(): void;
  batch: ReturnType<typeof makeBatcher<LedgerEvent>>;
}

interface ChatValue {
  bots: Bot[];
  conversations: Record<string, Conversation | null>;
  running: RunMap;
  /** The newest session followed in a bot's chat. */
  runningFor(botId: string): Running | null;
  sending: string | null; // the bot a send is on its way to
  error: string;
  /** Answers the list it read. */
  loadBots(): Promise<Bot[]>;
  open(botId: string): Promise<Conversation | null>;
  send(botId: string, text: string, opts?: { newTopic?: boolean; answersTo?: string }): Promise<void>;
  /** Reads the computer's sessions and follows the ones not followed yet. Answers the list, or null when it could not
   *  be read. Reads never overlap: a call made during one gets the answer of the next. It never throws, and its
   *  identity changes only with the pairing. */
  syncSessions(): Promise<SessionBrief[] | null>;
  // The session actions throw, for the caller to show; after a 409 the sessions are read again.
  stop(sessionId: string): Promise<void>;
  resume(sessionId: string): Promise<void>;
  /** Answers whether the session resumed. */
  retry(sessionId: string): Promise<boolean>;
  wrapUp(sessionId: string): Promise<void>;
  clearError(): void;
  notice: string;
  /** Called when a followed session has ended and its conversation is read again: the bot, its reply, the exchange's
   *  outcome, and whether it was sent from this phone. Answers an unsubscribe. */
  onReplyFinished(fn: ReplyListener): () => void;
}

export type ReplyListener = (botId: string, reply: string, outcome: string, startedHere: boolean) => void;

const Ctx = createContext<ChatValue | null>(null);

export function useChat(): ChatValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useChat outside ChatProvider');
  return v;
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const { client, load, refreshApprovals, signedOut } = useApp();
  const [bots, setBots] = useState<Bot[]>([]);
  const [conversations, setConversations] = useState<Record<string, Conversation | null>>({});
  const [running, setRunning] = useState<RunMap>({});
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // `bots` and `running` as last set, for syncSessions to read without being made again on every token
  const botsNow = useRef<Bot[]>([]);
  const runningNow = useRef<RunMap>({});
  const streams = useRef(new Map<string, Stream>());
  const ended = useRef(new Set<string>()); // sessions that are over: a list read before they ended must not bring them back
  // the one record of the sessions sent from this phone, however they came to be followed: a list can name one first
  const sentHere = useRef(new Set<string>());
  const lostTouch = useRef<string | null>(null); // the session the LOST_TOUCH error is about
  const [oneRead] = useState(() => oneAtATime<SessionBrief[] | null>());
  const unmounted = useRef(false);
  const replyListeners = useRef(new Set<ReplyListener>());

  const keepBots = useCallback((list: Bot[]) => {
    botsNow.current = list;
    setBots(list);
  }, []);

  const updateRunning = useCallback((change: (m: RunMap) => RunMap) => {
    runningNow.current = change(runningNow.current);
    setRunning(runningNow.current);
  }, []);

  useEffect(() => {
    const open = streams.current;
    unmounted.current = false;
    return () => {
      unmounted.current = true;
      for (const s of open.values()) { s.stop(); s.batch.cancel(); }
      open.clear();
    };
  }, []);

  const loadBots = useCallback(async () => {
    const list = await load(c => c.request<Bot[]>('GET', '/bots'));
    if (!Array.isArray(list)) return botsNow.current;
    keepBots(list);
    writeCache('bots', list);
    return list;
  }, [load, keepBots]);

  useEffect(() => {
    readCache<Bot[]>('bots').then(c => { if (c && !botsNow.current.length) keepBots(c.value); });
  }, [keepBots]);

  const open = useCallback(async (botId: string): Promise<Conversation | null> => {
    const cached = await readCache<Conversation | null>(`conversation.${botId}`);
    if (cached) setConversations(m => (botId in m ? m : { ...m, [botId]: cached.value }));
    const list = await load(c => c.request<{ current: string | null }>('GET', `/bots/${encodeURIComponent(botId)}/conversations`));
    const record = list?.current
      ? await load(c => c.request<Conversation>('GET', `/conversations/${encodeURIComponent(list.current!)}`))
      : null;
    setConversations(m => ({ ...m, [botId]: record }));
    writeCache(`conversation.${botId}`, record);
    return record;
  }, [load]);

  // What a stream calls later. `signedOut` is made again on every render of the app's provider, and following and
  // syncing call each other: through a ref, neither makes `follow` (and so `syncSessions`) anew.
  const later = useRef<{ signedOut(): void; sync(): void }>({ signedOut: () => {}, sync: () => {} });

  const follow = useCallback((r: Running) => {
    const { sessionId, botId } = r;
    // an answer that arrives after unmount must not open a stream nobody would close
    if (!client || unmounted.current || streams.current.has(sessionId) || ended.current.has(sessionId)) return;
    const batch = makeBatcher<LedgerEvent>(events => {
      updateRunning(m => apply(m, sessionId, events));
      if (waitsAnew(runningNow.current, sessionId, events)) refreshApprovals().catch(() => {});
    });
    const stream: Stream = { stop: () => {}, batch };
    streams.current.set(sessionId, stream); // before it opens, so two calls in a row open one
    updateRunning(m => begin(m, r));
    if (lostTouch.current === sessionId) {
      lostTouch.current = null;
      setError(shown => (shown === LOST_TOUCH ? '' : shown));
    }

    const end = (reason: unknown) => {
      stream.stop();
      streams.current.delete(sessionId);
      const lost = reason === 'unreachable';
      if (lost) {
        // out of reach is not over: it leaves the map now, so a sync during the read below follows it again
        updateRunning(m => finish(m, sessionId));
        lostTouch.current = sessionId;
        setError(LOST_TOUCH);
      } else {
        ended.current.add(sessionId);
      }
      // read the conversation again, which now holds the reply
      open(botId)
        .then(record => {
          // followed again since: that stream tells the listeners when it ends
          if (lost && (streams.current.has(sessionId) || ended.current.has(sessionId))) return;
          const x = record?.exchanges.find(ex => ex.session_id === sessionId);
          if (x) for (const fn of replyListeners.current) fn(botId, x.reply, x.outcome, sentHere.current.has(sessionId));
        })
        .catch(() => {})
        .finally(() => {
          // the entry stays until the reply is read, so the thread never shows neither; a newer stream's is not ours
          if (!lost && !streams.current.has(sessionId)) updateRunning(m => finish(m, sessionId));
        });
    };

    stream.stop = followSession(client, sessionId, {
      fetch: streamFetch as any,
      onSignedOut: () => later.current.signedOut(),
      onEvent: e => {
        if (streams.current.get(sessionId) !== stream) return; // ended or unmounted: nothing more counts
        batch.add(e);
        // an approval request waits for the batch too: in a replay its decision comes right behind it
        if (e.kind === 'token' || e.kind === 'approval_request') return;
        batch.now();
        // the list says whether the supervisor halted it, and settles a pause read before this event
        if (e.kind === 'pause' || e.kind === 'resume') later.current.sync();
        if (e.kind === 'end' || (e.kind === 'error' && e.data?.reason)) end(e.data?.reason);
      },
    });
  }, [client, open, refreshApprovals, updateRunning]);

  const readSessions = useCallback(async (): Promise<SessionBrief[] | null> => {
    try {
      const known = botsNow.current.length ? botsNow.current : await loadBots();
      const list = await load(c => c.request<SessionBrief[]>('GET', '/sessions'));
      if (!Array.isArray(list)) return null;
      updateRunning(m => settle(m, list));
      const canShow = (id: string) => known.some(b => b.id === id && chattable(b));
      const found = toFollow(list, runningNow.current, canShow, ended.current);
      for (const s of found) follow(fromSession(s, Date.now()));
      // their messages are not in the conversations read before, which may not even be the current ones any more
      for (const botId of new Set(found.map(ownerOf))) open(botId).catch(() => {});
      return list;
    } catch {
      return null; // the connection bar already says the computer cannot be reached
    }
  }, [load, loadBots, follow, open, updateRunning]);

  const syncSessions = useCallback(() => oneRead(readSessions), [oneRead, readSessions]);

  useEffect(() => {
    later.current = { signedOut, sync: syncSessions };
  }, [signedOut, syncSessions]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s === 'active') syncSessions(); });
    return () => sub.remove();
  }, [syncSessions]);

  const startTask = useCallback(async (botId: string, task: string, extra: Record<string, unknown> = {}) => {
    const r = await load(c => c.request<{ session_id: string }>('POST', `/bots/${encodeURIComponent(botId)}/tasks`, { task, ...extra }));
    sentHere.current.add(r.session_id);
    follow(started(r.session_id, botId, task, Date.now()));
    open(botId).catch(() => {}); // shows the user's message, pending, at once
  }, [load, follow, open]);

  const send = useCallback(async (botId: string, text: string, opts: { newTopic?: boolean; answersTo?: string } = {}) => {
    const task = text.trim();
    if (!task || sending) return;
    setError('');
    setNotice('');
    setSending(botId);
    try {
      // a message to ZenBot is routed first, unless it answers ZenBot's own question form
      if (botId === ASSISTANT_ID && !opts.answersTo) {
        const routed = await load(c => c.request<{ outcome: string; room_id?: string; bot_id?: string; conversation_id?: string }>(
          'POST', '/orchestrate', { text: task, new_topic: !!opts.newTopic }));
        if (routed.outcome === 'room') {
          await open(botId);
          // the room the message went to opens, as on the desktop; the thread keeps a line saying where it went
          if (routed.room_id) router.push({ pathname: '/rooms/[id]', params: { id: routed.room_id } });
          else setNotice('ZenBot handed this to a room. Find it under More › Rooms.');
          return;
        }
        if (routed.outcome === 'studio' && routed.bot_id) {
          // a design starts in the design bot's own conversation, as on the desktop; the studio stays on the computer
          await load(c => c.request('POST', `/bots/${encodeURIComponent(routed.bot_id!)}/tasks`, { task, conversation_id: routed.conversation_id }));
          setNotice('ZenBot handed this to the design studio. Open it on your computer to see the design.');
          await open(botId);
          return;
        }
      }
      await startTask(botId, task, opts.answersTo ? { answers_to: opts.answersTo } : {});
    } catch (e) {
      setError(e instanceof HttpError ? e.detail || e.message : e instanceof Unreachable ? "Can't reach ZenBot. The message was not sent." : String(e));
      throw e;
    } finally {
      setSending(null);
    }
  }, [sending, load, open, startTask]);

  const act = useCallback(async <T,>(sessionId: string, action: string): Promise<T> => {
    try {
      return await load(c => c.request<T>('POST', `/sessions/${encodeURIComponent(sessionId)}/${action}`, {}));
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) syncSessions(); // not in the state shown: read what it is in
      throw e;
    }
  }, [load, syncSessions]);

  const stop = useCallback(async (sessionId: string) => { await act(sessionId, 'stop'); }, [act]);
  const resume = useCallback(async (sessionId: string) => { await act(sessionId, 'resume'); }, [act]);
  const wrapUp = useCallback(async (sessionId: string) => { await act(sessionId, 'wrap-up'); }, [act]);
  const retry = useCallback(async (sessionId: string) => !!(await act<{ resumed?: boolean }>(sessionId, 'retry')).resumed, [act]);

  const clearError = useCallback(() => setError(''), []);

  const onReplyFinished = useCallback((fn: ReplyListener) => {
    const set = replyListeners.current;
    set.add(fn);
    return () => { set.delete(fn); };
  }, []);

  return (
    <Ctx.Provider value={{
      bots, conversations, running, runningFor: botId => newestFor(running, botId), sending, error, notice, loadBots, open, send,
      syncSessions, stop, resume, retry, wrapUp, clearError, onReplyFinished,
    }}>
      {children}
    </Ctx.Provider>
  );
}
