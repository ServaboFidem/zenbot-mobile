// The live view of one turn in a room: its session's events, folded as a chat reply's are. Pure, so it tests without a
// phone. A function that changes nothing returns the state it was given.

import { emptyLive, fold, shownText, type Live } from './chat';
import { streamEnd } from './sessions';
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

/** Whether the list still has to be asked about the pause: without its answer the paused card has no buttons. A turn
 *  stopped while paused ends with no `resume`. */
export const haltedUnknown = (live: Live) => !live.ended && live.paused?.halted === null;

/** What an event says of the stream it came on: it is over, the computer went out of reach, or (null) it goes on. */
export function streamState(e: LedgerEvent): 'over' | 'lost' | null {
  if (e.kind === 'end') return 'over';
  if (e.kind !== 'error' || !e.data?.reason) return null;
  return streamEnd(e.data.reason).lost ? 'lost' : 'over';
}

/** A lead's review turn with nothing to add says exactly PASS, which the computer drops: it is not shown. */
export function quietPass(live: Live, speaker: string, lead: string): Live {
  if (!lead || speaker !== lead || !/^pass[\s.!,;:]*$/i.test(shownText(live))) return live;
  return { ...live, stream: '', text: '' };
}
