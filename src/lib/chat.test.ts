import { attachmentShape, canRetry, chattable, emptyLive, emptyReplyNote, fold, followsEnd, OVERRUN_NOTICE, outcomeLabel, routedNote, shownText, STOP_NOTE_HEADING, stepsSummary, stopNote } from './chat';

describe('fold', () => {
  it('builds steps and the newest text from events', () => {
    let live = emptyLive();
    live = fold(live, { id: '1', kind: 'tool_start', data: { tool: 'shell', arguments: { command: 'ls -la' } } });
    expect(stepsSummary(live.steps)).toBe('ran a command…');
    live = fold(live, { id: '2', kind: 'tool_call', data: { tool: 'shell', arguments: { command: 'ls -la' }, ok: true } });
    live = fold(live, { id: '3', kind: 'turn', data: { role: 'assistant', content: 'Done.' } });
    expect(live.steps).toEqual([{ key: '1', tool: 'shell', detail: 'ls -la', done: true, ok: true }]);
    expect(live.text).toBe('Done.');
    expect(stepsSummary(live.steps)).toBe('1 step · ran a command');
    expect(stepsSummary([{ key: '4', tool: 'unifi_status', detail: '', done: false, ok: true }])).toBe('checked your network…');
  });
  it('ignores an empty assistant turn (a step that only called tools)', () => {
    const live = fold({ ...emptyLive(), text: 'Earlier.' }, { kind: 'turn', data: { role: 'assistant', content: '' } });
    expect(live.text).toBe('Earlier.');
  });
  it('tracks the approval it waits on until decided', () => {
    let live = fold(emptyLive(), { kind: 'approval_request', data: { approval_id: 'a1', title: 'shell: rm x' } });
    expect(live.approvalId).toBe('a1');
    live = fold(live, { kind: 'approval_decision', data: { approval_id: 'a1', decision: 'approved' } });
    expect(live.approvalId).toBeNull();
    expect(live.decided).toEqual([{ id: 'a1', title: 'shell: rm x', state: 'approved' }]);
  });
  it('ends', () => {
    expect(fold(emptyLive(), { kind: 'end', state: 'stopped' })).toMatchObject({ ended: true, endState: 'stopped' });
  });
});

describe('routing and attachments', () => {
  it('words the harness routing note', () => {
    expect(routedNote("(Sent to the room 'Holiday planning'.)")).toBe('ZenBot handed this to Holiday planning');
    expect(routedNote('(Sent to Designer.)')).toBe('ZenBot handed this to Designer');
  });
  it('never treats a page as something to render', () => {
    expect(attachmentShape({ id: '1', name: 'report.HTML' })).toBe('page');
    expect(attachmentShape({ id: '1', name: 'x.svg' })).toBe('page');
    expect(attachmentShape({ id: '1', name: 'cat.jpg' })).toBe('picture');
    expect(attachmentShape({ id: '1', name: 'index.html', site: true })).toBe('design');
    expect(attachmentShape({ id: '1', name: 'notes.pdf' })).toBe('file');
  });
});

describe('streamed text', () => {
  const tok = (text: string) => ({ kind: 'token', text });
  it('grows with tokens and is replaced by the turn', () => {
    let live = fold(fold(emptyLive(), tok('Hel')), tok('lo'));
    expect(live.stream).toBe('Hello');
    expect(shownText(live)).toBe('Hello');
    live = fold(live, { id: '1', kind: 'turn', data: { role: 'assistant', content: 'Hello.' } });
    expect(live).toMatchObject({ stream: '', text: 'Hello.' });
    expect(shownText(live)).toBe('Hello.');
  });
  it('shows the last whole text again when a tool-only turn ends a step', () => {
    let live = fold({ ...emptyLive(), text: 'Earlier.' }, tok('x'));
    live = fold(live, { kind: 'turn', data: { role: 'assistant', content: '' } });
    expect(shownText(live)).toBe('Earlier.');
  });
  it('drops half-written words on reopen and on pause', () => {
    expect(fold(fold(emptyLive(), tok('half')), { kind: 'reopen' }).stream).toBe('');
    expect(fold(fold(emptyLive(), tok('half')), { kind: 'pause', data: { reason: 'ProviderError: down' } }).stream).toBe('');
  });
  it('ignores a token without text', () => {
    expect(fold(emptyLive(), { kind: 'token' }).stream).toBe('');
  });
});

describe('pauses', () => {
  it('records a pause until it is resumed', () => {
    let live = fold(emptyLive(), { id: '1', kind: 'pause', data: { reason: 'ProviderError: down' } });
    expect(live.paused).toEqual({ reason: 'ProviderError: down', halted: null });
    live = fold(live, { id: '2', kind: 'resume', data: { reason: 'user' } });
    expect(live.paused).toBeNull();
  });
  it('keeps what the list said of a pause when its event arrives after', () => {
    const halted = { ...emptyLive(), paused: { reason: 'Going in circles.', halted: true } };
    expect(fold(halted, { id: '1', kind: 'pause', data: { reason: 'Going in circles.' } }).paused).toEqual({ reason: 'Going in circles.', halted: true });
    expect(fold(halted, { id: '2', kind: 'pause', data: { reason: 'ProviderError: down' } }).paused).toEqual({ reason: 'ProviderError: down', halted: null });
  });
  it('does not know whether a new pause is a halt', () => {
    expect(fold(emptyLive(), { kind: 'pause', data: { reason: 'r' } }).paused).toEqual({ reason: 'r', halted: null });
  });
  it('keeps what the list said when the same pause is replayed', () => {
    const known = { ...emptyLive(), paused: { reason: 'r', halted: true } };
    expect(fold(known, { kind: 'pause', data: { reason: 'r' } }).paused).toEqual({ reason: 'r', halted: true });
    expect(fold(known, { kind: 'pause', data: { reason: 'other' } }).paused).toEqual({ reason: 'other', halted: null });
  });
});

describe('steps run side by side', () => {
  it('ticks off the step with the same first argument', () => {
    let live = emptyLive();
    live = fold(live, { id: '1', kind: 'tool_start', data: { tool: 'files.read_file', arguments: { path: 'a.md' } } });
    live = fold(live, { id: '2', kind: 'tool_start', data: { tool: 'files.read_file', arguments: { path: 'b.md' } } });
    live = fold(live, { id: '3', kind: 'tool_call', data: { tool: 'files.read_file', arguments: { path: 'b.md' }, ok: false } });
    expect(live.steps.map(s => [s.detail, s.done, s.ok])).toEqual([['a.md', false, true], ['b.md', true, false]]);
  });
  it('falls back to the first running step of that tool', () => {
    let live = fold(emptyLive(), { id: '1', kind: 'tool_start', data: { tool: 'shell', arguments: { command: 'ls' } } });
    live = fold(live, { id: '2', kind: 'tool_call', data: { tool: 'shell', arguments: { command: 'ls -la' }, ok: true } });
    expect(live.steps).toHaveLength(1);
    expect(live.steps[0]).toMatchObject({ done: true, detail: 'ls -la' });
  });
});

describe('chattable', () => {
  it('leaves out bots that take no tasks', () => {
    expect(chattable({})).toBe(true);
    for (const k of ['narrates', 'tunes_skills', 'tunes_prompts', 'closed', 'studio']) expect(chattable({ [k]: true })).toBe(false);
  });
  it('keeps NetworkEngineer, closed as it is', () => {
    expect(chattable({ id: 'network-engineer', closed: true })).toBe(true);
    expect(chattable({ id: 'event-scout', closed: true })).toBe(false);
  });
});

describe("a finished exchange's notes", () => {
  const x = (over: object) => ({ user: 'Do it', session_id: 's', reply: '', outcome: 'done', at: '', ...over });
  it('says why a reply was cut short', () => {
    expect(stopNote(x({ outcome: 'cut_short', reply: 'Part.', stop_note: 'It ran out of steps.' }))).toBe('It ran out of steps.');
    expect(stopNote(x({ outcome: 'done', stop_note: 'ignored' }))).toBe('');
    expect(outcomeLabel(x({ outcome: 'cut_short' }))).toBe('Cut short');
    expect(STOP_NOTE_HEADING).toBe('Why this stopped');
  });
  it('says why there is no reply, only when there is none', () => {
    expect(emptyReplyNote(x({ outcome: 'stopped' }))).toBe('Stopped before finishing.');
    expect(emptyReplyNote(x({ outcome: 'interrupted' }))).toBe('Interrupted: the app closed before this finished.');
    expect(emptyReplyNote(x({ outcome: 'stopped', reply: 'Half.' }))).toBe('');
    expect(emptyReplyNote(x({ outcome: 'done' }))).toBe('');
  });
  it('labels an ended task and offers Retry when it did not finish', () => {
    expect(outcomeLabel(x({ outcome: 'stopped', reply: 'Half.' }))).toBe('Stopped.');
    expect(outcomeLabel(x({ outcome: 'interrupted', reply: 'Half.' }))).toBe('Interrupted.');
    expect(outcomeLabel(x({ outcome: 'failed' }))).toBe('This task failed.');
    expect(outcomeLabel(x({ outcome: 'done' }))).toBe('');
    expect(['stopped', 'interrupted', 'failed'].map(o => canRetry(x({ outcome: o })))).toEqual([true, true, true]);
    expect(canRetry(x({ outcome: 'cut_short' }))).toBe(false);
    expect(canRetry(x({ outcome: 'failed', user: '' }))).toBe(false);
    expect(canRetry(x({ outcome: 'failed', user: '', files: [] }))).toBe(false);
    expect(canRetry(x({ outcome: 'failed', user: '', files: [{ id: 'f1', name: 'a.pdf', kind: 'document' }] }))).toBe(true);
  });
  it('keeps the notice in the words of the phone', () => {
    expect(OVERRUN_NOTICE).toBe("Earlier turns could not be summarised: the summary model's context is too small. Change the summary model on your computer.");
  });
});

describe('following the end of the thread', () => {
  const at = (y: number) => ({ y, height: 600, content: 2000 }); // the end is at 1400
  it('stops when the reader scrolls up, and starts again near the end', () => {
    expect(followsEnd(true, 1400, at(1000))).toBe(false);
    expect(followsEnd(false, 1000, at(1200))).toBe(false);
    expect(followsEnd(false, 1200, at(1350))).toBe(true);
  });
  it('goes on through its own scroll down, however far the end is', () => {
    expect(followsEnd(true, 200, at(700))).toBe(true);
  });
  it('goes on when the content shrinks under a reader at the end', () => {
    expect(followsEnd(true, 1400, { y: 900, height: 600, content: 1500 })).toBe(true);
  });
});
