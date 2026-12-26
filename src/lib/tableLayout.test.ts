import { parseMarkdown, type TableBlock } from './markdown';
import { fillWidths, MAX_COLS, MAX_ROWS, moreColsLine, moreRowsLine, shownCols, shownLength, shownRows, tableWidths } from './tableLayout';

const table = (md: string) => parseMarkdown(md)[0] as TableBlock;
const big = (rows: number, cols: number) =>
  table([`|${' h |'.repeat(cols)}`, `|${'---|'.repeat(cols)}`, ...Array.from({ length: rows }, (_, r) => `|${` ${r} |`.repeat(cols)}`)].join('\n'));

describe('shownLength', () => {
  it('counts what is drawn: a link shows its text and then its address', () => {
    expect(shownLength([{ t: 'text', s: 'abc' }])).toBe(3);
    expect(shownLength([{ t: 'link', href: 'https://example.com', c: [{ t: 'text', s: 'site' }] }])).toBe('site (https://example.com)'.length);
    expect(shownLength([{ t: 'link', href: 'https://example.com', c: [] }])).toBe('https://example.com'.length);
    expect(shownLength([{ t: 'link', href: 'https://example.com', c: [{ t: 'text', s: 'https://example.com' }] }])).toBe('https://example.com'.length);
  });
});

describe('tableWidths', () => {
  it('is chars * 8 + 24 for the longest text of each column, between 72 and 240', () => {
    const t = table(`| A | B | C |\n|---|---|---|\n| x | 0123456789 | ${'w'.repeat(100)} |\n| y | 01 | w |`);
    expect(tableWidths(t)).toEqual([72, 104, 240]);
  });
  it('counts the header too', () => {
    expect(tableWidths(table('| A long header here |\n|---|\n| 1 |'))).toEqual([18 * 8 + 24]);
  });
});

describe('fillWidths', () => {
  it('grows narrow columns in proportion until they fill the message', () => {
    expect(fillWidths([72, 144], 324)).toEqual([108, 216]);
  });
  it('leaves a table that is as wide or wider alone, to scroll', () => {
    expect(fillWidths([200, 240], 320)).toEqual([200, 240]);
    expect(fillWidths([72, 72], 144)).toEqual([72, 72]);
  });
  it('is the plain widths before the message has been measured', () => {
    expect(fillWidths([72, 104], 0)).toEqual([72, 104]);
  });
  it('never adds up to more than the message, so a filled table does not scroll', () => {
    const w = fillWidths([72, 72, 72], 320);
    expect(w.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(320);
  });
});

describe('a very wide table', () => {
  it('draws the first 20 columns of the header and of each row', () => {
    const t = big(3, 60);
    expect(MAX_COLS).toBe(20);
    expect(tableWidths(t)).toHaveLength(20);
    expect(shownCols(t.head)).toHaveLength(20);
    expect(shownCols(t.align)).toHaveLength(20);
    expect(shownRows(t).map(r => r.length)).toEqual([20, 20, 20]);
    expect(t.head).toHaveLength(60);
    expect(t.rows[0]).toHaveLength(60);
  });
  it('leaves a 20-column table as it is', () => {
    const t = big(3, 20);
    expect(shownCols(t.head)).toEqual(t.head);
    expect(shownRows(t)).toEqual(t.rows);
    expect(tableWidths(t)).toHaveLength(20);
  });
  it('does not measure a cell past the 20th', () => {
    const t = big(1, 21);
    Object.defineProperty(t.head, 20, { get: () => { throw new Error('measured the 21st header cell'); } });
    Object.defineProperty(t.rows[0], 20, { get: () => { throw new Error('measured the 21st cell'); } });
    expect(tableWidths(t)).toHaveLength(20);
  });
  it('says how many columns are not shown', () => {
    expect(moreColsLine(20)).toBe('');
    expect(moreColsLine(21)).toBe('1 more column is not shown. Copy the reply to see them all.');
    expect(moreColsLine(60)).toBe('40 more columns are not shown. Copy the reply to see them all.');
  });
});

describe('a very large table', () => {
  it('draws the first 100 rows and counts the rest', () => {
    const t = big(2000, 5);
    expect(MAX_ROWS).toBe(100);
    expect(t.rows).toHaveLength(2000);
    expect(shownRows(t)).toHaveLength(100);
    expect(shownRows(t)[99]).toEqual(t.rows[99]);
    expect(tableWidths(big(3, 60))).toHaveLength(20);
  });
  it('says how many rows are not shown', () => {
    expect(moreRowsLine(100)).toBe('');
    expect(moreRowsLine(101)).toBe('1 more row is not shown. Copy the reply to see them all.');
    expect(moreRowsLine(250)).toBe('150 more rows are not shown. Copy the reply to see them all.');
  });
});
