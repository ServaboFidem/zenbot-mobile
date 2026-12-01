import { groupsOf, initialPick, matchFavorites, nextVolume, nowLine, orderPicked, readFavorites, readRooms, togglePick } from './sonos';

const body = {
  max_volume: 60,
  rooms: [
    { name: 'Kitchen', group: 'Living Room', lead: false, state: 'playing', title: 'Blue Train', artist: 'John Coltrane', volume: 30 },
    { name: 'Living Room', group: 'Living Room', lead: true, state: 'playing', title: 'Blue Train', artist: 'John Coltrane', volume: 40 },
    { name: 'Bedroom', group: 'Bedroom', lead: true, state: 'stopped', volume: null },
    { bad: 1 },
  ],
};

test('reads rooms and groups them, lead first', () => {
  const { rooms, ceiling } = readRooms(body);
  expect(ceiling).toBe(60);
  expect(rooms).toHaveLength(3);
  const gs = groupsOf(rooms);
  expect(gs.map(g => g.lead)).toEqual(['Bedroom', 'Living Room']);
  expect(gs[1].rooms.map(r => r.name)).toEqual(['Living Room', 'Kitchen']);
  expect(nowLine(gs[1])).toBe('Playing: Blue Train · John Coltrane');
  expect(nowLine(gs[0])).toBe('Stopped');
});

test('picks the playing group first; order follows the list', () => {
  const { rooms } = readRooms(body);
  expect(initialPick(rooms).sort()).toEqual(['Kitchen', 'Living Room']);
  expect(initialPick([])).toEqual([]);
  expect(togglePick(['Kitchen'], 'Bedroom')).toEqual(['Kitchen', 'Bedroom']);
  expect(togglePick(['Kitchen'], 'Kitchen')).toEqual([]);
  expect(orderPicked(['Bedroom', 'Gone', 'Kitchen'], rooms)).toEqual(['Kitchen', 'Bedroom']);
});

test('favorites search by every word', () => {
  const favs = readFavorites({ favorites: [{ title: 'Jazz Classics', kind: 'favorite' }, { title: 'Morning Jazz', kind: 'playlist' }, { title: '' }] });
  expect(favs).toHaveLength(2);
  expect(matchFavorites(favs, 'jazz morn').map(f => f.title)).toEqual(['Morning Jazz']);
  expect(matchFavorites(favs, '  ')).toHaveLength(2);
});

test('volume steps stay inside the ceiling', () => {
  expect(nextVolume(50, 5, 60)).toBe(55);
  expect(nextVolume(58, 5, 60)).toBe(60);
  expect(nextVolume(60, 5, 60)).toBeNull();
  expect(nextVolume(70, 5, 60)).toBeNull(); // already louder: can only come down
  expect(nextVolume(70, -5, 60)).toBe(65);
  expect(nextVolume(2, -5, 60)).toBe(0);
  expect(nextVolume(0, -5, 60)).toBeNull();
  expect(nextVolume(null, 5, 60)).toBeNull();
});
