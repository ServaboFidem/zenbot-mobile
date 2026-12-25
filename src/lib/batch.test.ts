import { makeBatcher } from './batch';

describe('makeBatcher', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  it('flushes what it gathered once per interval, in order', () => {
    const got: number[][] = [];
    const b = makeBatcher<number>(x => got.push(x));
    b.add(1); b.add(2);
    jest.advanceTimersByTime(79);
    expect(got).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(got).toEqual([[1, 2]]);
    b.add(3);
    jest.advanceTimersByTime(80);
    expect(got).toEqual([[1, 2], [3]]);
  });
  it('flushes at once when asked, and not again when the timer fires', () => {
    const got: number[][] = [];
    const b = makeBatcher<number>(x => got.push(x), 80);
    b.add(1); b.now();
    expect(got).toEqual([[1]]);
    b.now();
    jest.advanceTimersByTime(200);
    expect(got).toEqual([[1]]);
  });
  it('drops what it holds on cancel', () => {
    const flush = jest.fn();
    const b = makeBatcher<number>(flush);
    b.add(1); b.cancel();
    jest.advanceTimersByTime(200);
    expect(flush).not.toHaveBeenCalled();
  });
});
