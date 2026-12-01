import { formChanged, hourParam, formProblem, NEED_TIMES, NEED_TITLE } from './editor';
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
