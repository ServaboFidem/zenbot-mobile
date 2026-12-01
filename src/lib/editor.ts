// The editor's pure decisions: whether the form changed, and what stops it being saved.
import { localZone, wallToInstant, type EventForm } from './dates';

export const NEED_TITLE = 'Give the event a title.';
export const NEED_TIMES = 'Choose when the event starts and ends.';
export const END_BEFORE_START = 'The end must be after the start.';

export const TITLE_MAX = 300;
export const LOCATION_MAX = 500;
export const DESCRIPTION_MAX = 8000;

export const formChanged = (a: EventForm, b: EventForm): boolean =>
  a.title !== b.title || a.location !== b.location || a.description !== b.description || a.all_day !== b.all_day
  || a.startDate !== b.startDate || a.endDate !== b.endDate
  || (!a.all_day && (a.startTime !== b.startTime || a.endTime !== b.endTime));

const TIME = /^\d{1,2}:\d{2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The sentence for what is missing or wrong, or '' when `formToBody` can be called. `zone` is the one
 *  `formToBody` converts with. */
export function formProblem(f: EventForm, zone: string = localZone()): string {
  if (!f.title.trim()) return NEED_TITLE;
  if (!DAY.test(f.startDate) || !DAY.test(f.endDate)) return NEED_TIMES;
  // all day: the end date is the last day, so the same day is one day
  if (f.all_day) return f.endDate < f.startDate ? END_BEFORE_START : '';
  if (!TIME.test(f.startTime) || !TIME.test(f.endTime)) return NEED_TIMES;
  // the instants as they will be sent (a time in a clock change's gap moves), compared as the harness does
  const start = Date.parse(wallToInstant(f.startDate, f.startTime, zone));
  const end = Date.parse(wallToInstant(f.endDate, f.endTime, zone));
  return end > start ? '' : END_BEFORE_START;
}

export const CHECKING_LINE = 'It may already be on your computer. You can change it once your computer is back.';

/** The hour from a `hour` route param: a whole number 0 to 23, else null (absent). */
export function hourParam(v: string | undefined): number | null {
  if (v === undefined || !/^\d{1,2}$/.test(v.trim())) return null;
  const n = Number(v);
  return n >= 0 && n <= 23 ? n : null;
}
