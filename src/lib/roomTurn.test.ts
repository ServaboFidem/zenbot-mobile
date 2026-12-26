import { emptyLive, shownText } from './chat';
import { startTurn, turnEvent, withHalted, type TurnState } from './roomTurn';

const tokenEvent = (text: string) => ({ kind: 'token', text });
const paused = (session: string): TurnState =>
  turnEvent(startTurn(session), session, { id: '1', kind: 'pause', data: { reason: 'ProviderError: down' } });

describe('a room turn', () => {
  it('folds its own session events', () => {
    const s = turnEvent(turnEvent(startTurn('a'), 'a', tokenEvent('Hel')), 'a', tokenEvent('lo'));
    expect(shownText(s.live)).toBe('Hello');
  });

  it('ignores another session’s event', () => {
    const s = turnEvent(startTurn('a'), 'a', tokenEvent('Hel'));
    expect(turnEvent(s, 'b', tokenEvent('x'))).toBe(s);
  });

  it('starts clean', () => {
    expect(startTurn('b')).toEqual({ session: 'b', live: emptyLive() });
  });

  it('takes from the list whether its pause was a halt', () => {
    expect(withHalted(paused('a'), 'a', true).live.paused!.halted).toBe(true);
    expect(withHalted(paused('a'), 'a', false).live.paused!.halted).toBe(false);
  });

  it('leaves another session’s pause, and a turn not paused, as they are', () => {
    expect(withHalted(paused('a'), 'b', true)).toEqual(paused('a'));
    const s = startTurn('a');
    expect(withHalted(s, 'a', true)).toBe(s);
  });
});
