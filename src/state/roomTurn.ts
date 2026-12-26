// Follows the session of the turn a room's bot is taking, for as long as the screen asks for it. What its events make
// of the live view is decided in src/lib/roomTurn.ts and src/lib/chat.ts.

import { useEffect, useRef, useState } from 'react';
import { fetch as streamFetch } from 'expo/fetch';

import type { Acted } from '@/components/LiveView';
import type { Live } from '@/lib/chat';
import { startTurn, turnEvent, withHalted, type TurnState } from '@/lib/roomTurn';
import { actionFailure, oneAtATime, streamEnd, STILL_DOWN, type PauseAction, type SessionBrief } from '@/lib/sessions';
import { followSession, type LedgerEvent } from '@/lib/sse';
import { useApp } from './app';

/** `session` is '' while no turn is being taken. `onEnd` is called when its stream is over: the turn ended, or it can
 *  no longer be followed. */
export function useRoomTurn(session: string, onEnd: () => void): { live: Live | null; act(key: PauseAction): Promise<Acted> } {
  const { client, load, signedOut } = useApp();
  const [state, setState] = useState<TurnState | null>(null);
  // made anew on any render: through a ref, neither opens the stream again
  const later = useRef({ onEnd, signedOut });
  useEffect(() => { later.current = { onEnd, signedOut }; });

  useEffect(() => {
    if (!session || !client) return;
    let turn = startTurn(session); // this stream's own: it replays from the start, so it never folds onto an older one
    let held: LedgerEvent[] = [];
    let frame: number | null = null;
    let over = false;
    const reads = oneAtATime<void>(); // so an older list never lands after a newer one

    const drop = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      held = [];
    };
    const flush = () => {
      turn = held.reduce((s, e) => turnEvent(s, session, e), turn);
      drop();
      setState(turn);
    };
    const readHalted = () => reads(async () => {
      try {
        const list = await load(c => c.request<SessionBrief[]>('GET', '/sessions'));
        const row = Array.isArray(list) ? list.find(s => s.id === session) : undefined;
        if (over || row?.state !== 'paused') return;
        turn = withHalted(turn, session, !!row.halted);
        setState(turn);
      } catch {
        // `halted` stays as it is
      }
    });

    const stop = followSession(client, session, {
      fetch: streamFetch as any,
      onSignedOut: () => later.current.signedOut(),
      onEvent: e => {
        if (over) return;
        held.push(e);
        if (e.kind === 'token') {
          frame ??= requestAnimationFrame(flush);
          return;
        }
        flush();
        if (e.kind === 'pause') void readHalted();
        if (e.kind === 'end' || (e.kind === 'error' && e.data?.reason)) {
          // out of reach is not over: as in the chat, nothing stays on screen for it
          if (streamEnd(e.data?.reason).lost) setState(null);
          later.current.onEnd();
        }
      },
    });
    return () => {
      over = true;
      stop();
      drop();
      setState(null);
    };
  }, [session, client, load]);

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
