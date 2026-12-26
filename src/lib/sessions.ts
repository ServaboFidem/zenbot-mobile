// The sessions the phone follows: the ones it started, and the ones found running on the computer (GET /sessions).
// Pure, so it tests without a phone. A function that changes nothing returns the map it was given.

import { emptyLive, fold, type Conversation, type Live } from './chat';
import { HttpError } from './http';
import type { LedgerEvent } from './sse';

/** A session as GET /sessions lists it. */
export interface SessionBrief {
  id: string;
  bot_id: string;
  task: string;
  state: string;
  steps: number;
  pause_reason?: string | null;
  halted?: boolean;
  room_id?: string | null;
  conversation_id?: string | null;
  conversation_owner?: string | null;
  created_at?: string;
}

export interface Running {
  sessionId: string;
  botId: string;
  /** Empty while the computer has not said which. */
  conversationId: string;
  text: string;
  live: Live;
  startedAt: number;
  /** The names of the files sent with it: known only for a message sent from here, as the list does not give them. */
  files?: string[];
}

export type RunMap = Record<string, Running>;
export type PauseAction = 'resume' | 'wrapUp' | 'retry' | 'stop';

export const ACTIVE: ReadonlySet<string> = new Set(['running', 'waiting_approval', 'paused']);
export const STILL_DOWN = "Still can't reach the model. Try again in a moment.";
export const NOT_PAUSED = 'This task is no longer paused.';

/** The chat a session belongs to: a helper's task shows in the chat of the bot that asked for it. */
export const ownerOf = (s: SessionBrief) => s.conversation_owner || s.bot_id;

const pauseOf = (s: SessionBrief) => ({ reason: s.pause_reason ?? '', halted: !!s.halted });

/** The listed sessions to start following. Room turns and tasks with no chat have nowhere to show. */
export function toFollow(sessions: SessionBrief[], map: RunMap, canShow: (botId: string) => boolean, ended: ReadonlySet<string>): SessionBrief[] {
  return sessions.filter(s => ACTIVE.has(s.state) && !s.room_id && !!s.conversation_id && canShow(ownerOf(s)) && !map[s.id] && !ended.has(s.id));
}

export function fromSession(s: SessionBrief, now: number): Running {
  const created = Date.parse(s.created_at ?? '');
  const live = emptyLive();
  return {
    sessionId: s.id,
    botId: ownerOf(s),
    conversationId: s.conversation_id ?? '',
    text: s.task,
    live: s.state === 'paused' ? { ...live, paused: pauseOf(s) } : live,
    startedAt: Number.isNaN(created) ? now : created,
  };
}

export function started(sessionId: string, botId: string, conversationId: string, text: string, now: number, files?: string[]): Running {
  return { sessionId, botId, conversationId, text, live: emptyLive(), startedAt: now, files };
}

export function begin(map: RunMap, r: Running): RunMap {
  return map[r.sessionId] ? map : { ...map, [r.sessionId]: r };
}

const withLive = (map: RunMap, r: Running, live: Live): RunMap => (live === r.live ? map : { ...map, [r.sessionId]: { ...r, live } });

export function apply(map: RunMap, sessionId: string, events: LedgerEvent[]): RunMap {
  const r = map[sessionId];
  return r ? withLive(map, r, events.reduce(fold, r.live)) : map;
}

/** Whether the computer's approvals are worth reading again after these events: they asked for one, and the session waits
 *  still. A replay brings each request together with its decision. */
export const waitsAnew = (map: RunMap, sessionId: string, events: LedgerEvent[]) =>
  !!map[sessionId]?.live.approvalId && events.some(e => e.kind === 'approval_request');

/** The list settles whether a followed session is paused, both ways: a pause's event does not say whether the
 *  supervisor halted it. Setting a pause drops the half-written words, as the event does. It also places a session
 *  whose conversation was not known. A session the list does not name is left alone. */
export function settle(map: RunMap, sessions: SessionBrief[]): RunMap {
  return sessions.reduce((next, s) => {
    const r = next[s.id];
    if (!r) return next;
    const paused = s.state === 'paused' ? pauseOf(s) : null;
    const same = r.live.paused?.reason === paused?.reason && r.live.paused?.halted === paused?.halted;
    const conversationId = r.conversationId || s.conversation_id || '';
    if (same && conversationId === r.conversationId) return next;
    const live = same ? r.live : { ...r.live, paused, stream: paused ? '' : r.live.stream };
    return { ...next, [r.sessionId]: { ...r, conversationId, live } };
  }, map);
}

/** Runs reads one at a time, so an older answer never lands after a newer one. A call made while a read is in flight
 *  gets the answer of one more read, begun when that one finishes and shared by every such call. */
export function oneAtATime<T>(): (read: () => Promise<T>) => Promise<T> {
  let current: Promise<T> | null = null;
  let next: Promise<T> | null = null;
  return read => {
    if (next) return next;
    const start = () => {
      next = null;
      current = read().finally(() => { current = null; });
      return current;
    };
    if (!current) return start();
    next = current.then(start, start);
    return next;
  };
}

export function finish(map: RunMap, sessionId: string): RunMap {
  if (!map[sessionId]) return map;
  const next = { ...map };
  delete next[sessionId];
  return next;
}

/** What a stream's stopping means for its session. */
export interface StreamEnd {
  /** The computer went out of reach. That is not over: a later read of the list may follow the session again. */
  lost: boolean;
  /** Whether it leaves the map at once, not after its conversation is read. */
  finishNow: boolean;
  /** Whether it is over, so a list read before now must not bring it back. */
  ended: boolean;
}

/** `reason` is an `error` event's; an `end` event has none. */
export function streamEnd(reason: unknown): StreamEnd {
  const lost = reason === 'unreachable';
  return { lost, finishNow: lost, ended: !lost };
}

/** Once the conversation is read after a stream's end: whether to tell the reply listeners, and whether the session
 *  leaves the map. `now` is how the session stands by then: followed by a newer stream, or ended. */
export function afterRead(end: StreamEnd, now: { following: boolean; ended: boolean }): { tell: boolean; finish: boolean } {
  return {
    tell: !end.lost || (!now.following && !now.ended), // a lost one followed again: that stream tells when it ends
    finish: !end.finishNow && !now.following, // a newer stream's entry is not this one's to remove
  };
}

/** Whether a session the phone lost touch with has finished since, by a list asked for after that. The computer may have
 *  forgotten one that is over, so one the list does not name is over too. */
export const isOver = (sessions: SessionBrief[], sessionId: string) =>
  !sessions.some(s => s.id === sessionId && ACTIVE.has(s.state));

/** Whether the conversation, read after `isOver`, needs no other read for that session. The computer lists a session as
 *  done some seconds before it saves the reply, and its exchange is pending until then. */
export const hasSettled = (record: Pick<Conversation, 'exchanges'> | null, sessionId: string) =>
  !!record && !record.exchanges.some(x => x.session_id === sessionId && x.outcome === 'pending');

const newestFirst = (map: RunMap) => Object.values(map).sort((a, b) => b.startedAt - a.startedAt);

/** A bot's followed sessions in a conversation, newest first. One whose conversation is not known yet counts; with no
 *  conversation given, every one of the bot's does. */
export function sessionsIn(map: RunMap, botId: string, conversationId: string | null): Running[] {
  return newestFirst(map).filter(r => r.botId === botId && (!conversationId || !r.conversationId || r.conversationId === conversationId));
}

/** The newest of `sessionsIn`. */
export function runningIn(map: RunMap, botId: string, conversationId: string | null): Running | null {
  return sessionsIn(map, botId, conversationId)[0] ?? null;
}

/** A bot's followed sessions known to be in another conversation, newest first. */
export function elsewhere(map: RunMap, botId: string, conversationId: string | null): Running[] {
  if (!conversationId) return [];
  return newestFirst(map).filter(r => r.botId === botId && !!r.conversationId && r.conversationId !== conversationId);
}

/** What the newest followed session known to be in this conversation is doing, in `statusOf`'s words; '' when none. */
export function conversationStatus(map: RunMap, botId: string, conversationId: string): string {
  const r = newestFirst(map).find(x => x.botId === botId && x.conversationId === conversationId);
  return r ? statusOf(r.live) : '';
}

export function pauseActions(live: Live): { key: PauseAction; label: string; primary: boolean }[] {
  if (!live.paused || live.paused.halted === null) return [];
  return live.paused.halted
    ? [{ key: 'resume', label: 'Keep trying', primary: false }, { key: 'wrapUp', label: 'Give me your best answer', primary: true }]
    : [{ key: 'retry', label: 'Try again', primary: true }, { key: 'stop', label: 'Stop', primary: false }];
}

/** Why the computer did not do what a button asked: its own sentence, except that a 409 from resume or retry is not
 *  worded for the owner. */
export function actionFailure(e: unknown, action: PauseAction): string {
  if (!(e instanceof HttpError)) return "Can't reach ZenBot.";
  if (e.status === 409 && (action === 'resume' || action === 'retry')) return NOT_PAUSED;
  return e.detail || e.message;
}

/** Why an action on a session was refused. */
export interface SessionRefusal { sessionId: string; line: string }

export const refusalFor = (r: SessionRefusal | null, sessionId: string) => (r?.sessionId === sessionId ? r.line : '');

const WAITING = 'Waiting on your approval';
const PAUSED = 'Paused';

/** What a session is doing, in words. An approval comes before a pause, as in `strip`. */
export const statusOf = (live: Live) => (live.approvalId ? WAITING : live.paused ? PAUSED : 'Replying…');

/** The one line over the tabs while anything runs, and the chat a tap on it opens. */
export function strip(map: RunMap, nameOf: (botId: string) => string): { line: string; botId: string; conversationId: string } | null {
  const all = newestFirst(map);
  if (!all.length) return null;
  const waiting = all.find(r => r.live.approvalId);
  const { botId, conversationId } = waiting ?? all.find(r => r.live.paused) ?? all[0];
  if (waiting) return { line: WAITING, botId, conversationId };
  if (all.every(r => r.live.paused)) return { line: PAUSED, botId, conversationId };
  const bots = new Set(all.map(r => r.botId)).size;
  return { line: bots === 1 ? `${nameOf(botId)} is replying` : `${bots} bots are working`, botId, conversationId };
}
