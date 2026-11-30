import { attachmentShape, emptyLive, fold, routedNote, stepsSummary } from './chat';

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
