import {
  botSkills, formChanged, formProblem, formToBody, isRunning, lastLine, newForm, nextLine, outcomeText, readRoutines,
  routineToForm, scheduleSentence, stepHours, toggleDay, type Routine, type Schedule,
} from '@/lib/routines';

const sch = (over: Partial<Schedule>): Schedule => ({ kind: 'weekly', days: [3], time: '09:00', hours: 0, ...over });
const routine = (over: Partial<Routine> = {}): Routine => ({
  id: 'r1', name: 'Digest', bot: 'music-librarian', skill: 'digest', enabled: true, schedule: sch({}), managed_by: '',
  last_run: null, last_skip: null, next_run: '2026-12-03T09:00:00-05:00', error: '', ...over,
});

describe('readRoutines', () => {
  it('keeps well-formed routines and cleans their schedules', () => {
    const got = readRoutines([
      { id: 'a', name: 'A', bot: 'b', skill: 's', enabled: true, schedule: { kind: 'weekly', days: [4, 1, 1, 9], time: '07:30' }, last_run: { at: '2026-11-30T09:00:00Z', outcome: 'ok' }, next_run: null },
      { id: 'b', schedule: { kind: 'interval', hours: 6 }, last_run: { outcome: 'ok' } },
      { name: 'no id' }, null,
    ]);
    expect(got.map(r => r.id)).toEqual(['a', 'b']);
    expect(got[0].schedule.days).toEqual([1, 4]);
    expect(got[0].last_run?.outcome).toBe('ok');
    expect(got[1]).toMatchObject({ name: 'A routine', enabled: false, last_run: null, schedule: { kind: 'interval', hours: 6 } });
    expect(readRoutines({})).toEqual([]);
  });
});

describe('scheduleSentence', () => {
  it('says the schedule in words', () => {
    expect(scheduleSentence(sch({}))).toBe('Every Thursday at 9:00 AM');
    expect(scheduleSentence(sch({ days: [0, 1, 2, 3, 4], time: '07:00' }))).toBe('Weekdays at 7:00 AM');
    expect(scheduleSentence(sch({ days: [5, 6] }))).toBe('Weekends at 9:00 AM');
    expect(scheduleSentence(sch({ days: [0, 1, 2, 3, 4, 5, 6] }))).toBe('Every day at 9:00 AM');
    expect(scheduleSentence(sch({ days: [0, 2, 4], time: '18:30' }))).toBe('Mon, Wed and Fri at 6:30 PM');
    expect(scheduleSentence(sch({ days: [] }))).toBe('No days chosen');
    expect(scheduleSentence(sch({ kind: 'daily', time: '00:05' }))).toBe('Every day at 12:05 AM');
    expect(scheduleSentence(sch({ kind: 'interval', hours: 6 }))).toBe('Every 6 hours');
    expect(scheduleSentence(sch({ kind: 'interval', hours: 1 }))).toBe('Every hour');
  });
});

describe('the card lines', () => {
  it('says what the next and last run are', () => {
    expect(nextLine(routine({ enabled: false }))).toBe('Next: paused');
    expect(nextLine(routine({ error: 'a weekly schedule needs at least one day' }))).toBe('Next: none');
    expect(nextLine(routine({ next_run: null }))).toBe('Next: none');
    expect(nextLine(routine())).toMatch(/^Next: \w{3} \d{1,2} Dec, \d{1,2}:\d{2} [AP]M$/);
    expect(lastLine(routine())).toBe('Last: never');
    expect(lastLine(routine({ last_run: { at: '2026-11-30T14:00:00Z', outcome: 'failed', reason: 'the skill is gone' } })))
      .toMatch(/, failed: the skill is gone$/);
    expect(outcomeText({ at: 'x', outcome: 'skipped_missed' })).toBe('skipped, missed while ZenBot was off');
    expect(isRunning(routine({ last_run: { at: 'x', outcome: 'started' } }))).toBe(true);
    expect(isRunning(routine())).toBe(false);
  });
});

describe('botSkills', () => {
  it('offers only the skills attached to the bot that the catalog lists as skills', () => {
    const catalog = [
      { kind: 'skill', ref: 'digest', name: 'Weekly digest' },
      { kind: 'skill', ref: 'pptx', name: 'Presentations' },
      { kind: 'mcp', ref: 'files:read', name: 'Read files' },
    ];
    expect(botSkills({ skills: ['digest', 'files:read', 'gone', 7] }, catalog)).toEqual([{ slug: 'digest', name: 'Weekly digest' }]);
    expect(botSkills(undefined, catalog)).toEqual([]);
    expect(botSkills({ skills: ['digest'] }, null)).toEqual([]);
  });
});

describe('the editor', () => {
  it('names the first problem', () => {
    const f = { ...newForm('b', 's'), name: 'Daily' };
    expect(formProblem({ ...f, name: ' ' }, ['s'])).toBe('Give this routine a name.');
    expect(formProblem({ ...f, skill: '' }, ['s'])).toBe('Choose a bot and a skill.');
    expect(formProblem(f, ['other'])).toBe("Choose one of this bot's skills.");
    expect(formProblem({ ...f, managed_by: 'music' }, [])).toBe('');
    expect(formProblem({ ...f, schedule: sch({ days: [] }) }, ['s'])).toBe('Choose at least one day.');
    expect(formProblem({ ...f, schedule: sch({ time: '9:00' }) }, ['s'])).toBe('Choose a time.');
    expect(formProblem({ ...f, schedule: sch({ kind: 'interval', hours: 0 }) }, ['s'])).toBe('Choose 1 to 168 hours.');
    expect(formProblem({ ...f, schedule: sch({ kind: 'interval', hours: 169 }) }, ['s'])).toBe('Choose 1 to 168 hours.');
    expect(formProblem(f, ['s'])).toBe('');
  });

  it('sends a clean body and keeps a managed routine managed', () => {
    const f = routineToForm(routine({ managed_by: 'music', name: ' Digest ', schedule: sch({ kind: 'daily', days: [2], hours: 0 }) }));
    expect(formToBody(f)).toEqual({
      name: 'Digest', bot: 'music-librarian', skill: 'digest', enabled: true, managed_by: 'music',
      schedule: { kind: 'daily', days: [], time: '09:00', hours: 24 },
    });
    expect(formToBody({ ...f, schedule: sch({ kind: 'interval', days: [1], hours: 6 }) }).schedule).toEqual({ kind: 'interval', days: [], time: '09:00', hours: 6 });
  });

  it('steps hours within range, toggles days and sees changes', () => {
    expect(stepHours(1, -1)).toBe(1);
    expect(stepHours(168, 1)).toBe(168);
    expect(stepHours(24, 1)).toBe(25);
    expect(toggleDay([3], 1)).toEqual([1, 3]);
    expect(toggleDay([1, 3], 3)).toEqual([1]);
    const a = newForm('b', 's');
    expect(formChanged(a, { ...a })).toBe(false);
    expect(formChanged(a, { ...a, name: 'x' })).toBe(true);
  });
});
