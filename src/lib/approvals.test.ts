import { decidedToday, describe as describeApproval, newlyPending, type Approval } from './approvals';

const base: Approval = {
  id: 'a1', bot_id: 'event-scout', session_id: 's1', title: 'shell: ls', detail: 'Why.', rule: 'shell:writes-outside-allowed-folders',
  tool: 'shell', state: 'pending', created_at: '2026-11-30T09:00:00+00:00', decided_at: null,
};

describe('describe', () => {
  it('shows a shell command after the tool prefix, with the harness reason', () => {
    const d = describeApproval(base);
    expect(d).toMatchObject({ kind: 'Run a command', label: 'Command', body: 'ls', cut: false, why: 'Why.' });
    expect(d.what).toBe('wants to run a command that may write outside its folders.');
  });
  it('says when the harness cut the command', () => {
    const long = 'x'.repeat(120);
    expect(describeApproval({ ...base, title: `shell: ${long}` }).cut).toBe(true);
  });
  it('prefers the whole call when the harness sends it', () => {
    const cmd = 'y'.repeat(300);
    const d = describeApproval({ ...base, title: `shell: ${cmd.slice(0, 120)}`, arguments: { command: cmd } });
    expect(d.body).toBe(cmd);
    expect(d.cut).toBe(false);
  });
  it('shows a hand-off whole from its detail', () => {
    const detail = 'Hand this job to Claude Code?\nFolder: x\nModel: m\n\nThe task:\nDo it all.';
    const d = describeApproval({ ...base, tool: 'delegate', rule: 'delegate:claude-code', title: 'delegate: Claude Code: Do it', detail });
    expect(d).toMatchObject({ kind: 'Hand work to Claude Code', label: 'Instructions for Claude Code', body: detail, why: '' });
  });
});

describe('lists', () => {
  it('announces only ids that were not pending before', () => {
    const b = { ...base, id: 'b' };
    expect(newlyPending(null, [base])).toEqual([]);
    expect(newlyPending([base], [base, b]).map(a => a.id)).toEqual(['b']);
    expect(newlyPending([base], [base, { ...b, state: 'approved' }])).toEqual([]);
  });
  it('keeps decisions of today, newest first', () => {
    const now = new Date(2026, 10, 30, 12);
    const at = (h: number) => new Date(2026, 10, 30, h).toISOString();
    const list = [
      { ...base, id: 'x', state: 'approved', decided_at: at(9) },
      { ...base, id: 'y', state: 'rejected', decided_at: at(11) },
      { ...base, id: 'z', state: 'approved', decided_at: new Date(2026, 10, 29, 11).toISOString() },
    ];
    expect(decidedToday(list, now).map(a => a.id)).toEqual(['y', 'x']);
  });
});
