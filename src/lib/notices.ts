// Settings › Notifications: the text reminders' status (GET /telnyx/status, POST /telnyx/test) and the morning
// digest's (GET /morning/settings). Both are set up on the computer: where texts go is written only by the desktop app,
// and so are the digest email's address and time. The phone shows where they stand and sends a test text.
// A port in part of the desktop's `src/gui/telnyx.js` and `MorningSettings.jsx`.

export interface TextsStatus {
  key_set: boolean;
  number: boolean;
  phone_hint: string;
  before: boolean;
  rundown: boolean;
  lead_minutes: number;
  evening: string;
  last_sent_at: number;
  last_error: string;
  sent_today: number;
  skipped_today: number;
}

export interface DigestStatus {
  city: string;
  unit: string;
  delivery: string;
}

const ERRORS: Record<string, string> = {
  network: 'The last text could not reach Telnyx.',
  key: 'Telnyx refused the saved key. Save a new one on your computer.',
  forbidden: 'Telnyx refused the last text for your account. If it may only text verified numbers, verify your phone in the Telnyx portal.',
  refused: 'Telnyx was busy and did not take the last text.',
  invalid: "Telnyx refused the last text. Check the number's messaging setup and registration.",
  provider: 'Telnyx answered the last text in a way ZenBot could not read. It may not have been sent.',
  uncertain: 'The last text may not have been sent. ZenBot will not send it again.',
  interrupted: 'ZenBot stopped while a text was being sent. It may not have gone, and will not be sent again.',
};

const DELIVERY: Record<string, string> = {
  disabled: 'The daily email is off.', waiting: 'Waiting for the next email.', sent: 'Today’s email was sent.',
  uncertain: 'Today’s email may not have gone. ZenBot is checking.', retry: 'The email will be tried again.',
  failed: 'The last email failed.', expired: 'Today’s email window has closed.', unavailable: 'Email status unavailable.',
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function readTexts(body: unknown): TextsStatus {
  const b = obj(body);
  const t = obj(b.texts);
  return {
    key_set: b.key_set === true, number: !!b.number, phone_hint: str(t.phone_hint), before: t.before === true, rundown: t.rundown === true,
    lead_minutes: num(t.lead_minutes), evening: str(t.evening), last_sent_at: num(b.last_sent_at), last_error: str(b.last_error),
    sent_today: num(b.sent_today), skipped_today: num(b.skipped_today),
  };
}

export function readDigest(body: unknown): DigestStatus {
  const b = obj(body);
  return { city: str(obj(b.location).name), unit: str(b.unit) || 'F', delivery: str(obj(b.delivery).status) };
}

const leadLabel = (m: number) => (m % 60 === 0 ? `${m / 60} hour${m === 60 ? '' : 's'}` : `${m} minutes`);
const clock = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return t;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
};

/** What texts go out, or why none do. */
export function textsLine(s: TextsStatus | null): string {
  if (!s) return '';
  if (!s.key_set || !s.number) return 'Texts need a Telnyx key and a number to send from. Set them up on your computer in Settings > Connected apps.';
  if (!s.phone_hint) return 'Set your phone number and which texts to send in the desktop app on your computer.';
  if (!s.before && !s.rundown) return 'Texts are off. Turn them on in the desktop app on your computer.';
  const kinds = [s.before ? `a reminder ${leadLabel(s.lead_minutes)} before each event` : '', s.rundown ? `tomorrow's rundown at ${clock(s.evening)}` : '']
    .filter(Boolean).join(', and ');
  return `To the phone ending ${s.phone_hint}: ${kinds}.`;
}

/** The last text and anything that went wrong. */
export function textsDetail(s: TextsStatus | null): string {
  if (!s || !s.key_set || !s.number || !s.phone_hint) return '';
  const at = s.last_sent_at ? new Date(s.last_sent_at * 1000) : null;
  const parts = [at && !Number.isNaN(at.getTime()) ? `Last text sent ${`${at.getDate()} ${at.toLocaleDateString('en-GB', { month: 'short' })}, ${at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`}.` : 'Nothing sent yet.'];
  if (s.last_error) parts.push(ERRORS[s.last_error] || ERRORS.provider);
  if (s.skipped_today > 0) parts.push(`${s.sent_today} texts were sent today; ${s.skipped_today} more were skipped.`);
  return parts.join(' ');
}

export const canTest = (s: TextsStatus | null): boolean => !!s && s.key_set && s.number && !!s.phone_hint;

export function digestLine(d: DigestStatus | null): string {
  if (!d) return '';
  const weather = d.city ? `Weather for ${d.city}, in °${d.unit}.` : 'No weather city is set.';
  return [weather, DELIVERY[d.delivery] ?? ''].filter(Boolean).join(' ');
}
