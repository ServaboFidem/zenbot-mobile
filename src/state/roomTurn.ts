// Follows the session of the turn a room's bot is taking, for as long as the screen asks for it. What its events make
// of the live view is decided in src/lib/roomTurn.ts and src/lib/chat.ts.

import { useEffect, useRef, useState } from 'react';
import { fetch as streamFetch } from 'expo/fetch';

import type { Acted } from '@/components/LiveView';
import type { Live } from '@/lib/chat';
import { haltedUnknown, startTurn, streamState, turnEvent, withHalted, type TurnState } from '@/lib/roomTurn';
import { actionFailure, oneAtATime, STILL_DOWN, type PauseAction, type SessionBrief } from '@/lib/sessions';
import { followSession, type LedgerEvent } from '@/lib/sse';
import { useApp } from './app';

const HALTED_AGAIN_MS = 3000;
const REOPEN_MS = 5000;

/** `session` is '' while no turn is being taken. `onEnd` is called when the turn's stream is over: the turn ended, or
 *  the computer refused it. A stream lost on the way is opened again. */
export function useRoomTurn(session: string, onEnd: () => void): { live: Live | null; act(key: PauseAction): Promise<Acted> } {
  const { client, load, signedOut, refreshApprovals } = useApp();
  const [state, setState] = useState<TurnState | null>(null);
  // made anew on any render: through a ref, neither opens the stream again
  const later = useRef({ onEnd, signedOut });
  useEffect(() => { later.current = { onEnd, signedOut }; });

  useEffect(() => {
    if (!session || !client) return;
    let turn = startTurn(session); // this effect's own: it never folds onto another session's
    let held: LedgerEvent[] = [];
    let frame: number | null = null;
    let over = false;
    let stop = () => {};
    let reopen: ReturnType<typeof setTimeout> | undefined;
    let ask: ReturnType<typeof setTimeout> | undefined;
    const reads = oneAtATime<void>(); // so an older list never lands after a newer one

    const drop = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      held = [];
    };
    const readHalted = () => reads(async () => {
      try {
        const list = await load(c => c.request<SessionBrief[]>('GET', '/sessions'));
        const row = Array.isArray(list) ? list.find(s => s.id === session) : undefined;
        if (over || row?.state !== 'paused') return;
        const next = withHalted(turn, session, !!row.halted);
        if (next === turn) return;
        turn = next;
        setState(turn);
      } catch {
        // `halted` stays as it is: it is asked again
      }
    });
    /** Asks again later, for as long as the pause is not known. */
    const askAgain = () => {
      if (ask !== undefined || !haltedUnknown(turn.live)) return;
      ask = setTimeout(() => {
        ask = undefined;
        if (!haltedUnknown(turn.live)) return;
        void readHalted();
        askAgain();
      }, HALTED_AGAIN_MS);
    };
    const flush = () => {
      const events = held;
      drop();
      turn = events.reduce((s, e) => turnEvent(s, session, e), turn);
      setState(turn);
      askAgain();
      // still waiting: a replay brings each request together with its decision
      if (turn.live.approvalId && events.some(e => e.kind === 'approval_request')) refreshApprovals().catch(() => {});
    };
    const close = () => {
      over = true;
      stop();
      clearTimeout(reopen);
      clearTimeout(ask);
    };

    const open = () => {
      let first = true; // a stream opened again replays the turn, so its first event starts the view over
      stop = followSession(client, session, {
        fetch: streamFetch as any,
        onSignedOut: () => later.current.signedOut(),
        onEvent: e => {
          if (over) return;
          const stream = streamState(e);
          if (stream === 'lost') { // not over: the view stays as it is until the replay
            if (held.length) flush();
            reopen = setTimeout(open, REOPEN_MS);
            return;
          }
          if (first && stream === null) {
            first = false;
            turn = startTurn(session);
          }
          held.push(e);
          // an approval request waits for the frame too: in a replay its decision comes right behind it
          if (e.kind === 'token' || e.kind === 'approval_request') {
            frame ??= requestAnimationFrame(flush);
            return;
          }
          flush();
          if (e.kind === 'pause') void readHalted();
          if (stream === 'over') {
            close();
            later.current.onEnd();
          }
        },
      });
    };
    open();
    return () => {
      close();
      drop();
      setState(null);
    };
  }, [session, client, load, refreshApprovals]);

  const act = async (key: PauseAction): Promise<Acted> => {
    const path = `/sessions/${encodeURIComponent(session)}/${key === 'wrapUp' ? 'wrap-up' : key}`;
    try {
      const r = await load(c => c.request<{ resumed?: boolean }>('POST', path, {}));
      const ok = key !== 'retry' || !!r.resumed;
      return { ok, line: ok ? '' : STILL_DOWN };
    } catch (e) {
      return { ok: false, line: actionFailure(e, key) };
    }
  };

  return { live: session && state?.session === session ? state.live : null, act };
}
