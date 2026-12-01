// Settings › Calendar: whether Google is connected and as whom, which Google calendars are brought in
// (GET /calendar/calendars, PUT /calendar/calendars/{id} {selected}), and Sync now. Connecting, the Google app and
// sending events to Google stay on the computer. Calendar names come from Google: plain text.

export interface CalendarRow {
  id: string;
  name: string;
  source: string;
  selected: boolean;
  locked: boolean;
}

export const LOCKED_NOTE = 'Events made here go to this calendar, so it stays brought in while sending to Google is on.';
export const CONNECT_NOTE = 'Connecting Google, and sending events to it, are set up on your computer.';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The Google calendars, in the computer's order. */
export function readGoogleCalendars(body: unknown): CalendarRow[] {
  return (Array.isArray(body) ? body : [])
    .map(v => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {}))
    .filter(c => c.source === 'google' && str(c.id))
    .map(c => ({ id: str(c.id), name: str(c.name) || str(c.id), source: 'google', selected: c.selected === true || c.selected === 1,
      locked: c.locked === true }));
}

/** The line under the heading, from GET /calendar/status's `google` block. */
export function connectionLine(state: string, account: string): string {
  if (state === 'connected') return account ? `Connected to Google as ${account}.` : 'Connected to Google.';
  if (state === 'needs_reconnect') return 'Google sign-in has expired. Sign in again on your computer. Events already here are still shown.';
  return 'Not connected to Google. Your calendar is only on your computer.';
}

/** Turning a calendar off: refused while it is locked (the computer would refuse it too). */
export const canUnselect = (c: CalendarRow): boolean => !(c.selected && c.locked);
