// The rules for a bot's conversations: what each is called, the rows that list them, and which one the chat shows.
// Pure, so it tests without a phone.

import { ownerOf, type SessionBrief } from './sessions';
import { clock } from './time';

/** A conversation as the computer lists it. `owner` is the bot, in a list across bots. */
export interface ConversationBrief { id: string; title: string; created_at: string; updated_at: string; exchanges: number; owner?: string }
export interface BotConversations { current: string | null; conversations: ConversationBrief[] }

export const NEW_TITLE = 'New conversation';
export const NEW_NOTE = 'Same bot, nothing said yet';
export const COULD_NOT_OPEN = 'That conversation could not be opened.';
export const RECENT_LIMIT = 10;

export function conversationTitle(c: { title?: string | null } | null | undefined): string {
  return c?.title?.trim() || NEW_TITLE;
}

/** The shown conversation's title for the thread's header; empty while it has no title and nothing in it. */
export function shownTitle(shown: { title?: string; exchanges: unknown[] } | null): string {
  return shown?.title?.trim() || shown?.exchanges.length ? conversationTitle(shown) : '';
}

/** When it was last used: a time today, a short date otherwise, empty when unknown. */
export function conversationWhen(c: { updated_at?: string; created_at?: string } | null | undefined, now = new Date()): string {
  const d = new Date(c?.updated_at || c?.created_at || '');
  if (Number.isNaN(d.getTime())) return '';
  return d.toDateString() === now.toDateString()
    ? `today ${clock(d)}`
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function countLine(n: number): string {
  if (!(n > 0)) return 'No messages yet';
  return `${n} ${n === 1 ? 'message' : 'messages'}`;
}

const joined = (...parts: string[]) => parts.filter(Boolean).join(' · ');

/** A row of the sheet that switches conversations. */
export interface PickerRow { key: string; label: string; note: string; current: boolean }

export function pickerRows(list: ConversationBrief[], shownId: string | null, statusOf: (conversationId: string) => string, now = new Date()): PickerRow[] {
  return list.map(c => ({
    key: c.id,
    label: conversationTitle(c),
    note: joined(countLine(c.exchanges), conversationWhen(c, now), statusOf(c.id)),
    current: c.id === shownId,
  }));
}

export interface RecentRow { key: string; botId: string; conversationId: string; title: string; meta: string }

/** `nameOf` answers null for a bot the phone does not offer; its conversations are left out. */
export function recentRows(list: ConversationBrief[], nameOf: (botId: string) => string | null, now = new Date()): RecentRow[] {
  return list.flatMap(c => {
    const name = c.owner ? nameOf(c.owner) : null;
    if (!c.owner || name === null) return [];
    return [{ key: c.id, botId: c.owner, conversationId: c.id, title: conversationTitle(c), meta: joined(name, countLine(c.exchanges), conversationWhen(c, now)) }];
  });
}

/** Whether the shown conversation must be made current before a send: the computer has moved on to another. */
export function mustMakeCurrent(shownId: string | null, list: BotConversations | null): boolean {
  return !!shownId && !!list && list.current !== shownId;
}

/** Whether a conversation just read is still the one to show. */
export function keepsRead(readId: string, shownId: string | null): boolean {
  return readId === shownId;
}

export function canStartNew(shown: { exchanges: unknown[] } | null): boolean {
  return !!shown?.exchanges.length;
}

/** The chat that opening a session leads to. A room turn and a task with no conversation have none. */
export function chatTarget(s: SessionBrief, canShow: (botId: string) => boolean): { botId: string; conversationId: string } | null {
  const botId = ownerOf(s);
  if (s.room_id || !s.conversation_id || !canShow(botId)) return null;
  return { botId, conversationId: s.conversation_id };
}
