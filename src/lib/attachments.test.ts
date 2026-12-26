import {
  CANT_GET, CANT_SHOW, cacheName, downloadLine, fileTap, GETTING, GONE, largePath, nextName, NO_APP, SAVED, tapFor, thumbPath,
  uploadPath, viewerFor, viewerForUpload,
} from './attachments';

test('sentences', () => {
  expect([GETTING, CANT_GET, GONE, NO_APP, SAVED, CANT_SHOW]).toEqual([
    'Getting the file…',
    "Can't get the file. Try again.",
    'The file is gone.',
    'No app on this phone opens this kind of file.',
    'Saved to the folder you chose.',
    "Can't show this picture.",
  ]);
});

test('cacheName', () => {
  expect(cacheName('../../etc/passwd', 'file')).toBe('_.._etc_passwd'); // no slash survives, no leading dot
  expect(cacheName('.hidden', 'file')).toBe('hidden');
  expect(cacheName('', 'file')).toBe('file');
  expect(cacheName('...', 'file')).toBe('file');
  const long = cacheName('a'.repeat(300) + '.pdf', 'file');
  expect(long).toHaveLength(120);
  expect(long.endsWith('.pdf')).toBe(true);
  expect(cacheName('Q3 report (final).pdf', 'file')).toBe('Q3 report _final_.pdf');
  // what follows a dot far from the end is not a suffix worth keeping
  expect(cacheName('a.' + 'b'.repeat(300), 'file')).toBe('a.' + 'b'.repeat(118));
});

test('taps', () => {
  expect((['picture', 'file', 'page', 'design'] as const).map(tapFor)).toEqual(['view', 'actions', null, null]);
  expect(fileTap({ id: '1', name: 'cat.jpg', kind: 'image' })).toBe('view');
  expect(fileTap({ id: '2', name: 'a.pdf', kind: 'document' })).toBe('actions');
});

test('paths', () => {
  expect(uploadPath('a b/c?')).toBe('/uploads/a%20b%2Fc%3F');
  expect(thumbPath('/files/cat.png')).toBe('/files/cat.png?w=960');
  expect(largePath('/files/cat.png')).toBe('/files/cat.png?w=2560');
  expect(viewerFor('/files/cat.png', 'cat.png')).toEqual({ show: '/files/cat.png?w=2560', original: '/files/cat.png', name: 'cat.png' });
  // the owner's upload was already fitted by the phone, so there is nothing to scale down
  expect(viewerForUpload({ id: 'f 1', name: 'me.jpg', kind: 'image' })).toEqual({ show: '/uploads/f%201', original: '/uploads/f%201', name: 'me.jpg' });
});

test('downloadLine', () => {
  expect(downloadLine(404)).toBe(GONE);
  expect(downloadLine(500)).toBe(CANT_GET);
  expect(downloadLine(null)).toBe(CANT_GET);
});

test('nextName', () => {
  expect(nextName('a.pdf', 2)).toBe('a (2).pdf');
  expect(nextName('notes', 3)).toBe('notes (3)');
  // a leading dot starts a name, not a suffix
  expect(nextName('.env', 2)).toBe('.env (2)');
  expect(nextName('a.tar.gz', 9)).toBe('a.tar (9).gz');
});
