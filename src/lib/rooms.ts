// Rooms: a named group of bots that take turns, one holding the floor at a time (GET /rooms, GET /rooms/{id}/turn,
// POST /rooms, PUT /rooms/{id}/members, POST /rooms/{id}/posts, the room's conversations, archive and delete). A post's
// text is the user's or a bot's and is shown as a chat message shows it; names come from the bots list.

import type { Approval } from './approvals';
import { shownText, type Live } from './chat';

export interface RoomAttachment { id: string; title: string; name: string }

export interface RoomPost {
  id: string;
  author: string; // 'user' or a bot id
  text: string;
  at: string;
  attachments: RoomAttachment[];
  reply_to: string; // the post id this one answers, else ''
  mentions: string[];
}

export interface RoomConversation { id: string; title: string; updated_at: string; posts: number }

export interface Room {
  id: string;
  name: string;
  members: string[];
  active_speaker: string;
  speaking: string; // the bot of the open turn, else ''
  session: string; // the open turn's session, else ''
  lead: string;
  topic: string;
  archived: boolean;
  last_active: string;
  conversation_id: string;
  conversations: RoomConversation[];
  posts: RoomPost[];
}

export interface BotLike { id: string; name: string; closed?: boolean; narrates?: boolean; tunes_skills?: boolean; tunes_prompts?: boolean }

export const MIN_MEMBERS = 2;
export const MAX_MEMBERS = 6;
export const NAME_MAX = 80;
export const ASSISTANT = 'personal-assistant';
export const POLL_BUSY_MS = 2_000;
export const POLL_IDLE_MS = 10_000;
/** How the computer starts the lead's post that hands files to a room. */
export const FILES_HEADER = 'Files from our chat:';
export const NOBODY_ANSWERS = 'No bot will answer this. Mention one with @.';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function readRoom(body: unknown): Room | null {
  const r = obj(body);
  if (!str(r.id)) return null;
  const turn = obj(r.open_turn);
  return {
    id: str(r.id), name: str(r.name) || 'A room', members: list(r.members).filter((m): m is string => typeof m === 'string'),
    active_speaker: str(r.active_speaker), speaking: str(turn.speaker), session: str(turn.task_session),
    lead: str(r.lead), topic: str(r.topic), archived: r.archived === true, last_active: str(r.last_active),
    conversation_id: str(r.conversation_id),
    conversations: list(r.conversations).map(obj).filter(c => str(c.id)).map(c => ({
      id: str(c.id), title: str(c.title), updated_at: str(c.updated_at), posts: typeof c.posts === 'number' ? c.posts : 0,
    })),
    posts: list(r.posts).map(obj).filter(p => str(p.id)).map(p => ({
      id: str(p.id), author: str(p.author) || 'user', text: str(p.text), at: str(p.at),
      attachments: list(p.attachments).map(obj).filter(a => str(a.id)).map(a => ({ id: str(a.id), title: str(a.title), name: str(a.name) })),
      reply_to: str(p.reply_to), mentions: list(p.mentions).filter((m): m is string => typeof m === 'string'),
    })),
  };
}

export const readRooms = (body: unknown): Room[] => list(body).map(readRoom).filter((r): r is Room => !!r);

/** Active rooms and archived rooms, each in the computer's order (most recently active first). */
export function groupRooms(rooms: Room[]): { active: Room[]; archived: Room[] } {
  return { active: rooms.filter(r => !r.archived), archived: rooms.filter(r => r.archived) };
}

export const nameOf = (bots: BotLike[], id: string): string =>
  id === 'user' ? 'You' : bots.find(b => b.id === id)?.name || (id === ASSISTANT ? 'ZenBot' : id);

export const membersLine = (room: Room, bots: BotLike[]): string => room.members.map(m => nameOf(bots, m)).join(', ');

/** Who is speaking, or that the floor is open. */
export function floorLine(room: Room, bots: BotLike[]): string {
  if (room.speaking) return `${nameOf(bots, room.speaking)} is working…`;
  if (room.active_speaker) return `${nameOf(bots, room.active_speaker)} has the floor`;
  return 'The floor is open';
}

/** The bots that may be in a room: the computer refuses closed bots, the Narrator, SkillTuner and PromptTuner. */
export const roomBots = <B extends BotLike>(bots: B[]): B[] => bots.filter(b => !b.closed && !b.narrates && !b.tunes_skills && !b.tunes_prompts);

/** Ticking a bot on or off; never more than MAX_MEMBERS. */
export function toggleMember(members: string[], id: string): string[] {
  if (members.includes(id)) return members.filter(m => m !== id);
  return members.length >= MAX_MEMBERS ? members : [...members, id];
}

/** Why a room cannot be saved yet, or ''. The computer checks again. */
export function roomProblem(name: string | null, members: string[]): string {
  if (name !== null) {
    if (!name.trim()) return 'Give the room a name.';
    if (name.trim().length > NAME_MAX) return `Keep the name to ${NAME_MAX} characters.`;
  }
  if (members.length < MIN_MEMBERS) return `Pick at least ${MIN_MEMBERS} bots.`;
  if (members.length > MAX_MEMBERS) return `A room holds at most ${MAX_MEMBERS} bots.`;
  return '';
}

/** The conversation picker's line for one conversation. */
export function conversationLabel(c: RoomConversation, index: number, total: number): string {
  if (c.title) return c.title;
  return index === 0 ? 'Newest conversation' : `Conversation ${total - index}`;
}

/** "3:12 PM" today, else "18 Nov, 3:12 PM", in the phone's clock. */
export function postTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? time : `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}, ${time}`;
}

/** The computer's refusals, in the phone's words where it has one; otherwise as they come. */
export function refusalText(detail: string): string {
  if (/^a room holds (\d+) to (\d+) bots/.test(detail)) {
    const [, a, b] = /^a room holds (\d+) to (\d+) bots/.exec(detail)!;
    return `A room holds ${a} to ${b} bots.`;
  }
  if (detail === 'room is busy') return 'A bot is working in this room. Wait for it to finish, then delete it.';
  if (detail.startsWith('closed bots cannot join a room')) return 'One of those bots works on its own and cannot join a room.';
  if (detail.startsWith('a room carries text only')) return 'That message was not posted: it looks like it holds a secret, and a room never carries one.';
  if (detail.startsWith('no room')) return 'This room is no longer on your computer.';
  return detail;
}

/** The draft with "@<bot id> " added: at the start of an empty draft, else after a space. */
export function withMention(draft: string, id: string): string {
  const tag = `@${id} `;
  if (draft.includes(`@${id}`)) return draft;
  if (!draft) return tag;
  return /\s$/.test(draft) ? draft + tag : `${draft} ${tag}`;
}

/** The post's lines without code-fence lines and without any question form. */
function proseLines(text: string): string[] {
  const out: string[] = [];
  let form = ''; // the fence that opened the form being skipped
  for (const line of text.split('\n')) {
    const [, fence = '', lang = ''] = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/.exec(line) ?? [];
    if (form) {
      if (fence.startsWith(form) && !lang) form = '';
    } else if (lang === 'question-form') form = fence;
    else if (!fence) out.push(line);
  }
  return out;
}

/** One line without the marks that open it and the paired emphasis around its words. */
function unmarked(line: string): string {
  const code: string[] = []; // code spans are set aside: what is in them is not emphasis
  return line.trim()
    .replace(/^(?:(?:#{1,6}|[-*])(?:\s+|$)|>\s*)+/, '')
    .replace(/`([^`]+)`/g, (_, inner: string) => `\u0000${code.push(inner) - 1}\u0000`)
    .replace(/\*\*(?!\s)(.*?[^\s])\*\*/g, '$1')
    .replace(/(^|[^\w*])\*(?![\s*])([^*]*?[^\s*])\*(?![\w*])/g, '$1$2')
    .replace(/(^|[^\w])_(?![\s_])([^_]*?[^\s_])_(?!\w)/g, '$1$2')
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => code[Number(i)])
    .trim();
}

/** A post's first line without its Markdown marks, for a one-line preview; '' for a post that is only a form. */
export function firstLine(text: string, max = 80): string {
  const line = proseLines(text).map(unmarked).find(Boolean) ?? '';
  // a cut inside a surrogate pair would leave half a character
  return line.length > max ? `${line.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…` : line;
}

/** The bots that will answer a post: those it mentions, else the one it replies to, else (not a reply) the lead. */
export function answerers(room: Room, bots: BotLike[], text: string, replyTo: string | null): string[] {
  const member = (id: string) => room.members.includes(id);
  let chosen = [...new Set(Array.from(text.matchAll(/@([A-Za-z0-9_-]+)/g), m => m[1]))].filter(member);
  if (!chosen.length) {
    const author = room.posts.find(p => p.id === replyTo)?.author;
    if (author && member(author)) chosen = [author];
    else if (!replyTo && room.lead) chosen = [room.lead];
  }
  // A closed or unknown choice leaves nobody: it does not fall through to the next rule.
  return chosen.filter(id => member(id) && bots.some(b => b.id === id && !b.closed));
}

/** "Replying to <who>: <first line>", without the colon for a post that has no text (files only). */
function replyingTo(who: string, text: string): string {
  const line = firstLine(text);
  return line ? `Replying to ${who}: ${line}` : `Replying to ${who}`;
}

export const replyBar = (bots: BotLike[], post: RoomPost): string => replyingTo(nameOf(bots, post.author), post.text);

/** What a post answers, or '' when it is not a reply. */
export function replyLine(room: Room, bots: BotLike[], post: RoomPost): string {
  if (!post.reply_to) return '';
  const target = room.posts.find(p => p.id === post.reply_to);
  if (!target) return 'Replying to an earlier post';
  return target.author === 'user' ? replyingTo('you', target.text) : replyBar(bots, target);
}

/** The `<name>` of an `Attached: <name> (<path>)` line, read as the computer reads it; null when it is not one. */
function attachedName(line: string): string | null {
  if (!line.startsWith('Attached: ')) return null;
  const rest = line.slice('Attached: '.length).trim().replace(/ \(this model can't see pictures; use your tools on the file\)$/, '').trimEnd();
  if (!rest.endsWith(')')) return null;
  // Right to left to the bracket that opens the closing one: names and paths may hold brackets of their own.
  let depth = 0;
  for (let i = rest.length - 1; i >= 0; i--) {
    if (rest[i] === ')') depth++;
    else if (rest[i] === '(' && --depth === 0) return rest.slice(i + 1, -1).trim() ? rest.slice(0, i).trim() : null;
  }
  return null;
}

/** A post's text; the lead's routed-files post loses the lines its attachments already show. */
export function postText(post: RoomPost, lead: string): string {
  if (post.author !== lead || !post.text.startsWith(`${FILES_HEADER}\n`) || !post.attachments.length) return post.text;
  const titles = new Set(post.attachments.map(a => a.title));
  return post.text.split('\n').filter(line => {
    const name = attachedName(line);
    return name === null || !titles.has(name);
  }).join('\n');
}

/** The owner's answer to the form in a post, or null while it is unanswered. */
export function formAnswer(room: Room, postId: string, formId: string): string | null {
  const answer = room.posts.find(p => p.author === 'user' && p.reply_to === postId && p.text.startsWith(`Form answers (${formId}):`));
  return answer?.text ?? null;
}

export const stoppedLine = (name: string): string => `You stopped ${name}.`;

/** What the room was like when the owner stopped a turn; `ended` is its post count once that turn had gone. */
export interface StopMark { session: string; speaker: string; name: string; conversation: string; posts: number; ended?: number }

export const stopMark = (room: Room, name: string): StopMark =>
  ({ session: room.session, speaker: room.speaking, name, conversation: room.conversation_id, posts: room.posts.length });

/** The mark while it still says something, else null. While the stopped session is the room's, it stays. After that it
 *  stays until a post or a new session, and not at all when the stopped bot's reply arrived anyway. */
export function keptStop(mark: StopMark | null, room: Room): StopMark | null {
  if (!mark || room.conversation_id !== mark.conversation) return null;
  if (room.session) return room.session === mark.session ? mark : null;
  if (mark.ended !== undefined) return room.posts.length === mark.ended ? mark : null;
  return room.posts.slice(mark.posts).some(p => p.author === mark.speaker) ? null : { ...mark, ended: room.posts.length };
}

export type StopPhase = 'stopping' | 'stopped' | null;

/** What the screen says of a stop: `/stop` only asks, so the bot is stopping until its session has gone. */
export function stopPhase(mark: StopMark | null, room: Room): StopPhase {
  const kept = keptStop(mark, room);
  if (!kept) return null;
  return room.session === kept.session ? 'stopping' : 'stopped';
}

/** The line beside the Stop button while a turn is open. */
export const turnLine = (room: Room, bots: BotLike[], phase: StopPhase): string =>
  phase === 'stopping' ? `Stopping ${nameOf(bots, room.speaking)}…` : floorLine(room, bots);

/** Why an open question form cannot be answered now; undefined leaves the card's own sentence. */
export function closedNote(working: boolean, online: boolean, offline: string): string | undefined {
  if (!online) return offline;
  return working ? 'You can answer when the bot has finished.' : undefined;
}

/** The Chat tab's last row under Rooms. `null` is not read yet: New room shows only once a read found none. */
export const roomsLink = (rooms: Room[] | null) =>
  rooms && !rooms.length
    ? ({ label: 'New room', path: '/rooms/edit' } as const)
    : ({ label: 'All rooms', path: '/rooms' } as const);

/** The request the approvals list knows of for a turn whose live view has shown nothing of its own yet. The list may
 *  still say pending of one the view has already seen decided. */
export function fallbackApproval(pending: Approval[], session: string, live: Live | null): Approval | undefined {
  if (!session || live?.approvalId || live?.steps.length || (live && shownText(live))) return undefined;
  return pending.find(a => a.session_id === session && a.state === 'pending' && !live?.decided.some(d => d.id === a.id));
}

/** Home's rows: the first few rooms not archived, each with what is happening in it. */
export function roomRows(
  rooms: Room[], bots: BotLike[], waiting: (session: string) => boolean, max = 5,
): { id: string; name: string; line: string; waits: boolean }[] {
  return groupRooms(rooms).active.slice(0, max).map(r => {
    const waits = !!r.session && waiting(r.session);
    const line = waits ? 'Waiting on your approval.' : r.speaking ? floorLine(r, bots) : membersLine(r, bots);
    return { id: r.id, name: r.name, line, waits };
  });
}
