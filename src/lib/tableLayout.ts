// How wide a table's columns are and how many of its rows are drawn. A column is as wide as its longest text, within
// limits; only the first rows of a very long table are drawn, so that it does not freeze the thread.
import { plainOf, type Inline, type TableBlock } from './markdown';

export const MAX_ROWS = 100;
const CHAR_PX = 8;
const PAD_PX = 24;
const MIN_PX = 72;
const MAX_PX = 240;

/** The characters of a cell as `Markdown.tsx` draws them: a link is its text and then its address in brackets, or the
 *  address alone when it has no text of its own. */
export function shownLength(c: Inline[]): number {
  return c.reduce((n, i) => {
    switch (i.t) {
      case 'text':
      case 'code':
        return n + i.s.length;
      case 'br':
        return n + 1;
      case 'link': {
        const text = plainOf(i.c);
        return n + (!text || text === i.href ? i.href.length : shownLength(i.c) + ' ()'.length + i.href.length);
      }
      default:
        return n + shownLength(i.c);
    }
  }, 0);
}

export const shownRows = (t: TableBlock): Inline[][][] => t.rows.slice(0, MAX_ROWS);

export function tableWidths(t: TableBlock): number[] {
  const rows = [t.head, ...shownRows(t)];
  return t.head.map((_, i) => {
    const chars = rows.reduce((max, row) => Math.max(max, shownLength(row[i])), 0);
    return Math.min(MAX_PX, Math.max(MIN_PX, chars * CHAR_PX + PAD_PX));
  });
}

/** Columns narrower together than the message grow in proportion to fill it; wider ones stay, and the table scrolls.
 *  `available` is 0 until the message has been measured. Rounded down, so a filled table never scrolls by a fraction. */
export function fillWidths(widths: number[], available: number): number[] {
  const total = widths.reduce((a, b) => a + b, 0);
  return total >= available ? widths : widths.map(w => Math.floor((w * available) / total));
}

export function moreRowsLine(total: number): string {
  const more = total - MAX_ROWS;
  if (more <= 0) return '';
  return more === 1
    ? '1 more row is not shown. Copy the reply to see them all.'
    : `${more} more rows are not shown. Copy the reply to see them all.`;
}
