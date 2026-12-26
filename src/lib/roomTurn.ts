// The live view of one turn in a room: its session's events, folded as a chat reply's are. Pure, so it tests without a
// phone. A function that changes nothing returns the state it was given.

import { emptyLive, fold, type Live } from './chat';
import type { LedgerEvent } from './sse';

export interface TurnState { session: string; live: Live }

export const startTurn = (session: string): TurnState => ({ session, live: emptyLive() });

export function turnEvent(state: TurnState, session: string, e: LedgerEvent): TurnState {
  return session === state.session ? { session, live: fold(state.live, e) } : state;
}

/** What GET /sessions says of the pause: whether the supervisor halted it, which the event does not. */
export function withHalted(state: TurnState, session: string, halted: boolean): TurnState {
  const { paused } = state.live;
  return session === state.session && paused ? { session, live: { ...state.live, paused: { ...paused, halted } } } : state;
}
