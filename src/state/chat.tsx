// Chat: each bot's current conversation and the one reply being made. The live session lives here, not in the
// thread screen, so leaving the thread keeps following it (the working strip shows it) and coming back shows it.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { fetch as streamFetch } from 'expo/fetch';
import { router } from 'expo-router';

import { emptyLive, fold, type Conversation, type Live } from '@/lib/chat';
import { HttpError, Unreachable } from '@/lib/http';
import { writeCache, readCache } from '@/lib/cache';
import { followSession } from '@/lib/sse';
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
  /** The slugs of the skills attached to it. */
  skills?: string[];
}

/** A bot the phone can chat with: not one that is asked directly by the harness, closed, or a design studio. */
export const chattable = (b: Bot) => !b.narrates && !b.tunes_skills && !b.closed && !b.studio;

interface Running {
  sessionId: string;
  botId: string;
  text: string; // what the user sent, for Retry
  live: Live;
}

interface ChatValue {
  bots: Bot[];
  conversations: Record<string, Conversation | null>;
  running: Running | null;
  sending: string | null; // the bot a send is on its way to
  error: string;
  loadBots(): Promise<void>;
  open(botId: string): Promise<Conversation | null>;
  send(botId: string, text: string, opts?: { newTopic?: boolean; answersTo?: string }): Promise<void>;
  stop(): Promise<void>;
  clearError(): void;
  notice: string;
  /** Called when a reply this app started (a followed session) has ended and its conversation is read again:
   *  the bot, its reply, the exchange's outcome, and that it was sent from this phone. Answers an unsubscribe. */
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
  const [running, setRunning] = useState<Running | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const stopStream = useRef<(() => void) | null>(null);
  const replyListeners = useRef(new Set<ReplyListener>());

  useEffect(() => () => stopStream.current?.(), []);

  const loadBots = useCallback(async () => {
    const list = await load(c => c.request<Bot[]>('GET', '/bots'));
    if (Array.isArray(list)) { setBots(list); writeCache('bots', list); }
  }, [load]);

  useEffect(() => {
    readCache<Bot[]>('bots').then(c => c && setBots(b => (b.length ? b : c.value)));
  }, []);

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

  const follow = useCallback((botId: string, sessionId: string, text: string) => {
    if (!client) return;
    stopStream.current?.();
    setRunning({ sessionId, botId, text, live: emptyLive() });
    stopStream.current = followSession(client, sessionId, {
      fetch: streamFetch as any,
      onSignedOut: () => { signedOut(); },
      onEvent: e => {
        setRunning(r => (r && r.sessionId === sessionId ? { ...r, live: fold(r.live, e) } : r));
        if (e.kind === 'approval_request') refreshApprovals().catch(() => {});
        if (e.kind === 'end' || (e.kind === 'error' && e.data?.reason)) {
          // the stream is over: read the conversation again, which now holds the reply
          stopStream.current = null;
          if (e.kind === 'error' && e.data?.reason === 'unreachable') setError("Lost touch with ZenBot while it was replying. The reply shows here once it can be reached.");
          // only startTask follows a session, so every reply that ends here was sent from this phone
          open(botId)
            .then(record => {
              const x = record?.exchanges.find(ex => ex.session_id === sessionId);
              if (x) for (const fn of replyListeners.current) fn(botId, x.reply, x.outcome, true);
            })
            .catch(() => {})
            .finally(() => setRunning(r => (r && r.sessionId === sessionId ? null : r)));
        }
      },
    });
  }, [client, open, refreshApprovals, signedOut]);

  const startTask = useCallback(async (botId: string, task: string, extra: Record<string, unknown> = {}) => {
    const r = await load(c => c.request<{ session_id: string }>('POST', `/bots/${encodeURIComponent(botId)}/tasks`, { task, ...extra }));
    follow(botId, r.session_id, task);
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

  const stop = useCallback(async () => {
    if (!running) return;
    await load(c => c.request('POST', `/sessions/${encodeURIComponent(running.sessionId)}/stop`, {}));
  }, [running, load]);

  const onReplyFinished = useCallback((fn: ReplyListener) => {
    const set = replyListeners.current;
    set.add(fn);
    return () => { set.delete(fn); };
  }, []);

  return (
    <Ctx.Provider value={{ bots, conversations, running, sending, error, notice, loadBots, open, send, stop, clearError: () => setError(''), onReplyFinished }}>
      {children}
    </Ctx.Provider>
  );
}
