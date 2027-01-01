import {
  CANT_GET, CANT_SAVE, CANT_SHOW, cacheName, cachePlace, downloadLine, fileTap, GETTING, GONE, isAttachmentPath, isCameraPath, largePath, mimeFor, nextName, NO_APP,
  SAVED, tapFor, thumbPath, uploadPath, viewerFor, viewerForUpload, viewerRoute,
} from './attachments';
import { cameraPath } from './unifi';

test('sentences', () => {
  expect([GETTING, CANT_GET, GONE, NO_APP, SAVED, CANT_SAVE, CANT_SHOW]).toEqual([
    'Getting the file…',
    "Can't get the file. Try again.",
    'The file is gone.',
    'No app on this phone opens this kind of file.',
    'Saved to the folder you chose.',
    "Can't save the file there. Try another folder.",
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

test('cachePlace', () => {
  const a = cachePlace('/conversations/c1/attachments/a1', 'report.md');
  const b = cachePlace('/conversations/c1/attachments/a2', 'report.md');
  expect(a.file).toBe('report.md');
  expect(b.file).toBe('report.md');
  expect(a.folder).not.toBe(b.folder);
  expect(cachePlace('/conversations/c1/attachments/a1', 'report.md')).toEqual(a);
  // a long path differs at its end, which must survive the length limit
  const long = `/rooms/${'r'.repeat(200)}/attachments/`;
  expect(cachePlace(`${long}a1`, 'x').folder).not.toBe(cachePlace(`${long}a2`, 'x').folder);
  for (const place of [a, cachePlace('../..', '../.x'), cachePlace('', ''), cachePlace(`${long}a1`, '/etc/passwd')]) {
    for (const part of [place.folder, place.file]) expect(part).toMatch(/^[^./\\][^/\\]*$/);
  }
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

test('viewerRoute survives the decoding the screen does to its params', () => {
  const p = viewerForUpload({ id: 'f 1', name: '100%25 a%20b.png', kind: 'image' });
  const { pathname, params } = viewerRoute(p);
  expect(pathname).toBe('/picture');
  expect(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, decodeURIComponent(v)]))).toEqual(p);
});

test('isAttachmentPath', () => {
  for (const path of ['/uploads/ab12', uploadPath("a b/c?'"), '/conversations/c1/attachments/a1?w=2560', '/rooms/r%201/attachments/a1']) {
    expect(isAttachmentPath(path)).toBe(true);
  }
  // the first two would name another host once the computer's is put before them
  for (const path of ['@evil.example/uploads/a', '.evil.example/uploads/a', 'https://evil.example/uploads/a', '//evil.example/uploads/a',
    '/uploads/', '/uploads/a/b', '/uploads/a?token=1', '/uploads/a\n', '/vault/secret.png', '']) {
    expect(isAttachmentPath(path)).toBe(false);
  }
  // dot segments, which a URL resolves to another route on the computer; `%2e` is a dot there too
  for (const path of ['/uploads/.', '/uploads/..', '/uploads/..?w=2560', '/uploads/%2e%2E', '/uploads/.%2e', '/conversations/c1/attachments/%2e%2e',
    '/conversations/../attachments/x', '/rooms/%2E/attachments/x']) {
    expect(isAttachmentPath(path)).toBe(false);
  }
  // dots inside a longer id are only dots
  for (const path of ['/uploads/a..b', '/uploads/...', '/uploads/.a']) expect(isAttachmentPath(path)).toBe(true);
});

test('isCameraPath', () => {
  for (const path of [cameraPath('66ab01', 1767261600000), cameraPath('a b/c', 5, true)]) {
    expect(isCameraPath(path)).toBe(true);
    expect(isAttachmentPath(path)).toBe(false); // Share and Save stay closed to it
  }
  for (const path of ['@evil.example/unifi/cameras/a/snapshot?high_quality=true&t=1', '/unifi/cameras/../snapshot?high_quality=true&t=1',
    '/unifi/cameras/%2e%2e/snapshot?high_quality=true&t=1', '/unifi/cameras/a/b/snapshot?high_quality=true&t=1', '/unifi/cameras/a/snapshot',
    '/unifi/cameras/a/snapshot?high_quality=true&t=1&x=2', '/unifi/settings', '/uploads/a']) {
    expect(isCameraPath(path)).toBe(false);
  }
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

test('mimeFor', () => {
  const types: Record<string, string> = {
    'a.pdf': 'application/pdf', 'a.txt': 'text/plain', 'a.text': 'text/plain', 'a.md': 'text/markdown',
    'a.markdown': 'text/markdown', 'a.csv': 'text/csv', 'a.json': 'application/json',
    'a.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'a.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'a.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'a.epub': 'application/epub+zip', 'a.png': 'image/png', 'a.jpg': 'image/jpeg', 'a.jpeg': 'image/jpeg',
    'a.webp': 'image/webp', 'a.gif': 'image/gif', 'a.zip': 'application/zip', 'a.mp3': 'audio/mpeg',
    'a.mp4': 'video/mp4', 'a.html': 'text/html',
  };
  for (const [name, type] of Object.entries(types)) expect(mimeFor(name)).toBe(type);
  // a space in the name is what Android's own guess from a path gives up on
  expect(mimeFor('Q3 report.PDF')).toBe('application/pdf');
  for (const name of ['a.xyz', 'pdf', 'a.constructor', '']) expect(mimeFor(name)).toBe('application/octet-stream');
});
