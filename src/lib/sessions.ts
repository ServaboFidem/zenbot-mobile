// The sessions the phone follows: the ones it started, and the ones found running on the computer (GET /sessions).
// Pure, so it tests without a phone. A function that changes nothing returns the map it was given.

import { emptyLive, fold, type Live } from './chat';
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
  text: string;
  live: Live;
  startedAt: number;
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
    text: s.task,
    live: s.state === 'paused' ? { ...live, paused: pauseOf(s) } : live,
    startedAt: Number.isNaN(created) ? now : created,
  };
}

export function started(sessionId: string, botId: string, text: string, now: number): Running {
  return { sessionId, botId, text, live: emptyLive(), startedAt: now };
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
 *  supervisor halted it. Setting a pause drops the half-written words, as the event does. A session the list does not
 *  name is left alone. */
export function settle(map: RunMap, sessions: SessionBrief[]): RunMap {
  return sessions.reduce((next, s) => {
    const r = next[s.id];
    if (!r) return next;
    const paused = s.state === 'paused' ? pauseOf(s) : null;
    if (r.live.paused?.reason === paused?.reason && r.live.paused?.halted === paused?.halted) return next;
    return withLive(next, r, { ...r.live, paused, stream: paused ? '' : r.live.stream });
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

const newestFirst = (map: RunMap) => Object.values(map).sort((a, b) => b.startedAt - a.startedAt);

export function runningFor(map: RunMap, botId: string): Running | null {
  return newestFirst(map).find(r => r.botId === botId) ?? null;
}

export function pauseActions(live: Live): { key: PauseAction; label: string; primary: boolean }[] {
  if (!live.paused) return [];
  return live.paused.halted
    ? [{ key: 'resume', label: 'Keep trying', primary: false }, { key: 'wrapUp', label: 'Give me your best answer', primary: true }]
    : [{ key: 'retry', label: 'Try again', primary: true }, { key: 'stop', label: 'Stop', primary: false }];
}

/** The one line over the tabs while anything runs, and the chat a tap on it opens. */
export function strip(map: RunMap, nameOf: (botId: string) => string): { line: string; botId: string } | null {
  const all = newestFirst(map);
  if (!all.length) return null;
  const waiting = all.find(r => r.live.approvalId);
  const { botId } = waiting ?? all.find(r => r.live.paused) ?? all[0];
  if (waiting) return { line: 'Waiting on your approval', botId };
  if (all.every(r => r.live.paused)) return { line: 'Paused', botId };
  const bots = new Set(all.map(r => r.botId)).size;
  return { line: bots === 1 ? `${nameOf(botId)} is replying` : `${bots} bots are working`, botId };
}
