// Day view maths: which hours the timeline shows, and how overlapping events share the width.
import { instantToParts, type DayKey } from './dates';

export const HOUR_PX = 52;

interface Mins { startMin: number; endMin: number }

// Whole hours from the default 8..20, widened to hold every event.
export function hoursFor(timed: Mins[]): { first: number; last: number } {
  let first = 8;
  let last = 20;
  for (const e of timed) {
    first = Math.min(first, Math.floor(e.startMin / 60));
    last = Math.max(last, Math.min(24, Math.ceil(e.endMin / 60)));
  }
  return { first, last };
}

// Minutes since midnight of `key` for the part of a timed event that falls on that day.
export function minutesOn(e: { start: string; end: string }, key: DayKey, zone: string): Mins {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const s = instantToParts(e.start, zone);
  const en = instantToParts(e.end, zone);
  const startMin = s.key < key ? 0 : toMin(s.time);
  const endMin = !(e.end > e.start) ? startMin : en.key > key ? 1440 : toMin(en.time);
  return { startMin, endMin };
}

// Overlapping events (a group is a run where each overlaps the one before the latest end) get columns 0..cols-1.
export function columns<T extends Mins>(items: T[]): (T & { col: number; cols: number })[] {
  const order = items.map((_, i) => i).sort((a, b) => items[a].startMin - items[b].startMin || items[a].endMin - items[b].endMin);
  const out: (T & { col: number; cols: number })[] = new Array(items.length);
  let group: number[] = [];
  let ends: number[] = [];
  let reach = -1;
  const close = () => {
    for (const i of group) out[i].cols = ends.length;
    group = [];
    ends = [];
  };
  for (const i of order) {
    const it = items[i];
    if (group.length && it.startMin >= reach) close();
    let col = ends.findIndex((end) => end <= it.startMin);
    if (col < 0) { col = ends.length; ends.push(0); }
    ends[col] = it.endMin;
    reach = group.length ? Math.max(reach, it.endMin) : it.endMin;
    out[i] = { ...it, col, cols: 1 };
    group.push(i);
  }
  close();
  return out;
}
