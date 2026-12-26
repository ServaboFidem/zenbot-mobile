import {
  canStartNew, chatTarget, conversationTitle, conversationWhen, countLine, keepsRead, mustMakeCurrent, pickerRows, recentRows, shownTitle,
  type ConversationBrief,
} from './conversations';
import type { SessionBrief } from './sessions';
import { clock } from './time';

const now = new Date(2026, 11, 25, 12, 0);
const at = (d: Date) => d.toISOString();
const brief = (over: Partial<ConversationBrief> = {}): ConversationBrief =>
  ({ id: 'c1', title: 'Trip to Lisbon', created_at: at(new Date(2026, 11, 1)), updated_at: at(new Date(2026, 11, 25, 9, 40)), exchanges: 12, ...over });

describe('a title', () => {
  it('is the computer\'s, trimmed', () => expect(conversationTitle({ title: '  Trip  ' })).toBe('Trip'));
  it('reads New conversation when there is none', () => {
    for (const c of [null, undefined, {}, { title: '' }, { title: '   ' }, { title: null }]) expect(conversationTitle(c)).toBe('New conversation');
  });
  it('is left as it is, Markdown and all', () => expect(conversationTitle({ title: '**bold** [x](http://e)' })).toBe('**bold** [x](http://e)'));
});

describe('when', () => {
  it('is a time today', () => expect(conversationWhen(brief(), now)).toBe(`today ${clock(new Date(2026, 11, 25, 9, 40))}`));
  it('is a short date before today', () => expect(conversationWhen(brief({ updated_at: at(new Date(2026, 11, 3, 9, 0)) }), now)).toBe('Dec 3'));
  it('falls back to when it was made', () => expect(conversationWhen({ created_at: at(new Date(2026, 11, 3)) }, now)).toBe('Dec 3'));
  it('is empty when unknown or broken', () => {
    for (const c of [null, {}, { updated_at: 'nonsense' }]) expect(conversationWhen(c, now)).toBe('');
  });
});

it('counts messages in words', () => {
  expect([0, 1, 12, -3, NaN].map(countLine)).toEqual(['No messages yet', '1 message', '12 messages', 'No messages yet', 'No messages yet']);
});

describe('the sheet\'s rows', () => {
  const list = [brief(), brief({ id: 'c2', title: '', exchanges: 0, updated_at: at(new Date(2026, 11, 1)) })];
  it('keeps the computer\'s order and ticks the shown one', () => {
    const rows = pickerRows(list, 'c1', () => '', now);
    expect(rows.map(r => [r.key, r.label, r.current])).toEqual([['c1', 'Trip to Lisbon', true], ['c2', 'New conversation', false]]);
    expect(rows[0].note).toBe(`12 messages · today ${clock(new Date(2026, 11, 25, 9, 40))}`);
    expect(rows[1].note).toBe('No messages yet · Dec 1');
  });
  it('adds what a session there is doing', () => {
    expect(pickerRows(list, null, id => (id === 'c2' ? 'Replying…' : ''), now)[1].note).toBe('No messages yet · Dec 1 · Replying…');
  });
  it('leaves a broken date out', () => expect(pickerRows([brief({ updated_at: 'x', created_at: 'x' })], null, () => '', now)[0].note).toBe('12 messages'));
});

describe('the Recent rows', () => {
  const name = (id: string) => (id === 'researcher' ? 'Researcher' : null);
  it('names the bot, the count and when', () => {
    expect(recentRows([brief({ owner: 'researcher' })], name, now)).toEqual([{
      key: 'c1', botId: 'researcher', conversationId: 'c1', title: 'Trip to Lisbon',
      meta: `Researcher · 12 messages · today ${clock(new Date(2026, 11, 25, 9, 40))}`,
    }]);
  });
  it('leaves out a bot the phone does not offer, and a row with no owner', () => {
    expect(recentRows([brief({ owner: 'gone' }), brief({ id: 'c2' })], name, now)).toEqual([]);
  });
});

describe('before a send', () => {
  const list = { current: 'c2', conversations: [] };
  it('makes the shown one current when the computer moved on', () => expect(mustMakeCurrent('c1', list)).toBe(true));
  it('does nothing when they agree, when nothing is shown, or when the list could not be read', () => {
    expect([mustMakeCurrent('c2', list), mustMakeCurrent(null, list), mustMakeCurrent('c1', null)]).toEqual([false, false, false]);
  });
});

it('keeps a read only while its conversation is the shown one', () => {
  expect([keepsRead('c1', 'c1'), keepsRead('c1', 'c2'), keepsRead('c1', null)]).toEqual([true, false, false]);
});

it('offers New only on a conversation that has something in it', () => {
  expect([canStartNew({ exchanges: [{}] }), canStartNew({ exchanges: [] }), canStartNew(null)]).toEqual([true, false, false]);
});

it('titles the shown conversation once it has a title or something in it', () => {
  expect(shownTitle({ title: 'Trip to Lisbon', exchanges: [] })).toBe('Trip to Lisbon');
  expect(shownTitle({ title: '', exchanges: [{}] })).toBe('New conversation');
  expect([shownTitle({ title: ' ', exchanges: [] }), shownTitle(null)]).toEqual(['', '']);
});

describe('the chat a session opens', () => {
  const s = (over: Partial<SessionBrief> = {}): SessionBrief => ({ id: 's1', bot_id: 'helper', task: 't', state: 'running', steps: 0, conversation_id: 'c1', ...over });
  const all = () => true;
  it('is its owner\'s chat at its conversation', () => {
    expect(chatTarget(s({ conversation_owner: 'zen' }), all)).toEqual({ botId: 'zen', conversationId: 'c1' });
    expect(chatTarget(s(), all)).toEqual({ botId: 'helper', conversationId: 'c1' });
  });
  it('is none for a room turn, a task with no conversation, or a bot not offered', () => {
    expect([chatTarget(s({ room_id: 'r' }), all), chatTarget(s({ conversation_id: null }), all), chatTarget(s(), () => false)]).toEqual([null, null, null]);
  });
});
