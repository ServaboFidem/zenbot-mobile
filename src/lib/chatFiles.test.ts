import {
  addChips, afterSend, blindLine, chipRefused, chipUploaded, DOCUMENT_MAX, DOCUMENT_SUFFIXES, fitSize, holdLine,
  MAX_FILES, NO_CAMERA, NOT_ADDED, pickedKind, precheck, REFUSED, removeChip, saveFormat, sendable, sizeLabel,
  stillSendable, TOO_LARGE, TOO_MANY, TOO_MANY_PICTURES, UNREADABLE, uploadName, WAIT_UPLOADS,
  type Chip, type Picked,
} from './chatFiles';

const pic = (over: Partial<Picked> = {}): Picked => ({ uri: 'file:///a.jpg', name: 'a.jpg', type: 'image/jpeg', size: 1000, ...over });
const doc = (over: Partial<Picked> = {}): Picked => pic({ uri: 'file:///a.pdf', name: 'a.pdf', type: 'application/pdf', ...over });
/** One ready chip per kind given, in order. */
const ready = (...kinds: string[]): Chip[] =>
  kinds.reduce<Chip[]>((chips, kind, i) => {
    const next = addChips(chips, [kind === 'image' ? pic() : doc()]);
    return chipUploaded(next, next[next.length - 1].key, { id: `id${i}`, kind });
  }, []);

test('sentences and the desktop suffixes', () => {
  expect([REFUSED, TOO_LARGE, TOO_MANY, TOO_MANY_PICTURES, WAIT_UPLOADS, UNREADABLE, NOT_ADDED, NO_CAMERA]).toEqual([
    "ZenBot can't work with this kind of file yet.",
    'This file is too large.',
    'At most 10 files a message.',
    'At most 4 pictures a message.',
    'Wait for the files to finish uploading.',
    'That file could not be read.',
    "Can't reach ZenBot. The file was not added.",
    'ZenBot needs the camera to take a photo. Allow it in Android settings.',
  ]);
  expect(DOCUMENT_SUFFIXES).toEqual(['.csv', '.docx', '.epub', '.json', '.markdown', '.md', '.pdf', '.pptx', '.text', '.txt', '.xlsx']);
});

test('kinds', () => {
  expect(pickedKind(pic())).toBe('convert');
  expect(pickedKind(pic({ name: 'IMG_1.HEIC', type: 'image/heic' }))).toBe('convert');
  expect(pickedKind(pic({ name: 'IMG_1.heif', type: 'IMAGE/HEIF' }))).toBe('convert');
  expect(pickedKind(pic({ name: 'x.webp', type: 'image/webp' }))).toBe('asis');
  expect(pickedKind(pic({ name: 'x.WEBP', type: '' }))).toBe('asis');
  expect(pickedKind(pic({ name: 'x.gif', type: 'image/gif' }))).toBeNull();
  expect(pickedKind(pic({ name: 'x.gif', type: '' }))).toBeNull();
  expect(pickedKind(pic({ name: 'notes.PDF', type: 'application/octet-stream' }))).toBe('document');
  expect(pickedKind(pic({ name: 'notes.md', type: 'text/x-unheard-of' }))).toBe('document');
  expect(pickedKind(pic({ name: 'shot.png', type: '' }))).toBe('convert');
  expect(pickedKind(pic({ name: 'page.html', type: 'text/html' }))).toBeNull();
  expect(pickedKind(pic({ name: 'x.jpg', type: 'text/html' }))).toBeNull();
  expect(pickedKind(pic({ name: 'noname', type: '' }))).toBeNull();
});

test('a type that names a property every object has is an unknown type', () => {
  expect(pickedKind(pic({ name: 'x.pdf', type: 'constructor' }))).toBe('document');
  expect(pickedKind(pic({ name: 'x.bin', type: 'constructor' }))).toBeNull();
});

test('precheck', () => {
  expect(precheck(doc({ size: DOCUMENT_MAX }))).toBeNull();
  expect(precheck(doc({ size: 20_000_001 }))).toBe(TOO_LARGE);
  expect(precheck(pic({ size: 80_000_000 }))).toBeNull(); // a photo is fitted before it is sent
  expect(precheck(pic({ name: 'x.webp', type: 'image/webp', size: 50_000_000 }))).toBeNull();
  expect(precheck(pic({ name: 'x.webp', type: 'image/webp', size: 50_000_001 }))).toBe(TOO_LARGE);
  expect(precheck(pic({ name: 'x.gif', type: 'image/gif' }))).toBe(REFUSED);
});

test('upload names', () => {
  expect(uploadName(pic({ name: 'IMG_1.HEIC', type: 'image/heic' }))).toBe('IMG_1.jpg');
  expect(uploadName(pic({ name: 'shot.png', type: 'image/png' }))).toBe('shot.png');
  expect(uploadName(pic({ name: 'shot', type: 'image/png' }))).toBe('shot.png');
  expect(uploadName(pic({ name: '', type: 'image/jpeg' }))).toBe('photo.jpg');
  expect(uploadName({ uri: 'x', name: '', type: 'image/png', size: 1 })).toBe('photo.png');
  expect(uploadName(pic({ name: '.png', type: 'image/png' }))).toBe('photo.png'); // a suffix and no name
  expect(uploadName(pic({ name: 'sticker', type: 'image/webp' }))).toBe('sticker.webp');
  expect(uploadName(pic({ name: 'x.webp', type: 'image/webp' }))).toBe('x.webp');
  expect(uploadName(pic({ name: '', type: 'image/webp' }))).toBe('picture.webp');
  expect(uploadName(pic({ name: 'notes.pdf', type: 'application/pdf' }))).toBe('notes.pdf');
});

test('save format', () => {
  expect(saveFormat(pic({ name: 'shot', type: 'image/PNG' }))).toBe('png');
  expect(saveFormat(pic({ name: 'shot.PNG', type: '' }))).toBe('png');
  expect(saveFormat(pic({ name: 'shot.png', type: 'application/octet-stream' }))).toBe('png');
  expect(saveFormat(pic({ name: 'shot.png', type: 'image/jpeg' }))).toBe('jpeg');
  expect(saveFormat(pic({ name: 'IMG_1.heic', type: 'image/heic' }))).toBe('jpeg');
});

test('fit size', () => {
  expect(fitSize(4000, 3000)).toEqual({ width: 2048, height: 1536 });
  expect(fitSize(3000, 4000)).toEqual({ width: 1536, height: 2048 });
  expect(fitSize(3000, 1000)).toEqual({ width: 2048, height: 683 });
  expect(fitSize(2048, 100)).toBeNull();
  expect(fitSize(0, 0)).toBeNull();
});

test('a new chip carries what the composer shows', () => {
  const [photo, paper, page] = addChips([], [
    pic({ name: 'IMG_1.HEIC', type: 'image/heic' }),
    doc(),
    pic({ uri: 'file:///p', name: '', type: 'text/html', size: 0 }),
  ]);
  expect(photo).toEqual({ key: photo.key, name: 'IMG_1.jpg', size: 1000, uri: 'file:///a.jpg', picture: true, state: 'uploading' });
  expect(paper).toMatchObject({ name: 'a.pdf', picture: false, state: 'uploading' });
  expect(page).toMatchObject({ name: 'file', picture: false, state: 'refused', error: REFUSED });
  expect(new Set([photo.key, paper.key, page.key]).size).toBe(3);
});

test('an 11th file is refused, refused chips do not count', () => {
  const full = addChips([], Array.from({ length: MAX_FILES + 1 }, () => pic({ name: 'IMG.heic', type: 'image/heic' })));
  expect(full.slice(0, MAX_FILES).every(c => c.state === 'uploading')).toBe(true);
  expect(full[MAX_FILES]).toMatchObject({ name: 'IMG.heic', state: 'refused', error: TOO_MANY });

  const nine = addChips([], [pic({ name: 'x.gif', type: 'image/gif' }), ...Array.from({ length: 9 }, () => pic())]);
  expect(addChips(nine, [pic()])[10].state).toBe('uploading');
});

test('an upload answers its chip, ready or refused', () => {
  const [chip] = addChips([], [pic()]);
  const { key } = chip;
  const done = chipUploaded([chip], key, { id: 'f9', kind: 'image' });
  expect(done).toEqual([{ key, name: 'a.jpg', size: 1000, uri: 'file:///a.jpg', picture: true, state: 'ready', id: 'f9', kind: 'image' }]);
  expect(chipRefused([chip], key, 'Animated pictures are not taken.')[0]).toEqual(
    { key, name: 'a.jpg', size: 1000, uri: 'file:///a.jpg', picture: true, state: 'refused', error: 'Animated pictures are not taken.' });
  expect(chipRefused([chip], key)[0]).toMatchObject({ error: REFUSED });
});

test('chipUploaded leaves a removed chip gone', () => {
  const [first, second] = addChips([], [pic(), doc()]);
  const left = removeChip([first, second], first.key);
  expect(chipUploaded(left, first.key, { id: 'x', kind: 'image' })).toEqual([second]);
  expect(chipRefused(left, first.key, 'late')).toEqual([second]);
});

test('holdLine', () => {
  expect(holdLine(addChips([], [pic()]))).toBe(WAIT_UPLOADS);
  expect(holdLine(ready('image', 'image', 'image', 'image', 'image'))).toBe(TOO_MANY_PICTURES);
  expect(holdLine(ready('image', 'image', 'image', 'image', 'document'))).toBeNull();
  expect(holdLine([])).toBeNull();
});

test('sendable names the ready ids and counts the pictures', () => {
  const chips = addChips(ready('image', 'document'), [pic(), pic({ name: 'x.gif', type: 'image/gif' })]);
  expect(sendable(chips)).toEqual({ held: true, ids: ['id0', 'id1'], pictures: 1 });
});

test('stillSendable drops ids whose chip went and ignores chips added since', () => {
  const chips = ready('image', 'document');
  const captured = sendable(chips).ids;
  const added = addChips(removeChip(chips, chips[0].key), [doc()]);
  const later = chipUploaded(added, added[added.length - 1].key, { id: 'new', kind: 'document' });
  expect(stillSendable(captured, later)).toEqual(['id1']);
});

test('afterSend clears sent and refused chips, keeps uploading and other ready ones', () => {
  const chips = addChips(ready('image', 'document'), [pic({ name: 'x.gif', type: 'image/gif' }), pic()]);
  expect(afterSend(chips, ['id0'])).toEqual([chips[1], chips[3]]);
});

test('blindLine', () => {
  const line = "Ada's model can't see pictures. It can still work with the file.";
  const picture = ready('image');
  expect(blindLine({ name: 'Ada', sees_images: false }, picture)).toBe(line);
  expect(blindLine({ name: 'Ada', sees_images: null }, picture)).toBe(line);
  expect(blindLine({ name: 'Ada' }, picture)).toBe(line);
  expect(blindLine({ name: 'Ada', sees_images: true }, picture)).toBeNull();
  expect(blindLine({ name: 'Ada', sees_images: false }, ready('document'))).toBeNull();
  expect(blindLine({ name: 'Ada', sees_images: false }, addChips([], [pic()]))).toBeNull();
  expect(blindLine(null, picture)).toBeNull();
});

test('sizeLabel', () => {
  expect(sizeLabel(1)).toBe('1 byte');
  expect(sizeLabel(512)).toBe('512 bytes');
  expect(sizeLabel(2048)).toBe('2 KB');
  expect(sizeLabel(1_258_291)).toBe('1.2 MB');
});

test('a picture type a provider spells its own way goes by the suffix', () => {
  expect(pickedKind(pic({ name: 'photo.jpg', type: 'image/jpg' }))).toBe('convert');
  const png = pic({ name: 'a.png', type: 'image/x-png' });
  expect(pickedKind(png)).toBe('convert');
  expect(saveFormat(png)).toBe('png');
  expect(uploadName(png)).toBe('a.png');
  expect(pickedKind(pic({ name: 'a.bmp', type: 'image/bmp' }))).toBeNull();
  expect(pickedKind(pic({ name: 'a.jpg', type: 'image/gif' }))).toBeNull();
});
