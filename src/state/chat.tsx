// Chat: each bot's conversations, the one shown of them, and every reply being made, started here or on the computer. The live sessions
// live here, not in the thread screen, so leaving a thread keeps following them (the working strip shows them) and
// coming back shows them. What to follow and what to show is decided in src/lib/sessions.ts.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { fetch as streamFetch } from 'expo/fetch';
import { router } from 'expo-router';

import { makeBatcher } from '@/lib/batch';
import { chattable, type Conversation } from '@/lib/chat';
import { SEND_WITH_FILES_TIMEOUT_MS } from '@/lib/chatFiles';
import { COULD_NOT_OPEN, keepsRead, mustMakeCurrent, RECENT_LIMIT, type BotConversations, type ConversationBrief } from '@/lib/conversations';
import { HttpError, Unreachable } from '@/lib/http';
import { writeCache, readCache } from '@/lib/cache';
import {
  afterRead, apply, begin, finish, fromSession, hasSettled, isOver, oneAtATime, ownerOf, settle, started, streamEnd, toFollow, waitsAnew,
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
  /** Whether its model takes pictures; null or absent while the computer does not know. */
  sees_images?: boolean | null;
}

export { chattable } from '@/lib/chat';

const LOST_TOUCH = 'Lost touch with ZenBot while it was replying. The reply shows here once it can be reached.';

export interface SendOptions {
  newTopic?: boolean;
  answersTo?: string;
  /** The ids of the files that go with it, and their names in the same order. */
  uploads?: string[];
  fileNames?: string[];
  /** Which of `uploads` may still go; asked after each wait. Absent: all of them. */
  still?: () => string[];
  /** Called once, the moment the computer has taken the message. */
  onTaken?: () => void;
}

/** A request that carries files may take longer. */
const limitFor = (uploads: string[]) => (uploads.length ? { timeoutMs: SEND_WITH_FILES_TIMEOUT_MS } : undefined);

/** One session's open stream, and the events gathered from it until the screen is next redrawn. */
interface Stream {
  stop(): void;
  batch: ReturnType<typeof makeBatcher<LedgerEvent>>;
}

interface ChatValue {
  bots: Bot[];
  /** The conversation shown for each bot. */
  conversations: Record<string, Conversation | null>;
  lists: Record<string, BotConversations>;
  /** The newest conversations across bots, each with its `owner`. */
  recent: ConversationBrief[];
  /** Whether a switch is on its way for the bot. */
  isSwitching(botId: string): boolean;
  running: RunMap;
  sending: string | null; // the bot a send is on its way to
  /** Answers the list it read. */
  loadBots(): Promise<Bot[]>;
  /** Shows the computer's current conversation for the bot and answers it. During a switch for that bot it reads nothing
   *  and answers what is shown. */
  open(botId: string): Promise<Conversation | null>;
  /** Reads the bot's list again and leaves what is shown alone. Never throws; on a failed read the list stays as it was. */
  loadList(botId: string): Promise<void>;
  /** Makes a conversation current on the computer and shows it; null starts a new one, and does nothing while a switch
   *  for that bot is on its way. Answers whether it did. Never throws. */
  switchTo(botId: string, conversationId: string | null): Promise<boolean>;
  /** Opens a bot's thread; given a conversation, switches to it first, even when it is the one shown: the computer may
   *  have moved on to another, or a switch to another may be on its way. */
  openChat(botId: string, conversationId?: string | null): void;
  /** Never throws; on a failed read `recent` stays as it was. */
  loadRecent(): Promise<void>;
  /** Needs text or a file. When the files were all removed during the send and there is no text, nothing is sent and
   *  `onTaken` is not called. */
  send(botId: string, text: string, opts?: SendOptions): Promise<void>;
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
  errorFor(botId: string): string;
  noticeFor(botId: string): string;
  clearError(botId: string): void;
  /** Called when a followed session has ended and its conversation is read again: the bot, its reply, the exchange's
   *  outcome, whether it was sent from this phone, and whether that conversation is shown (not while the owner is switching
   *  away from it). Answers an unsubscribe. */
  onReplyFinished(fn: ReplyListener): () => void;
}

/** ...and whether its conversation is the one shown for the bot. */
export type ReplyListener = (botId: string, reply: string, outcome: string, startedHere: boolean, shown: boolean) => void;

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
  const [lists, setLists] = useState<Record<string, BotConversations>>({});
  const [recent, setRecent] = useState<ConversationBrief[]>([]);
  const [switching, setSwitching] = useState<ReadonlySet<string>>(new Set()); // the bots in `switches`
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notices, setNotices] = useState<Record<string, string>>({});
  // `bots` and `running` as last set, for syncSessions to read without being made again on every token
  const botsNow = useRef<Bot[]>([]);
  const runningNow = useRef<RunMap>({});
  const conversationsNow = useRef<Record<string, Conversation | null>>({}); // `conversations` as last set
  // the id of the conversation each bot shows. It runs ahead of `conversations` only while `open` reads a new current one
  const shownId = useRef<Record<string, string | null>>({});
  const queues = useRef(new Map<string, ReturnType<typeof oneAtATime<Conversation | null>>>()); // a bot's conversation reads
  const wantsCurrent = useRef(new Set<string>()); // the bots whose next queued read must follow the computer's current one
  const switches = useRef(new Map<string, Promise<boolean>>()); // the newest switch on its way for a bot
  const sendMakes = useRef(new Map<string, Promise<void>>()); // a send making its conversation current for a bot; never rejects
  const switched = useRef<Record<string, number>>({}); // how many switches have landed for a bot
  const listReads = useRef({ begun: 0, kept: {} as Record<string, number> }); // numbers the list reads, to keep the newest
  const streams = useRef(new Map<string, Stream>());
  const ended = useRef(new Set<string>()); // sessions that are over: a list read before they ended must not bring them back
  // the one record of the sessions sent from this phone, however they came to be followed: a list can name one first
  const sentHere = useRef(new Set<string>());
  const lostTouch = useRef(new Map<string, string>()); // for each bot, the session its LOST_TOUCH error is about
  const [oneRead] = useState(() => oneAtATime<SessionBrief[] | null>());
  const [oneRecentRead] = useState(() => oneAtATime<void>());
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

  const setError = useCallback((botId: string, line: string) => setErrors(m => ({ ...m, [botId]: line })), []);
  const setNotice = useCallback((botId: string, line: string) => setNotices(m => ({ ...m, [botId]: line })), []);

  const onScreen = useCallback((botId: string) => conversationsNow.current[botId]?.id ?? null, []);

  /** Puts a record on screen and leaves `shownId` alone, which may be ahead of it. */
  const put = useCallback((botId: string, record: Conversation | null) => {
    conversationsNow.current = { ...conversationsNow.current, [botId]: record };
    setConversations(conversationsNow.current);
    writeCache(`conversation.${botId}`, record);
  }, []);

  const show = useCallback((botId: string, record: Conversation | null) => {
    shownId.current[botId] = record?.id ?? null;
    put(botId, record);
  }, [put]);

  /** Reads a bot's list. One that lands after a list asked for later is answered but not kept. */
  const readList = useCallback(async (botId: string): Promise<BotConversations | null> => {
    const n = ++listReads.current.begun;
    const list = await load(c => c.request<BotConversations | null>('GET', `/bots/${encodeURIComponent(botId)}/conversations`));
    const { kept } = listReads.current;
    if (list && Array.isArray(list.conversations) && n > (kept[botId] ?? 0)) {
      kept[botId] = n;
      setLists(m => ({ ...m, [botId]: list }));
    }
    return list;
  }, [load]);

  const loadList = useCallback((botId: string) => readList(botId).then(() => {}, () => {}), [readList]);

  /** The one read a bot's queue runs. Calls that wait together share one read, so what it does is decided when it begins:
   *  it follows the computer's current conversation when any of them was `open`, else reads the shown one again. */
  const readConversation = useCallback(async (botId: string): Promise<Conversation | null> => {
    const landed = () => switched.current[botId] ?? 0;
    const asked = wantsCurrent.current.delete(botId);
    if ((asked || !shownId.current[botId]) && !switches.current.has(botId)) {
      const before = landed();
      const list = await readList(botId);
      // The owner's choice wins: a switch on its way will say what is shown, and one that landed during this read did
      // already, which this list may be too old to know.
      if (!switches.current.has(botId) && landed() === before) {
        shownId.current[botId] = list?.current ?? null;
        if (!list?.current) {
          show(botId, null);
          return null;
        }
      }
    }
    const id = shownId.current[botId];
    if (!id) return conversationsNow.current[botId] ?? null; // nothing shown yet, and a switch is on its way
    const before = landed();
    try {
      const record = await load(c => c.request<Conversation>('GET', `/conversations/${encodeURIComponent(id)}`));
      // Dropped when the owner has switched away since: it would put the old conversation back on screen. The count also
      // drops it after a switch away and back, whose answer is newer. The caller still gets what was read.
      if (keepsRead(record.id, shownId.current[botId]) && landed() === before) {
        // While a switch is on its way only the conversation on screen may be read anew: if the switch fails, that is the
        // one to keep.
        if (switches.current.has(botId) && record.id !== onScreen(botId)) shownId.current[botId] = onScreen(botId);
        else show(botId, record);
      }
      return record;
    } catch (e) {
      shownId.current[botId] = onScreen(botId); // the screen did not move, so neither does this
      throw e;
    }
  }, [load, onScreen, readList, show]);

  const queued = useCallback((botId: string) => {
    let queue = queues.current.get(botId);
    if (!queue) queues.current.set(botId, queue = oneAtATime<Conversation | null>());
    return queue(() => readConversation(botId));
  }, [readConversation]);

  const open = useCallback(async (botId: string): Promise<Conversation | null> => {
    const cached = await readCache<Conversation | null>(`conversation.${botId}`);
    if (cached && !(botId in conversationsNow.current)) {
      conversationsNow.current = { ...conversationsNow.current, [botId]: cached.value };
      setConversations(conversationsNow.current);
      // it is on screen even if the read below fails; an id already set is a newer read's
      if (shownId.current[botId] === undefined) shownId.current[botId] = cached.value?.id ?? null;
    }
    // the computer's current one is about to be the one the owner picked: reading it now could show the one before
    if (switches.current.has(botId)) return conversationsNow.current[botId] ?? null;
    wantsCurrent.current.add(botId);
    return queued(botId);
  }, [queued]);

  /** Reads the shown conversation again by its id. When it shares a queued read with an `open`, the answer is the
   *  computer's current conversation, which may be another: the caller must check the answered record's id. */
  const readShown = useCallback((botId: string) => (shownId.current[botId] ? queued(botId) : open(botId)), [queued, open]);

  const makeCurrent = useCallback(async (botId: string, conversationId: string | null): Promise<boolean> => {
    setError(botId, '');
    setNotice(botId, '');
    try {
      const path = `/bots/${encodeURIComponent(botId)}/conversations`;
      const record = conversationId
        ? await load(c => c.request<Conversation>('POST', `${path}/${encodeURIComponent(conversationId)}/current`, {}))
        : { id: (await load(c => c.request<ConversationBrief>('POST', path, {}))).id, owner: botId, title: '', exchanges: [] };
      switched.current[botId] = (switched.current[botId] ?? 0) + 1;
      show(botId, record);
      readList(botId).catch(() => {});
      return true;
    } catch {
      setError(botId, COULD_NOT_OPEN);
      return false;
    }
  }, [load, readList, setError, setNotice, show]);

  const switchTo = useCallback(async (botId: string, conversationId: string | null): Promise<boolean> => {
    // New pressed twice makes one conversation. The ref is asked, not `switching`: the second press can come before a redraw.
    if (conversationId === null && switches.current.has(botId)) return false;
    // a bot's switches go one after another, and after a send's, so the computer and the phone both end on the one asked
    // for last
    const before: Promise<unknown> = switches.current.get(botId) ?? sendMakes.current.get(botId) ?? Promise.resolve();
    const mine = before.then(() => makeCurrent(botId, conversationId));
    switches.current.set(botId, mine);
    setSwitching(new Set(switches.current.keys()));
    const did = await mine;
    if (switches.current.get(botId) === mine) {
      switches.current.delete(botId);
      setSwitching(new Set(switches.current.keys())); // another bot's may still be on its way
      if (!did) open(botId).catch(() => {}); // makes up for an `open` that was skipped or dropped for this switch
    }
    return did;
  }, [makeCurrent, open]);

  const openChat = useCallback((botId: string, conversationId?: string | null) => {
    // not waited for: the thread's own `open` does nothing while the switch is on its way
    if (conversationId) switchTo(botId, conversationId);
    router.push({ pathname: '/thread', params: { bot: botId } });
  }, [switchTo]);

  const loadRecent = useCallback(() => oneRecentRead(async () => {
    try {
      const r = await load(c => c.request<{ conversations: ConversationBrief[] }>('GET', `/conversations?limit=${RECENT_LIMIT}`));
      if (!Array.isArray(r?.conversations)) return;
      setRecent(r.conversations);
      writeCache('conversations.recent', r.conversations);
    } catch {
      // the connection bar already says the computer cannot be reached
    }
  }), [load, oneRecentRead]);

  useEffect(() => {
    readCache<ConversationBrief[]>('conversations.recent').then(c => { if (c) setRecent(now => (now.length ? now : c.value)); });
  }, []);

  // What a stream calls later. `signedOut` is made again on every render of the app's provider, and following and
  // syncing call each other: through a ref, neither makes `follow` (and so `syncSessions`) anew.
  const later = useRef<{ signedOut(): void; sync(): void }>({ signedOut: () => {}, sync: () => {} });

  /** Reads the conversation of a session that ended, by its id. One that is not on screen is answered but not kept; one
   *  that is has its new record there before this answers, so the session can leave the map. */
  const readEnded = useCallback(async (botId: string, conversationId: string): Promise<Conversation | null> => {
    // A switch on its way settles first, or a send's: only then is it known which conversation is shown, and one that is
    // shown is read after that answer, which may have been made before the reply was done. Neither rejects.
    await (switches.current.get(botId) ?? sendMakes.current.get(botId));
    if (!conversationId) return open(botId);
    // both: `shownId` is ahead of the screen while an `open` reads another, and goes back when that read fails
    if (conversationId === onScreen(botId) || conversationId === shownId.current[botId]) {
      const record = await readShown(botId).catch(() => null);
      const kept = record === conversationsNow.current[botId];
      if (record?.id === conversationId && (kept || onScreen(botId) !== conversationId)) return record;
      // else it failed, was dropped, or was shared with an `open` that moved on: read it directly
    }
    const before = conversationsNow.current[botId];
    const record = await load(c => c.request<Conversation>('GET', `/conversations/${encodeURIComponent(conversationId)}`));
    // Still on screen. When the screen changed during this read, what it has now was read later than the reply.
    if (record.id === onScreen(botId) && conversationsNow.current[botId] === before) put(botId, record);
    return record;
  }, [load, onScreen, open, put, readShown]);

  /** Takes a bot's LOST_TOUCH line away, when it is still about this session. */
  const clearLost = useCallback((botId: string, sessionId: string) => {
    if (lostTouch.current.get(botId) !== sessionId) return;
    lostTouch.current.delete(botId);
    setErrors(m => (m[botId] === LOST_TOUCH ? { ...m, [botId]: '' } : m));
  }, []);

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
    clearLost(botId, sessionId);

    const end = (reason: unknown) => {
      stream.stop();
      streams.current.delete(sessionId);
      const how = streamEnd(reason);
      // taken before the entry can leave the map; the sessions list may have filled it in since `r` was made
      const conversationId = runningNow.current[sessionId]?.conversationId ?? r.conversationId;
      const then = () => afterRead(how, { following: streams.current.has(sessionId), ended: ended.current.has(sessionId) });
      if (how.ended) ended.current.add(sessionId);
      if (how.finishNow) updateRunning(m => finish(m, sessionId)); // so a sync during the read below follows it again
      if (how.lost) {
        lostTouch.current.set(botId, sessionId);
        setError(botId, LOST_TOUCH);
      }
      // read its conversation again, which now holds the reply
      readEnded(botId, conversationId)
        .then(record => {
          if (!then().tell) return;
          const x = record?.exchanges.find(ex => ex.session_id === sessionId);
          if (!record || !x) return;
          // a switch on its way is about to take it off screen: a reading begun now would go on over the next one
          const shown = record.id === onScreen(botId) && !switches.current.has(botId);
          for (const fn of replyListeners.current) fn(botId, x.reply, x.outcome, sentHere.current.has(sessionId), shown);
        })
        .catch(() => {})
        .finally(() => {
          // the entry stays until the reply is read, so the thread never shows neither
          if (then().finish) updateRunning(m => finish(m, sessionId));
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
  }, [client, clearLost, onScreen, readEnded, refreshApprovals, setError, updateRunning]);

  const readSessions = useCallback(async (): Promise<SessionBrief[] | null> => {
    try {
      const known = botsNow.current.length ? botsNow.current : await loadBots();
      const lost = [...lostTouch.current]; // before the read: a list asked for earlier cannot say how these stand
      const list = await load(c => c.request<SessionBrief[]>('GET', '/sessions'));
      if (!Array.isArray(list)) return null;
      updateRunning(m => settle(m, list));
      const canShow = (id: string) => known.some(b => b.id === id && chattable(b));
      const found = toFollow(list, runningNow.current, canShow, ended.current);
      for (const s of found) follow(fromSession(s, Date.now()));
      // their messages are not in the conversations read before, which may not even be the current ones any more
      for (const botId of new Set(found.map(ownerOf))) open(botId).catch(() => {});
      // One that finished while out of touch is not followed again, so its reply is read here. The line stays until a
      // read has the reply; after one that failed or came before the reply was saved, the next list tries again.
      for (const [botId, sessionId] of lost) {
        if (!isOver(list, sessionId)) continue;
        readShown(botId).then(record => { if (hasSettled(record, sessionId)) clearLost(botId, sessionId); }, () => {});
      }
      return list;
    } catch {
      return null; // the connection bar already says the computer cannot be reached
    }
  }, [load, loadBots, clearLost, follow, open, readShown, updateRunning]);

  const syncSessions = useCallback(() => oneRead(readSessions), [oneRead, readSessions]);

  useEffect(() => {
    later.current = { signedOut, sync: syncSessions };
  }, [signedOut, syncSessions]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s === 'active') syncSessions(); });
    return () => sub.remove();
  }, [syncSessions]);

  /** Before a send: the desktop may have made another conversation current since the phone read it, so the shown one is
   *  made current again. The message, and any note ZenBot leaves of a hand-off, then lands in what is on screen. */
  const keepCurrent = useCallback(async (botId: string, shown: string) => {
    const landed = switched.current[botId] ?? 0;
    // a switch the owner asks for during this says what is shown and current; the task still names its conversation
    const overtaken = () => switches.current.has(botId) || (switched.current[botId] ?? 0) !== landed;
    // a failed read does not fail the send: the task names its conversation anyway
    const list = await readList(botId).catch(() => null);
    if (overtaken()) return;
    if (!mustMakeCurrent(shown, list)) {
      // an `open` on its way to another conversation is dropped, as below: the message goes to the one on screen
      if (shownId.current[botId] !== shown) {
        switched.current[botId] = landed + 1;
        shownId.current[botId] = shown;
      }
      return;
    }
    const post = load(c => c.request<Conversation>('POST', `/bots/${encodeURIComponent(botId)}/conversations/${encodeURIComponent(shown)}/current`, {}));
    sendMakes.current.set(botId, post.then(() => {}, () => {})); // a switch asked for now waits for it
    const record = await post.finally(() => { sendMakes.current.delete(botId); });
    if (overtaken()) return;
    // Counted as a switch: an `open` that read the list before this must not move the thread to the desktop's choice.
    switched.current[botId] = landed + 1;
    show(botId, record);
    readShown(botId).catch(() => {}); // a reply may have finished since that answer was made, and its read been dropped
    setLists(m => (m[botId] ? { ...m, [botId]: { ...m[botId], current: shown } } : list ? { ...m, [botId]: { ...list, current: shown } } : m));
  }, [load, readList, readShown, show]);

  /** `shown` is the conversation the message was written in, or null when none was shown. */
  const startTask = useCallback(async (
    botId: string, task: string, shown: string | null, uploads: string[], { answersTo, uploads: asked = [], fileNames, onTaken }: SendOptions,
  ) => {
    const body = {
      task, ...(shown ? { conversation_id: shown } : {}), ...(answersTo ? { answers_to: answersTo } : {}), ...(uploads.length ? { uploads } : {}),
    };
    const r = await load(c => c.request<{ session_id: string }>('POST', `/bots/${encodeURIComponent(botId)}/tasks`, body, limitFor(uploads)));
    onTaken?.();
    sentHere.current.add(r.session_id);
    const names = uploads.length ? fileNames?.filter((_, i) => uploads.includes(asked[i])) : undefined; // of the files that went
    follow(started(r.session_id, botId, shown ?? '', task, Date.now(), names));
    // shows the user's message, pending, at once
    if (shown) {
      readShown(botId).catch(() => {});
    } else {
      open(botId).catch(() => {});
      syncSessions(); // the list says which conversation the computer put it in
    }
  }, [load, follow, open, readShown, syncSessions]);

  const send = useCallback(async (botId: string, text: string, opts: SendOptions = {}) => {
    const task = text.trim();
    // asked again after each wait: the owner may have removed a file meanwhile
    const ids = () => (opts.still ? opts.still() : opts.uploads ?? []);
    if ((!task && !ids().length) || sending) return;
    setError(botId, '');
    setNotice(botId, '');
    setSending(botId);
    // Taken once: the message goes where it was written, whatever is opened meanwhile. The screen comes first, as `shownId`
    // is ahead of it while an `open` reads another.
    const shown = onScreen(botId) ?? shownId.current[botId] ?? null;
    try {
      if (shown) await keepCurrent(botId, shown);
      // a message to ZenBot is routed first, unless it answers ZenBot's own question form or is only files: routing
      // goes by the words
      if (task && botId === ASSISTANT_ID && !opts.answersTo) {
        const uploads = ids();
        const routed = await load(c => c.request<{ outcome: string; room_id?: string; bot_id?: string; conversation_id?: string }>(
          'POST', '/orchestrate', { text: task, new_topic: !!opts.newTopic, ...(uploads.length ? { uploads } : {}) }, limitFor(uploads)));
        if (routed.outcome === 'room') {
          opts.onTaken?.(); // the files went to the room with it
          // the message is taken: a failed read here must not say it was not sent
          await open(botId).catch(() => {});
          // the room the message went to opens, as on the desktop; the thread keeps a line saying where it went
          if (routed.room_id) router.push({ pathname: '/rooms/[id]', params: { id: routed.room_id } });
          else setNotice(botId, 'ZenBot handed this to a room. Find it under Chat › Rooms.');
          return;
        }
        if (routed.outcome === 'studio' && routed.bot_id) {
          // a design starts in the design bot's own conversation, as on the desktop; the studio stays on the computer
          const files = ids();
          await load(c => c.request('POST', `/bots/${encodeURIComponent(routed.bot_id!)}/tasks`,
            { task, conversation_id: routed.conversation_id, ...(files.length ? { uploads: files } : {}) }, limitFor(files)));
          opts.onTaken?.();
          setNotice(botId, 'ZenBot handed this to the design studio. Open it on your computer to see the design.');
          await open(botId).catch(() => {}); // taken, as above
          return;
        }
      }
      const uploads = ids();
      if (!task && !uploads.length) return; // it was only files, and they were all removed meanwhile
      await startTask(botId, task, shown, uploads, opts);
    } catch (e) {
      setError(botId, e instanceof HttpError ? e.detail || e.message : e instanceof Unreachable ? "Can't reach ZenBot. The message was not sent." : String(e));
      throw e;
    } finally {
      setSending(null);
    }
  }, [sending, load, onScreen, open, keepCurrent, setError, setNotice, startTask]);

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

  const clearError = useCallback((botId: string) => setError(botId, ''), [setError]);

  const onReplyFinished = useCallback((fn: ReplyListener) => {
    const set = replyListeners.current;
    set.add(fn);
    return () => { set.delete(fn); };
  }, []);

  return (
    <Ctx.Provider value={{
      bots, conversations, lists, recent, isSwitching: botId => switching.has(botId), running, sending,
      loadBots, open, loadList, switchTo, openChat, loadRecent, send, syncSessions, stop, resume, retry, wrapUp,
      errorFor: botId => errors[botId] ?? '', noticeFor: botId => notices[botId] ?? '', clearError, onReplyFinished,
    }}>
      {children}
    </Ctx.Provider>
  );
}
