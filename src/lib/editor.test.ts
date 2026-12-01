import { END_BEFORE_START, formChanged, hourParam, formProblem, NEED_TIMES, NEED_TITLE } from './editor';
import { newForm } from './dates';

const f = { ...newForm('2026-12-02', 9), title: 'Lunch' };

describe('formProblem', () => {
  it('needs a title', () => {
    expect(formProblem({ ...f, title: '  ' })).toBe(NEED_TITLE);
  });
  it('needs times unless all day', () => {
    expect(formProblem({ ...f, endTime: '' })).toBe(NEED_TIMES);
    expect(formProblem({ ...f, startTime: '' })).toBe(NEED_TIMES);
    expect(formProblem({ ...f, all_day: true, startTime: '', endTime: '' })).toBe('');
  });
  it('accepts a full form', () => expect(formProblem(f)).toBe(''));
  it('needs the end after the start', () => {
    expect(END_BEFORE_START).toBe('The end must be after the start.');
    expect(formProblem({ ...f, startTime: '10:00', endTime: '10:00' }, 'UTC')).toBe(END_BEFORE_START);
    expect(formProblem({ ...f, startTime: '10:00', endTime: '09:00' }, 'UTC')).toBe(END_BEFORE_START);
    expect(formProblem({ ...f, endDate: '2026-12-01', startTime: '09:00', endTime: '11:00' }, 'UTC')).toBe(END_BEFORE_START);
    expect(formProblem({ ...f, endDate: '2026-12-03', startTime: '22:00', endTime: '01:00' }, 'UTC')).toBe('');
  });
  it('compares the instants, not the wall clock: 02:30 to 03:15 the night the clocks go forward', () => {
    // 8 Mar 2026 in New York: 02:30 does not exist and is read as 03:30, after 03:15
    const gap = { ...f, startDate: '2026-03-08', endDate: '2026-03-08', startTime: '02:30', endTime: '03:15' };
    expect(formProblem(gap, 'America/New_York')).toBe(END_BEFORE_START);
  });
  it('all day: the same day is fine (the end is inclusive), an earlier one is not', () => {
    const a = { ...f, all_day: true, startTime: '', endTime: '' };
    expect(formProblem({ ...a, endDate: a.startDate })).toBe('');
    expect(formProblem({ ...a, endDate: '2026-12-01' })).toBe(END_BEFORE_START);
  });
});

describe('formChanged', () => {
  it('is false for an equal form and true for any edit', () => {
    expect(formChanged(f, { ...f })).toBe(false);
    expect(formChanged(f, { ...f, location: 'x' })).toBe(true);
    expect(formChanged(f, { ...f, endTime: '11:00' })).toBe(true);
  });
  it('ignores times while all day', () => {
    const a = { ...f, all_day: true };
    expect(formChanged(a, { ...a, startTime: '01:00' })).toBe(false);
  });
});

describe('hourParam', () => {
  it('takes 0 to 23 only', () => {
    expect(hourParam('0')).toBe(0);
    expect(hourParam('9')).toBe(9);
    expect(hourParam('23')).toBe(23);
    for (const bad of [undefined, '', ' ', '24', '-1', '9.5', 'x', '1e1']) expect(hourParam(bad)).toBeNull();
  });
});
