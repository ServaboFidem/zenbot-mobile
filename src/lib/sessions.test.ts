import { emptyLive } from './chat';
import { apply, begin, finish, fromSession, ownerOf, pauseActions, runningFor, settle, started, strip, toFollow, type SessionBrief } from './sessions';

const s = (over: Partial<SessionBrief>): SessionBrief => ({ id: 's1', bot_id: 'researcher', task: 'Find it', state: 'running', steps: 0, conversation_id: 'c1', ...over });
const name = (id: string) => ({ 'personal-assistant': 'ZenBot', researcher: 'Researcher', writer: 'Writer' }[id] ?? id);
const any = () => true;
const none = new Set<string>();

describe('what to follow', () => {
  it('follows active one-to-one sessions it does not follow yet', () => {
    const map = begin({}, started('s1', 'researcher', 'Find it', 1));
    const list = [s({}), s({ id: 's2' }), s({ id: 's3', state: 'done' }), s({ id: 's4', room_id: 'r1' }), s({ id: 's5', state: 'paused' }), s({ id: 's6', state: 'waiting_approval' })];
    expect(toFollow(list, map, any, none).map(x => x.id)).toEqual(['s2', 's5', 's6']);
  });
  it('leaves a task with no chat on the phone', () => {
    const list = [s({ id: 'routine', conversation_id: '' }), s({ id: 'nochat', conversation_id: null }), s({ id: 'studio', bot_id: 'designer' }),
      s({ id: 'helper', bot_id: 'designer', conversation_owner: 'personal-assistant' })];
    expect(toFollow(list, {}, id => id !== 'designer', none).map(x => x.id)).toEqual(['helper']);
  });
  it('leaves a session that ended while the list was on its way', () => {
    expect(toFollow([s({})], {}, any, new Set(['s1']))).toEqual([]);
  });
  it("shows a helper's task in the chat that owns it", () => {
    expect(ownerOf(s({ conversation_owner: 'personal-assistant' }))).toBe('personal-assistant');
    expect(ownerOf(s({ conversation_owner: null }))).toBe('researcher');
  });
  it('reads a session found on the computer', () => {
    const r = fromSession(s({ state: 'paused', pause_reason: 'Going in circles.', halted: true, conversation_owner: 'personal-assistant', created_at: '2026-12-25T10:00:00Z' }), 5);
    expect(r).toMatchObject({ sessionId: 's1', botId: 'personal-assistant', text: 'Find it', startedHere: false, startedAt: Date.parse('2026-12-25T10:00:00Z') });
    expect(r.live.paused).toEqual({ reason: 'Going in circles.', halted: true });
    expect(fromSession(s({}), 5)).toMatchObject({ startedAt: 5, live: { paused: null } });
  });
});

describe('the map', () => {
  it('never replaces a session it already follows', () => {
    const map = begin({}, started('s1', 'researcher', 'a', 1));
    expect(begin(map, started('s1', 'researcher', 'b', 2))).toBe(map);
  });
  it('folds events into one session and leaves the rest', () => {
    let map = begin(begin({}, started('s1', 'researcher', 'a', 1)), started('s2', 'writer', 'b', 2));
    map = apply(map, 's1', [{ kind: 'token', text: 'Hi' }, { kind: 'token', text: '!' }]);
    expect(map.s1.live.stream).toBe('Hi!');
    expect(map.s2.live).toEqual(emptyLive());
  });
  it('does not bring back a session that ended', () => {
    const map = finish(begin({}, started('s1', 'researcher', 'a', 1)), 's1');
    expect(map).toEqual({});
    expect(apply(map, 's1', [{ kind: 'token', text: 'late' }])).toBe(map);
    expect(settle(map, [s({ state: 'paused', halted: true })])).toBe(map);
  });
  it("takes a pause's reason and halted from the list, and only a pause", () => {
    let map = apply(begin({}, started('s1', 'researcher', 'a', 1)), 's1', [{ kind: 'pause', data: { reason: 'x' } }]);
    map = settle(map, [s({ state: 'paused', pause_reason: 'Going in circles.', halted: true })]);
    expect(map.s1.live.paused).toEqual({ reason: 'Going in circles.', halted: true });
    expect(settle(map, [s({ state: 'running' })])).toBe(map);   // the resume event clears a pause, not the list
  });
  it("answers a bot's newest session", () => {
    const map = begin(begin({}, started('s1', 'researcher', 'a', 1)), fromSession(s({ id: 's2', created_at: '2026-12-25T10:00:00Z' }), 2));
    expect(runningFor(map, 'researcher')?.sessionId).toBe('s2');
    expect(runningFor(map, 'writer')).toBeNull();
  });
});

describe('a pause offers', () => {
  const paused = (halted: boolean) => ({ ...emptyLive(), paused: { reason: 'x', halted } });
  it('keep trying or the best answer when the supervisor halted it', () => {
    expect(pauseActions(paused(true))).toEqual([
      { key: 'resume', label: 'Keep trying', primary: false },
      { key: 'wrapUp', label: 'Give me your best answer', primary: true },
    ]);
  });
  it('try again or stop otherwise, and nothing when not paused', () => {
    expect(pauseActions(paused(false))).toEqual([
      { key: 'retry', label: 'Try again', primary: true },
      { key: 'stop', label: 'Stop', primary: false },
    ]);
    expect(pauseActions(emptyLive())).toEqual([]);
  });
});

describe('the working strip', () => {
  const one = begin({}, started('s1', 'researcher', 'a', 1));
  it('is absent with nothing running', () => { expect(strip({}, name)).toBeNull(); });
  it('names the one bot replying', () => {
    expect(strip(one, name)).toEqual({ line: 'Researcher is replying', botId: 'researcher' });
  });
  it('counts bots, not sessions, and opens the newest', () => {
    const two = begin(one, started('s2', 'writer', 'b', 2));
    expect(strip(two, name)).toEqual({ line: '2 bots are working', botId: 'writer' });
    expect(strip(begin(one, started('s3', 'researcher', 'c', 3)), name)?.line).toBe('Researcher is replying');
  });
  it('puts an approval first, then a pause', () => {
    let map = begin(one, started('s2', 'writer', 'b', 2));
    map = apply(map, 's1', [{ kind: 'pause', data: { reason: 'x' } }]);
    expect(strip(map, name)).toEqual({ line: '2 bots are working', botId: 'researcher' });
    map = apply(map, 's2', [{ kind: 'approval_request', data: { approval_id: 'a1', title: 't' } }]);
    expect(strip(map, name)).toEqual({ line: 'Waiting on your approval', botId: 'writer' });
  });
  it('says Paused when every session is paused', () => {
    expect(strip(apply(one, 's1', [{ kind: 'pause', data: { reason: 'x' } }]), name)).toEqual({ line: 'Paused', botId: 'researcher' });
  });
});
