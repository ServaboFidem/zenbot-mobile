import {
  conversationLabel, floorLine, groupRooms, membersLine, nameOf, readRoom, readRooms, refusalText, roomBots, roomProblem, toggleMember, withMention,
} from './rooms';

const bots = [{ id: 'personal-assistant', name: 'ZenBot' }, { id: 'cw', name: 'Copywriter' }, { id: 'scout', name: 'Scout', closed: true }, { id: 'nar', name: 'Narrator', narrates: true }];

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
