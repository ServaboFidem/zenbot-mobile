// Rooms: a named group of bots that take turns, one holding the floor at a time (GET /rooms, GET /rooms/{id}/turn,
// POST /rooms, PUT /rooms/{id}/members, POST /rooms/{id}/posts, the room's conversations, archive and delete). A post's
// text is the user's or a bot's and is shown as a chat message shows it; names come from the bots list.

export interface RoomAttachment { id: string; title: string; name: string }

export interface RoomPost {
  id: string;
  author: string; // 'user' or a bot id
  text: string;
  at: string;
  attachments: RoomAttachment[];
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

export interface BotLike { id: string; name: string; closed?: boolean; narrates?: boolean; tunes_skills?: boolean }

export const MIN_MEMBERS = 2;
export const MAX_MEMBERS = 6;
export const NAME_MAX = 80;
export const ASSISTANT = 'personal-assistant';
export const POLL_BUSY_MS = 2_000;
export const POLL_IDLE_MS = 10_000;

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

/** The bots that may be in a room: the computer refuses closed bots, the Narrator and SkillTuner. */
export const roomBots = <B extends BotLike>(bots: B[]): B[] => bots.filter(b => !b.closed && !b.narrates && !b.tunes_skills);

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
