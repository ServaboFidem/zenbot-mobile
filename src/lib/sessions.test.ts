import { emptyLive, type Exchange } from './chat';
import { HttpError, Unreachable } from './http';
import {
  actionFailure, afterRead, apply, begin, conversationStatus, elsewhere, finish, fromSession, hasSettled, isOver, NOT_PAUSED, oneAtATime, ownerOf, pauseActions, refusalFor,
  runningIn, sessionsIn, settle, started, statusOf, streamEnd, strip, toFollow, waitsAnew, type PauseAction, type SessionBrief,
} from './sessions';

const s = (over: Partial<SessionBrief>): SessionBrief => ({ id: 's1', bot_id: 'researcher', task: 'Find it', state: 'running', steps: 0, conversation_id: 'c1', ...over });
const name = (id: string) => ({ 'personal-assistant': 'ZenBot', researcher: 'Researcher', writer: 'Writer' }[id] ?? id);
const any = () => true;
const none = new Set<string>();
const runOf = (id: string, botId: string, conversationId: string, startedAt: number) => started(id, botId, conversationId, 'x', startedAt);

it('remembers the names of the files sent with a message started here', () => {
  expect(started('s', 'b', 'c', '', 1, ['a.pdf']).files).toEqual(['a.pdf']);
  expect(started('s', 'b', 'c', 'x', 1).files).toBeUndefined();
});

describe('what to follow', () => {
  it('follows active one-to-one sessions it does not follow yet', () => {
    const map = begin({}, started('s1', 'researcher', 'c1', 'Find it', 1));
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
    expect(r).toMatchObject({ sessionId: 's1', botId: 'personal-assistant', text: 'Find it', startedAt: Date.parse('2026-12-25T10:00:00Z') });
    expect(r.live.paused).toEqual({ reason: 'Going in circles.', halted: true });
    expect(fromSession(s({}), 5)).toMatchObject({ startedAt: 5, live: { paused: null } });
  });
});

describe('the map', () => {
  it('never replaces a session it already follows', () => {
    const map = begin({}, started('s1', 'researcher', 'c1', 'a', 1));
    expect(begin(map, started('s1', 'researcher', 'c1', 'b', 2))).toBe(map);
  });
  it('folds events into one session and leaves the rest', () => {
    let map = begin(begin({}, started('s1', 'researcher', 'c1', 'a', 1)), started('s2', 'writer', 'c1', 'b', 2));
    map = apply(map, 's1', [{ kind: 'token', text: 'Hi' }, { kind: 'token', text: '!' }]);
    expect(map.s1.live.stream).toBe('Hi!');
    expect(map.s2.live).toEqual(emptyLive());
  });
  it('does not bring back a session that ended', () => {
    const map = finish(begin({}, started('s1', 'researcher', 'c1', 'a', 1)), 's1');
    expect(map).toEqual({});
    expect(apply(map, 's1', [{ kind: 'token', text: 'late' }])).toBe(map);
    expect(settle(map, [s({ state: 'paused', halted: true })])).toBe(map);
  });
  it('takes a pause from the list, its reason and halted included', () => {
    let map = apply(begin({}, started('s1', 'researcher', 'c1', 'a', 1)), 's1', [{ kind: 'pause', data: { reason: 'x' } }]);
    map = settle(map, [s({ state: 'paused', pause_reason: 'Going in circles.', halted: true })]);
    expect(map.s1.live.paused).toEqual({ reason: 'Going in circles.', halted: true });
    expect(settle(map, [s({ state: 'paused', pause_reason: 'Going in circles.', halted: true })])).toBe(map);
  });
  it('drops the half-written words when the list says it is paused', () => {
    const map = apply(begin({}, started('s1', 'researcher', 'c1', 'a', 1)), 's1', [{ kind: 'token', text: 'half' }]);
    expect(settle(map, [s({ state: 'paused', pause_reason: 'x' })]).s1.live.stream).toBe('');
  });
  it('keeps the words being written when the list clears a pause', () => {
    const map = apply(begin({}, started('s1', 'researcher', 'c1', 'a', 1)), 's1', [{ kind: 'pause', data: { reason: 'x' } }, { kind: 'token', text: 'on' }]);
    expect(settle(map, [s({ state: 'running' })]).s1.live).toMatchObject({ paused: null, stream: 'on' });
  });
  it('clears a pause the list no longer shows', () => {
    const map = apply(begin({}, started('s1', 'researcher', 'c1', 'a', 1)), 's1', [{ kind: 'pause', data: { reason: 'x' } }]);
    const running = settle(map, [s({ state: 'running' })]);
    expect(running.s1.live.paused).toBeNull();
    expect(settle(running, [s({ state: 'running' })])).toBe(running);
    expect(settle(map, [s({ state: 'waiting_approval' })]).s1.live.paused).toBeNull();
  });
  it('leaves a session the list does not name', () => {
    const map = apply(begin({}, started('s1', 'researcher', 'c1', 'a', 1)), 's1', [{ kind: 'pause', data: { reason: 'x' } }]);
    expect(settle(map, [s({ id: 's2', state: 'running' })])).toBe(map);
    expect(settle(map, [])).toBe(map);
  });
});

describe("a conversation's sessions", () => {
  const map = { a: runOf('a', 'bot', 'c1', 1), b: runOf('b', 'bot', 'c2', 2), c: runOf('c', 'bot', '', 3), d: runOf('d', 'other', 'c1', 4) };
  it('finds the newest in the shown conversation, one not placed yet included', () => {
    expect(runningIn(map, 'bot', 'c1')?.sessionId).toBe('c');
    expect(runningIn({ a: map.a, b: map.b }, 'bot', 'c1')?.sessionId).toBe('a');
    expect(runningIn(map, 'bot', 'c9')?.sessionId).toBe('c');
    expect(runningIn({ a: map.a }, 'bot', 'c9')).toBeNull();
  });
  it("counts every one of the bot's when no conversation is shown", () => expect(runningIn(map, 'bot', null)?.sessionId).toBe('c'));
  it('lists every one that counts, newest first', () => {
    expect(sessionsIn(map, 'bot', 'c1').map(r => r.sessionId)).toEqual(['c', 'a']);
    expect(sessionsIn(map, 'bot', null).map(r => r.sessionId)).toEqual(['c', 'b', 'a']);
    expect(sessionsIn(map, 'nobody', null)).toEqual([]);
  });
  it('lists the ones known to be elsewhere, newest first', () => {
    expect(elsewhere(map, 'bot', 'c1').map(r => r.sessionId)).toEqual(['b']);
    expect(elsewhere(map, 'bot', 'c9').map(r => r.sessionId)).toEqual(['b', 'a']);
    expect(elsewhere(map, 'bot', null)).toEqual([]);
  });
  it("says what a conversation's session is doing", () => {
    expect(conversationStatus(map, 'bot', 'c2')).toBe('Replying…');
    expect(conversationStatus(map, 'bot', 'c9')).toBe('');
  });
  it("takes a session's conversation from the list", () => {
    expect(fromSession(s({}), 0).conversationId).toBe('c1');
    expect(fromSession(s({ conversation_id: null }), 0).conversationId).toBe('');
    expect(settle({ s1: runOf('s1', 'researcher', '', 1) }, [s({})]).s1.conversationId).toBe('c1');
  });
  it('leaves the map alone when the list changes nothing', () => {
    const placed = { s1: runOf('s1', 'researcher', 'c1', 1) };
    expect(settle(placed, [s({})])).toBe(placed);
  });
  it('keeps the words being written when the list only places a session', () => {
    const unplaced = apply({ s1: runOf('s1', 'researcher', '', 1) }, 's1', [{ kind: 'token', text: 'on' }]);
    expect(settle(unplaced, [s({})]).s1.live.stream).toBe('on');
  });
});

describe('asking for the approvals again', () => {
  const asks = (id: string) => ({ kind: 'approval_request', data: { approval_id: id, title: 't' } });
  const decided = (id: string) => ({ kind: 'approval_decision', data: { approval_id: id, decision: 'approved' } });
  const after = (events: Parameters<typeof apply>[2]) => waitsAnew(apply(begin({}, started('s1', 'researcher', 'c1', 'a', 1)), 's1', events), 's1', events);
  it('is worth it when the session waits on an approval these events asked for', () => {
    expect(after([asks('a1')])).toBe(true);
    expect(after([asks('a1'), decided('a1'), asks('a2')])).toBe(true);
  });
  it('is not for one decided since, as in a replay, nor when none was asked for', () => {
    expect(after([asks('a1'), decided('a1')])).toBe(false);
    expect(after([{ kind: 'token', text: 'x' }])).toBe(false);
    const waiting = apply(begin({}, started('s1', 'researcher', 'c1', 'a', 1)), 's1', [asks('a1')]);
    expect(waitsAnew(waiting, 's1', [{ kind: 'token', text: 'x' }])).toBe(false);
  });
  it('is not for a session no longer followed', () => {
    expect(waitsAnew({}, 's1', [asks('a1')])).toBe(false);
  });
});

describe("a stream's end", () => {
  const nothing = { following: false, ended: false };
  it('leaves the map at once when the computer is out of reach, and is not over', () => {
    expect(streamEnd('unreachable')).toEqual({ lost: true, finishNow: true, ended: false });
  });
  it('is over for any other reason, and stays until its reply is read', () => {
    for (const reason of [undefined, 'refused', 'signed_out']) expect(streamEnd(reason)).toEqual({ lost: false, finishNow: false, ended: true });
  });
  it('tells the listeners and leaves the map once a finished one is read', () => {
    expect(afterRead(streamEnd(undefined), { following: false, ended: true })).toEqual({ tell: true, finish: true });
  });
  it('tells the listeners of a lost one, unless it was followed again since', () => {
    expect(afterRead(streamEnd('unreachable'), nothing)).toEqual({ tell: true, finish: false });
    expect(afterRead(streamEnd('unreachable'), { following: true, ended: false })).toEqual({ tell: false, finish: false });
    expect(afterRead(streamEnd('unreachable'), { following: false, ended: true })).toEqual({ tell: false, finish: false });
  });
  it("leaves a newer stream's entry alone", () => {
    expect(afterRead(streamEnd(undefined), { following: true, ended: true })).toEqual({ tell: true, finish: false });
  });
});

describe('a session the phone lost touch with', () => {
  it('is over once the list has it in no active state, or not at all', () => {
    expect(isOver([s({ state: 'done' })], 's1')).toBe(true);
    expect(isOver([s({ id: 's2' })], 's1')).toBe(true);
    expect(isOver([], 's1')).toBe(true);
  });
  it('is not over while it runs, waits on an approval or is paused', () => {
    for (const state of ['running', 'waiting_approval', 'paused']) expect(isOver([s({ id: 's2', state: 'done' }), s({ state })], 's1')).toBe(false);
  });
  it('has settled once its exchange has ended, or when the conversation does not hold it', () => {
    const x = (session_id: string, outcome: string) => ({ session_id, outcome, user: 'x', reply: '' }) as Exchange;
    expect(hasSettled({ exchanges: [x('s1', 'done'), x('s2', 'pending')] }, 's1')).toBe(true);
    expect(hasSettled({ exchanges: [x('s2', 'pending')] }, 's1')).toBe(true);
    expect(hasSettled({ exchanges: [] }, 's1')).toBe(true);
  });
  it('has not settled while its exchange is pending, or when the conversation could not be read', () => {
    const pending = { session_id: 's1', outcome: 'pending', user: 'x', reply: '' } as Exchange;
    expect(hasSettled({ exchanges: [pending] }, 's1')).toBe(false);
    expect(hasSettled(null, 's1')).toBe(false);
  });
});

describe('reading one at a time', () => {
  it('runs one more read, shared, for every call made while one is in flight', async () => {
    const answers: ((v: string) => void)[] = [];
    const read = jest.fn(() => new Promise<string>(resolve => { answers.push(resolve); }));
    const run = oneAtATime<string>();
    const first = run(read);
    const second = run(read);
    const third = run(read);
    expect(read).toHaveBeenCalledTimes(1);
    answers[0]('old');
    expect(await first).toBe('old');
    await Promise.resolve();
    expect(read).toHaveBeenCalledTimes(2);
    const fourth = run(read); // asked while the second read is in flight: that needs a third
    answers[1]('new');
    expect(await Promise.all([second, third])).toEqual(['new', 'new']);
    await Promise.resolve();
    expect(read).toHaveBeenCalledTimes(3);
    answers[2]('newest');
    expect(await fourth).toBe('newest');
  });
  it('reads again after a read that failed', async () => {
    const run = oneAtATime<string>();
    const failed = run(async () => { throw new Error('down'); });
    const next = run(async () => 'ok');
    await expect(failed).rejects.toThrow('down');
    expect(await next).toBe('ok');
    expect(await run(async () => 'again')).toBe('again');
  });
});

describe('a pause offers', () => {
  const paused = (halted: boolean | null) => ({ ...emptyLive(), paused: { reason: 'x', halted } });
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
  it('no buttons until the halt is known', () => {
    expect(pauseActions(paused(null))).toEqual([]);
  });
});

describe('the status word', () => {
  const live = (kinds: { kind: string; data?: Record<string, unknown> }[]) => apply(begin({}, started('s1', 'researcher', 'c1', 'a', 1)), 's1', kinds).s1.live;
  const pause = { kind: 'pause', data: { reason: 'x' } };
  const approval = { kind: 'approval_request', data: { approval_id: 'a1', title: 't' } };
  it('puts an approval first, then a pause, as the strip does', () => {
    expect(statusOf(live([]))).toBe('Replying…');
    expect(statusOf(live([pause]))).toBe('Paused');
    expect(statusOf(live([approval]))).toBe('Waiting on your approval');
    expect(statusOf(live([pause, approval]))).toBe('Waiting on your approval');
  });
});

describe("a session's refusal", () => {
  it('shows only under its own session', () => {
    const r = { sessionId: 's1', line: 'No.' };
    expect([refusalFor(r, 's1'), refusalFor(r, 's2'), refusalFor(null, 's1')]).toEqual(['No.', '', '']);
  });
});

describe('the working strip', () => {
  const one = begin({}, started('s1', 'researcher', 'c1', 'a', 1));
  it('is absent with nothing running', () => { expect(strip({}, name)).toBeNull(); });
  it('names the one bot replying', () => {
    expect(strip(one, name)).toEqual({ line: 'Researcher is replying', botId: 'researcher', conversationId: 'c1' });
  });
  it('counts bots, not sessions, and opens the newest', () => {
    const two = begin(one, started('s2', 'writer', 'c1', 'b', 2));
    expect(strip(two, name)).toEqual({ line: '2 bots are working', botId: 'writer', conversationId: 'c1' });
    expect(strip(begin(one, started('s3', 'researcher', 'c1', 'c', 3)), name)?.line).toBe('Researcher is replying');
  });
  it('puts an approval first, then a pause', () => {
    let map = begin(one, started('s2', 'writer', 'c1', 'b', 2));
    map = apply(map, 's1', [{ kind: 'pause', data: { reason: 'x' } }]);
    expect(strip(map, name)).toEqual({ line: '2 bots are working', botId: 'researcher', conversationId: 'c1' });
    map = apply(map, 's2', [{ kind: 'approval_request', data: { approval_id: 'a1', title: 't' } }]);
    expect(strip(map, name)).toEqual({ line: 'Waiting on your approval', botId: 'writer', conversationId: 'c1' });
  });
  it('says Paused when every session is paused', () => {
    expect(strip(apply(one, 's1', [{ kind: 'pause', data: { reason: 'x' } }]), name)).toEqual({ line: 'Paused', botId: 'researcher', conversationId: 'c1' });
  });
});

describe('an action the computer did not take', () => {
  const says = (action: PauseAction, e: unknown) => actionFailure(e, action);
  it("shows the computer's sentence", () => {
    expect(says('stop', new HttpError(409, 'session is done'))).toBe('session is done');
    expect(says('wrapUp', new HttpError(409, 'This task is not halted.'))).toBe('This task is not halted.');
    expect(says('resume', new HttpError(404, 'no such session'))).toBe('no such session');
  });
  it('says the task is no longer paused for a 409 from resume or retry', () => {
    const e = new HttpError(409, 'session is running, not paused');
    expect([says('resume', e), says('retry', e)]).toEqual([NOT_PAUSED, NOT_PAUSED]);
  });
  it('says something for a refusal with no sentence', () => {
    expect(says('retry', new HttpError(500, ''))).toBe('HTTP 500');
  });
  it('says when the computer cannot be reached', () => {
    expect(says('retry', new Unreachable())).toBe("Can't reach ZenBot.");
  });
});
