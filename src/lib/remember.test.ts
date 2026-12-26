import { HttpError, SignedOut, Unreachable } from './http';
import { canRemember, mayPress, REMEMBER_TIMEOUT_MS, REMEMBERED_TOAST, rememberBody, rememberFailure, rememberLabel } from './remember';

const x = (over: object = {}) => ({ outcome: 'done', reply: 'Tea at four.', session_id: 's1', ...over });

describe('canRemember', () => {
  it('is the desktop rule: a finished reply with text', () => {
    expect(canRemember(x(), false)).toBe(true);
    for (const outcome of ['cut_short', 'stopped', 'failed', 'interrupted', 'pending', 'routed']) expect(canRemember(x({ outcome }), false)).toBe(false);
    expect(canRemember(x({ reply: '' }), false)).toBe(false);
    expect(canRemember(x({ session_id: '' }), false)).toBe(false);
    expect(canRemember(x(), true)).toBe(false);
  });
});

describe('rememberBody', () => {
  it('is the desktop body', () => {
    expect(rememberBody(x())).toEqual({ text: 'Tea at four.', namespace: 'shared', tier: 'project', source: 'session:s1', entities: [] });
  });
});

describe('rememberFailure', () => {
  it('says a secret was refused in the phone words', () => {
    expect(rememberFailure(new HttpError(422, 'blocked at ingest: registered-secret'))).toBe('Not remembered: it looks like it holds a secret.');
  });
  it('shows any other sentence as it comes', () => {
    expect(rememberFailure(new HttpError(422, "unknown tier 'x'"))).toBe("unknown tier 'x'");
  });
  it('says to check Knowledge when the phone cannot know', () => {
    expect(rememberFailure(new Unreachable())).toBe('Your computer did not answer. Check Knowledge before trying again.');
    expect(rememberFailure(new HttpError(500, ''))).toBe('That did not work. Check Knowledge before trying again.');
    expect(rememberFailure(new Error('boom'))).toBe('That did not work. Check Knowledge before trying again.');
  });
  it('warns on any computer error, and shows a refusal below 500', () => {
    expect(rememberFailure(new HttpError(500, 'Internal error'))).toBe('That did not work. Check Knowledge before trying again.');
    expect(rememberFailure(new HttpError(409, 'Busy.'))).toBe('Busy.');
  });
  it('leaves signed out to the app', () => {
    expect(rememberFailure(new SignedOut())).toBe('');
  });
});

describe('the button', () => {
  it('reads what is happening', () => {
    expect(rememberLabel(undefined)).toBe('Remember this');
    expect(rememberLabel('busy')).toBe('Remembering…');
    expect(rememberLabel('done')).toBe('Remembered');
    expect(rememberLabel({ line: 'x' })).toBe('Remember this');
  });
  it('takes one press at a time, and none once remembered', () => {
    expect(mayPress(undefined)).toBe(true);
    expect(mayPress({ line: 'x' })).toBe(true);
    expect(mayPress('busy')).toBe(false);
    expect(mayPress('done')).toBe(false);
  });
  it('waits a minute and says where it went', () => {
    expect(REMEMBER_TIMEOUT_MS).toBe(60_000);
    expect(REMEMBERED_TOAST).toBe('Remembered. It shows in Knowledge.');
  });
});
