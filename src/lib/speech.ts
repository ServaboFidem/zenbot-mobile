// What the phone says and when: replies made speakable, approval lines, one queue, and the rules for reading a reply
// and for the morning briefing on opening the app. Pure functions; src/state/speech.tsx does the saying.
import { parseMarkdown, type Block, type Inline } from './markdown';

export const CANT_SPEAK = "This phone can't make speech.";
export const GETTING_BRIEFING = "Getting this morning's briefing…";
export const SPOKEN_MAX = 4000;

export type Source = 'reply' | 'room' | 'briefing' | 'approval' | 'sample';
export interface Utterance { id: string; source: Source; text: string }

const ENDS = /[.!?:;…]$/;

function words(c: Inline[]): string {
  return c.map(i => {
    switch (i.t) {
      case 'text':
      case 'code':
        return i.s;
      case 'br':
        return ' ';
      case 'link': {
        const w = words(i.c).trim();
        return !w || w === i.href ? 'a link' : w;
      }
      default:
        return words(i.c);
    }
  }).join('');
}

function sentences(bs: Block[], out: string[]): void {
  for (const b of bs) {
    switch (b.type) {
      case 'p':
      case 'h':
        out.push(words(b.c));
        break;
      case 'code':
        out.push('a code block');
        break;
      case 'table':
        out.push('a table');
        break;
      case 'list':
        for (const item of b.items) sentences(item, out);
        break;
      case 'quote':
        sentences(b.blocks, out);
        break;
      default:
        break; // a rule or a form has nothing to say
    }
  }
}

function cut(s: string): string {
  if (s.length <= SPOKEN_MAX) return s;
  const head = s.slice(0, SPOKEN_MAX);
  const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
  if (end > SPOKEN_MAX / 2) return head.slice(0, end + 1);
  const space = head.lastIndexOf(' ');
  return (space > 0 ? head.slice(0, space) : head).trim();
}

/** Markdown as words to say: text only; a code block says "a code block"; a link says its words, or "a link" when it
 *  has none of its own; each block ends as a sentence; cut at SPOKEN_MAX at a sentence or word end. */
export function plainForSpeech(markdown: string): string {
  const out: string[] = [];
  sentences(parseMarkdown(markdown), out);
  const text = out
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map(s => (ENDS.test(s) ? s : `${s}.`))
    .join(' ');
  return cut(text);
}

/** Prefixes a spoken reply with "<Bot> says. " for narrator-style attribution. */
export function narratedBy(botName: string, text: string): string {
  const clean = text.trim();
  const who = botName.trim();
  if (!clean) return '';
  if (!who) return clean;
  const prefix = `${who} says`;
  if (clean.toLowerCase().startsWith(prefix.toLowerCase())) return clean;
  return `${prefix}. ${clean}`;
}

/** What an approval is said as: the bot's name and what it wants, never its title, command or arguments. */
export function approvalLine(botName: string, what: string): string {
  return `${botName} ${what}`;
}

/** The newest line, then " And N more." when N > 0. */
export function approvalsLine(lines: string[]): string {
  const newest = lines[lines.length - 1] ?? '';
  const more = lines.length - 1;
  return more > 0 ? `${newest} And ${more} more.` : newest;
}

export interface Queue { now: Utterance | null; waiting: Utterance[] }

/** A reply, the briefing or a sample replaces what plays and drops what waits; an approval waits behind what plays,
 *  or starts when nothing does. Room turns queue behind an active room turn so multi-bot replies are spoken in order.
 *  `stopFirst`: what plays must be stopped before `start` is spoken. */
export function enqueue(q: Queue, u: Utterance): { q: Queue; start: Utterance | null; stopFirst: boolean } {
  if (u.source === 'approval') {
    if (q.now) return { q: { now: q.now, waiting: [...q.waiting, u] }, start: null, stopFirst: false };
    return { q: { now: u, waiting: [] }, start: u, stopFirst: false };
  }
  if (u.source === 'room' && q.now?.source === 'room') {
    return { q: { now: q.now, waiting: [...q.waiting, u] }, start: null, stopFirst: false };
  }
  return { q: { now: u, waiting: [] }, start: u, stopFirst: q.now !== null };
}

/** After `id` ended: the next queued room turn, or the waiting approvals as one utterance, or idle. An end for
 *  anything but `now` changes nothing. */
export function finished(q: Queue, id: string): { q: Queue; start: Utterance | null } {
  if (!q.now || q.now.id !== id) return { q, start: null };
  if (!q.waiting.length) return { q: { now: null, waiting: [] }, start: null };
  const [first, ...rest] = q.waiting;
  if (first.source === 'room') {
    return { q: { now: first, waiting: rest }, start: first };
  }
  const approvals = q.waiting.filter(w => w.source === 'approval');
  const others = q.waiting.filter(w => w.source !== 'approval');
  if (approvals.length) {
    const last = approvals[approvals.length - 1];
    const start: Utterance = { id: last.id, source: 'approval', text: approvalsLine(approvals.map(w => w.text)) };
    return { q: { now: start, waiting: others }, start };
  }
  return { q: { now: first, waiting: rest }, start: first };
}

/** A late answer (a narration, the briefing's words) may start only if nothing newer was asked for since. */
export function isCurrent(token: number, latest: number): boolean {
  return token === latest;
}

/** Today on the computer's clock (`GET /briefings`, each item's `today`). */
export interface Today { slot: string | null; until: string; sonos_played: boolean }

/** The computer's date in `today.until`, the key for "played automatically today on this phone". */
export function briefingDate(today: Today): string {
  return today.until.slice(0, 10);
}

/** Whether to play the morning briefing on opening the app: on, the computer's slot passed and noon not yet, Sonos
 *  did not play it and is not making or playing it now (`state` idle), it has not played on this phone today, and the
 *  phone is not on silent or Do Not Disturb. */
export function briefingDue(a: {
  onOpen: boolean; enabled: boolean; state: string | undefined; today: Today | undefined; nowMs: number;
  playedOn: string | null; quiet: boolean;
}): boolean {
  const t = a.today;
  if (!a.onOpen || !a.enabled || a.state !== 'idle' || !t || !t.slot || t.sonos_played || a.quiet) return false;
  const slot = Date.parse(t.slot);
  const until = Date.parse(t.until);
  if (Number.isNaN(slot) || Number.isNaN(until)) return false;
  return slot <= a.nowMs && a.nowMs < until && a.playedOn !== briefingDate(t);
}

/** A reply is read only with the switch on, its chat on screen, and the message sent from this phone. */
export function shouldReadReply(a: { on: boolean; viewingBot: string | null; botId: string; startedHere: boolean }): boolean {
  return a.on && a.startedHere && a.viewingBot === a.botId;
}
