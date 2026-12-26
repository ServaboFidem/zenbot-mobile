import { emptyLive, shownText } from './chat';
import { haltedUnknown, quietPass, startTurn, streamState, turnEvent, withHalted, type TurnState } from './roomTurn';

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

describe('reading whether a pause was a halt', () => {
  it('goes on while the pause is there and not known', () => {
    expect(haltedUnknown(paused('a').live)).toBe(true);
  });

  it('stops once known, once the pause ends, and once the turn has ended', () => {
    expect(haltedUnknown(withHalted(paused('a'), 'a', false).live)).toBe(false);
    expect(haltedUnknown(turnEvent(paused('a'), 'a', { id: '2', kind: 'resume' }).live)).toBe(false);
    expect(haltedUnknown(turnEvent(paused('a'), 'a', { kind: 'end', state: 'stopped' }).live)).toBe(false);
    expect(haltedUnknown(startTurn('a').live)).toBe(false);
  });
});

describe('what an event says of its stream', () => {
  it('is lost when the computer is out of reach, which is not over', () => {
    expect(streamState({ kind: 'error', data: { reason: 'unreachable' } })).toBe('lost');
  });

  it('is over at the end, and at a refusal', () => {
    expect(streamState({ kind: 'end' })).toBe('over');
    expect(streamState({ kind: 'error', data: { reason: 'refused' } })).toBe('over');
    expect(streamState({ kind: 'error', data: { reason: 'signed_out' } })).toBe('over');
  });

  it('goes on at any other event, an error of the session among them', () => {
    expect(streamState(tokenEvent('x'))).toBeNull();
    expect(streamState({ id: '1', kind: 'error', data: { message: 'tool failed' } })).toBeNull();
  });
});

describe('the lead\'s PASS', () => {
  const said = (text: string) => turnEvent(startTurn('a'), 'a', tokenEvent(text)).live;

  it('is not shown when the lead says it', () => {
    for (const text of ['PASS', 'pass.', 'Pass !;']) expect(shownText(quietPass(said(text), 'zen', 'zen'))).toBe('');
  });

  it('leaves other words, and another bot\'s PASS, as they are', () => {
    for (const text of ['PASS the salt', 'Password']) expect(shownText(quietPass(said(text), 'zen', 'zen'))).toBe(text);
    const other = said('PASS');
    expect(quietPass(other, 'cw', 'zen')).toBe(other);
    expect(quietPass(other, '', '')).toBe(other);
  });
});
