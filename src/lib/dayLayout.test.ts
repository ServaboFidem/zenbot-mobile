import { columns, hoursFor, minutesOn } from './dayLayout';

describe('hoursFor', () => {
  it('defaults to 8..20', () => expect(hoursFor([])).toEqual({ first: 8, last: 20 }));
  it('widens early', () => expect(hoursFor([{ startMin: 390, endMin: 420 }]).first).toBe(6));
  it('widens late to a whole hour', () => expect(hoursFor([{ startMin: 1200, endMin: 1275 }]).last).toBe(22));
  it('reaches 24 at most', () => expect(hoursFor([{ startMin: 1380, endMin: 1440 }]).last).toBe(24));
});

describe('columns', () => {
  it('puts overlaps side by side', () => {
    const r = columns([
      { startMin: 600, endMin: 660 }, { startMin: 630, endMin: 690 }, { startMin: 720, endMin: 780 },
    ]);
    expect(r.map((x) => [x.col, x.cols])).toEqual([[0, 2], [1, 2], [0, 1]]);
  });
});

describe('minutesOn', () => {
  it('clips a midnight crossing to the day', () => {
    const e = { start: '2026-12-02T22:00:00Z', end: '2026-12-03T02:00:00Z' };
    expect(minutesOn(e, '2026-12-02', 'UTC')).toEqual({ startMin: 1320, endMin: 1440 });
    expect(minutesOn(e, '2026-12-03', 'UTC')).toEqual({ startMin: 0, endMin: 120 });
  });
});
