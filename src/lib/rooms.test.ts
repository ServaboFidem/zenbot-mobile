import {
  FILES_HEADER, NOBODY_ANSWERS, answerers, conversationLabel, firstLine, floorLine, formAnswer, groupRooms, membersLine, nameOf, postText,
  readRoom, readRooms, refusalText, replyBar, replyLine, roomBots, roomProblem, roomRows, fallbackApproval, keptStop, stopMark, stoppedLine, toggleMember, withMention, closedNote, roomsLink, stopPhase, turnLine, type RoomPost,
} from './rooms';
import type { Approval } from './approvals';
import { emptyLive } from './chat';

const bots = [{ id: 'personal-assistant', name: 'ZenBot' }, { id: 'cw', name: 'Copywriter' }, { id: 'scout', name: 'Scout', closed: true }, { id: 'nar', name: 'Narrator', narrates: true }, { id: 'pt', name: 'PromptTuner', tunes_prompts: true }];

describe('rooms', () => {
  const room = readRoom({
    id: 'r1', name: 'Trip', members: ['personal-assistant', 'cw'], active_speaker: 'cw', open_turn: { speaker: 'cw', task_session: 's9' },
    lead: 'personal-assistant', archived: false, conversation_id: 'c2',
    conversations: [{ id: 'c2', title: '', posts: 3 }, { id: 'c1', title: 'Flights', posts: 8 }],
    posts: [{ id: 'p1', author: 'user', text: 'Plan it', attachments: [] }, { id: 'p2', author: 'cw', text: 'Done', attachments: [{ id: 'a1', name: 'plan.png' }, {}] }, { text: 'no id' }],
  })!;

  test('reads a room', () => {
    expect(room.speaking).toBe('cw');
    expect(room.session).toBe('s9');
    expect(room.posts.map(p => p.id)).toEqual(['p1', 'p2']);
    expect(room.posts[1].attachments).toHaveLength(1);
    expect(readRoom({ name: 'x' })).toBeNull();
    expect(readRooms([{ id: 'a' }, 'x', { id: 'b', archived: true }]).map(r => r.id)).toEqual(['a', 'b']);
    expect(groupRooms(readRooms([{ id: 'a' }, { id: 'b', archived: true }])).archived.map(r => r.id)).toEqual(['b']);
  });

  test('names and lines', () => {
    expect(nameOf(bots, 'user')).toBe('You');
    expect(nameOf([], 'personal-assistant')).toBe('ZenBot');
    expect(nameOf(bots, 'gone')).toBe('gone');
    expect(membersLine(room, bots)).toBe('ZenBot, Copywriter');
    expect(floorLine(room, bots)).toBe('Copywriter is working…');
    expect(floorLine({ ...room, speaking: '' }, bots)).toBe('Copywriter has the floor');
    expect(floorLine({ ...room, speaking: '', active_speaker: '' }, bots)).toBe('The floor is open');
    expect(conversationLabel(room.conversations[0], 0, 2)).toBe('Newest conversation');
    expect(conversationLabel(room.conversations[1], 1, 2)).toBe('Flights');
    expect(conversationLabel({ ...room.conversations[1], title: '' }, 1, 2)).toBe('Conversation 1');
  });

  test('members: offered bots, the cap and the checks', () => {
    expect(roomBots(bots).map(b => b.id)).toEqual(['personal-assistant', 'cw']);
    expect(toggleMember(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleMember(['a', 'b'], 'a')).toEqual(['b']);
    expect(toggleMember(['a', 'b', 'c', 'd', 'e', 'f'], 'g')).toHaveLength(6);
    expect(roomProblem('', ['a', 'b'])).toBe('Give the room a name.');
    expect(roomProblem('Trip', ['a'])).toBe('Pick at least 2 bots.');
    expect(roomProblem(null, ['a', 'b'])).toBe('');
  });

  test('mentions and refusals', () => {
    expect(withMention('', 'cw')).toBe('@cw ');
    expect(withMention('hi', 'cw')).toBe('hi @cw ');
    expect(withMention('hi ', 'cw')).toBe('hi @cw ');
    expect(withMention('@cw do it', 'cw')).toBe('@cw do it');
    expect(refusalText('a room holds 2 to 6 bots; got 1')).toBe('A room holds 2 to 6 bots.');
    expect(refusalText('room is busy')).toMatch(/Wait for it to finish/);
    expect(refusalText('a room carries text only; refused: secret')).toMatch(/secret/);
    expect(refusalText('something else')).toBe('something else');
  });
});

describe('room rules', () => {
  const bots = [{ id: 'personal-assistant', name: 'ZenBot' }, { id: 'writer', name: 'Writer' }, { id: 'coder', name: 'Coder', closed: true }];
  const post = (p: Partial<RoomPost>): RoomPost => ({ id: 'p', author: 'user', text: '', at: '', attachments: [], reply_to: '', mentions: [], ...p });
  const roomWith = (posts: Partial<RoomPost>[]) => ({
    ...readRoom({ id: 'r1', name: 'Trip', members: ['personal-assistant', 'writer', 'coder'], lead: 'personal-assistant' })!,
    posts: posts.map(post),
  });
  const room = roomWith([{ id: 'p-writer', author: 'writer', text: '## **Draft** ready\nmore' }, { id: 'p-user', author: 'user', text: 'Plan it' }]);

  test('who answers a post', () => {
    expect(answerers(room, bots, 'hi @writer', null)).toEqual(['writer']);
    expect(answerers(room, bots, '@writer @writer @nobody', null)).toEqual(['writer']);
    expect(answerers(room, bots, '@writer then @personal-assistant', null)).toEqual(['writer', 'personal-assistant']);
    expect(answerers(room, bots, 'hi @coder', null)).toEqual([]);
    expect(answerers(room, bots, 'thanks', 'p-writer')).toEqual(['writer']);
    expect(answerers(room, bots, 'thanks', 'p-user')).toEqual([]);
    expect(answerers(room, bots, 'thanks', null)).toEqual(['personal-assistant']);
    expect(answerers({ ...room, lead: '' }, bots, 'thanks', null)).toEqual([]);
    expect(answerers({ ...room, members: ['writer', 'coder'] }, bots, 'thanks', null)).toEqual([]);
    expect(answerers(room, [], 'thanks', null)).toEqual([]);
  });

  test('routed files: lines shown as attachments are dropped from the lead post', () => {
    const files = post({
      id: 'f', author: 'personal-assistant', text: 'Files from our chat:\nAttached: a.png (uploads/chat/x/a.png)\nAttached: old (2).pdf (docs/old (2).pdf)',
      attachments: [{ id: '1', title: 'a.png', name: 'a.png' }],
    });
    expect(postText(files, 'personal-assistant')).toBe('Files from our chat:\nAttached: old (2).pdf (docs/old (2).pdf)');
    expect(postText({ ...files, attachments: [] }, 'personal-assistant')).toBe(files.text);
    expect(postText(files, 'writer')).toBe(files.text);
    expect(postText({ ...files, text: 'Files from our chat:\nAttached: a.png (uploads/chat/x/a.png)' }, 'personal-assistant')).toBe('Files from our chat:');
    // brackets in the title and the path, and the computer's note after a picture the model cannot see
    const odd = post({
      author: 'personal-assistant',
      text: `${FILES_HEADER}\nAttached: Portrait (outdoors) (d (1)/a.png) (this model can't see pictures; use your tools on the file)\nand a note (kept)`,
      attachments: [{ id: '2', title: 'Portrait (outdoors)', name: 'a.png' }],
    });
    expect(postText(odd, 'personal-assistant')).toBe(`${FILES_HEADER}\nand a note (kept)`);
  });

  test('a form answer is the owner reply that starts with the form line', () => {
    expect(formAnswer(roomWith([{ author: 'user', reply_to: 'p1', text: 'what do you mean?' }]), 'p1', 'trip')).toBeNull();
    expect(formAnswer(roomWith([{ author: 'user', reply_to: 'p1', text: 'Form answers (trip):\nWhen: May' }]), 'p1', 'trip')).toBe('Form answers (trip):\nWhen: May');
    expect(formAnswer(roomWith([{ author: 'user', reply_to: 'p1', text: 'Form answers (other):\n…' }]), 'p1', 'trip')).toBeNull();
    expect(formAnswer(roomWith([{ author: 'writer', reply_to: 'p1', text: 'Form answers (trip):\nx' }]), 'p1', 'trip')).toBeNull();
  });

  test('reply fields default', () => {
    expect(readRoom({ id: 'r', posts: [{ id: 'p' }] })!.posts[0]).toMatchObject({ reply_to: '', mentions: [] });
    expect(readRoom({ id: 'r', posts: [{ id: 'p', reply_to: 'q', mentions: ['writer', 3] }] })!.posts[0]).toMatchObject({ reply_to: 'q', mentions: ['writer'] });
  });

  test('first line', () => {
    expect(firstLine('\n  \n> ## **Bold** _and_ `code`\nnext')).toBe('Bold and code');
    expect(firstLine('```\nrun')).toBe('run');
    expect(firstLine('abcdefgh', 5)).toBe('abcd…');
    expect(firstLine('abcde', 5)).toBe('abcde');
    expect(firstLine('')).toBe('');
  });

  test('first line keeps the marks that are part of the words', () => {
    expect(firstLine('see my_file.md and snake_case_name')).toBe('see my_file.md and snake_case_name');
    expect(firstLine('a > b, C# and 2*3*4')).toBe('a > b, C# and 2*3*4');
    expect(firstLine('#1 pick')).toBe('#1 pick');
    expect(firstLine('- **one** *two* _three_ `a_b_`')).toBe('one two three a_b_');
    expect(firstLine('* item')).toBe('item');
    expect(firstLine('use `_x_` here')).toBe('use _x_ here');
  });

  test('first line skips fences and a question form', () => {
    const form = '```question-form\n{"id": "f"}\n```';
    expect(firstLine(form)).toBe('');
    expect(firstLine(`${form}\nThen this`)).toBe('Then this');
    expect(firstLine('```question-form\n{"id": "f"}')).toBe('');
    expect(firstLine('~~~py\nprint(1)\n~~~')).toBe('print(1)');
  });

  test('first line never cuts inside a surrogate pair', () => {
    expect(firstLine('abc\u{1F600}def', 5)).toBe('abc…');
  });

  test('reply bar and reply line', () => {
    expect(replyBar(bots, room.posts[0])).toBe('Replying to Writer: Draft ready');
    expect(replyLine(room, bots, post({}))).toBe('');
    expect(replyLine(room, bots, post({ reply_to: 'p-user' }))).toBe('Replying to you: Plan it');
    expect(replyLine(room, bots, post({ reply_to: 'gone' }))).toBe('Replying to an earlier post');
    expect(replyLine(room, bots, post({ reply_to: 'p-writer' }))).toBe('Replying to Writer: Draft ready');
  });

  test('replying to a post with no text ends at the name', () => {
    const files = { ...room, posts: room.posts.map(p => ({ ...p, text: '' })) };
    expect(replyBar(bots, files.posts[0])).toBe('Replying to Writer');
    expect(replyLine(files, bots, post({ reply_to: 'p-writer' }))).toBe('Replying to Writer');
    expect(replyLine(files, bots, post({ reply_to: 'p-user' }))).toBe('Replying to you');
  });

  test('home rows', () => {
    const idle = { ...room, session: '', speaking: '', active_speaker: 'writer' };
    const rooms = [
      { ...idle, id: 'gone', archived: true },
      { ...idle, id: 'waits', speaking: 'writer', session: 's1' },
      { ...idle, id: 'busy', speaking: 'writer', session: 's2' },
      { ...idle, id: 'idle' },
    ];
    const rows = roomRows(rooms, bots, s => s === 's1' || s === '');
    expect(rows).toEqual([
      { id: 'waits', name: 'Trip', line: 'Waiting on your approval.', waits: true },
      { id: 'busy', name: 'Trip', line: 'Writer is working…', waits: false },
      { id: 'idle', name: 'Trip', line: 'ZenBot, Writer, Coder', waits: false },
    ]);
    expect(roomRows(rooms, bots, () => false, 1).map(r => r.id)).toEqual(['waits']);
    expect(roomRows(Array.from({ length: 7 }, (_, i) => ({ ...idle, id: `${i}` })), bots, () => false)).toHaveLength(5);
  });

  test('fixed wording', () => {
    expect(NOBODY_ANSWERS).toBe('No bot will answer this. Mention one with @.');
    expect(stoppedLine('Writer')).toBe('You stopped Writer.');
  });
});

describe('the stopped line', () => {
  const at = (over: Record<string, unknown> = {}) => readRoom({
    id: 'r', conversation_id: 'c1', posts: [{ id: 'p1' }], open_turn: { speaker: 'cw', task_session: 's1' }, ...over,
  })!;
  const mark = stopMark(at(), 'Writer');
  const gone = (posts: { id: string; author?: string }[] = [{ id: 'p1' }]) => at({ open_turn: null, posts });

  it('says stopping while the stopped session is still the room\'s, whatever is posted', () => {
    expect(stopPhase(mark, at())).toBe('stopping');
    expect(stopPhase(mark, at({ posts: [{ id: 'p1' }, { id: 'p2' }] }))).toBe('stopping');
    expect(keptStop(mark, at())).toBe(mark);
  });
  it('says stopped once the session has gone', () => {
    expect(stopPhase(mark, gone())).toBe('stopped');
    expect(stopPhase(mark, gone([{ id: 'p1' }, { id: 'p2', author: 'user' }]))).toBe('stopped');
  });
  it('says nothing when the stopped bot\'s reply arrived anyway', () => {
    expect(stopPhase(mark, gone([{ id: 'p1' }, { id: 'p2', author: 'cw' }]))).toBeNull();
  });
  it('goes with a post after it showed, a new session or another conversation', () => {
    const shown = keptStop(mark, gone())!;
    expect(keptStop(shown, gone())).toBe(shown);
    expect(stopPhase(shown, gone([{ id: 'p1' }, { id: 'p2', author: 'user' }]))).toBeNull();
    expect(stopPhase(mark, at({ open_turn: { speaker: 'cw', task_session: 's2' } }))).toBeNull();
    expect(stopPhase(mark, at({ open_turn: null, conversation_id: 'c2' }))).toBeNull();
    expect(stopPhase(null, at())).toBeNull();
  });
  it('words the line above the composer', () => {
    expect(turnLine(at(), bots, null)).toBe('Copywriter is working…');
    expect(turnLine(at(), bots, 'stopping')).toBe('Stopping Copywriter…');
  });
});

describe('small rules of the screens', () => {
  it('says why a form cannot be answered', () => {
    expect(closedNote(true, true, 'Offline.')).toBe('You can answer when the bot has finished.');
    expect(closedNote(false, false, 'Offline.')).toBe('Offline.');
    expect(closedNote(true, false, 'Offline.')).toBe('Offline.');
    expect(closedNote(false, true, 'Offline.')).toBeUndefined();
  });
  it('offers New room only once a read found none', () => {
    expect(roomsLink(null)).toEqual({ label: 'All rooms', path: '/rooms' });
    expect(roomsLink([])).toEqual({ label: 'New room', path: '/rooms/edit' });
    expect(roomsLink([readRoom({ id: 'r' })!])).toEqual({ label: 'All rooms', path: '/rooms' });
  });
});

describe('the approval from the list', () => {
  const ask = (id: string, session_id = 's1', state = 'pending') => ({ id, session_id, state }) as Approval;
  const all = [ask('other', 's2'), ask('old', 's1', 'approved'), ask('a1'), ask('a2')];

  it('is the first pending one of the session, before and after the live view starts', () => {
    expect(fallbackApproval(all, 's1', null)?.id).toBe('a1');
    expect(fallbackApproval(all, 's1', emptyLive())?.id).toBe('a1');
    expect(fallbackApproval(all, '', null)).toBeUndefined();
    expect(fallbackApproval(all, 's3', null)).toBeUndefined();
  });
  it('is nothing once the live view has its own request, steps or text', () => {
    expect(fallbackApproval(all, 's1', { ...emptyLive(), approvalId: 'a1' })).toBeUndefined();
    expect(fallbackApproval(all, 's1', { ...emptyLive(), steps: [{ key: 'k', tool: 'shell', detail: '', done: false, ok: false }] })).toBeUndefined();
    expect(fallbackApproval(all, 's1', { ...emptyLive(), text: 'Done.' })).toBeUndefined();
    expect(fallbackApproval(all, 's1', { ...emptyLive(), stream: 'Do' })).toBeUndefined();
  });
  it('passes over one the live view has seen decided, though the list still says pending', () => {
    const live = { ...emptyLive(), decided: [{ id: 'a1', state: 'rejected', title: '' }] };
    expect(fallbackApproval(all, 's1', live)?.id).toBe('a2');
    expect(fallbackApproval([ask('a1')], 's1', live)).toBeUndefined();
  });
});
