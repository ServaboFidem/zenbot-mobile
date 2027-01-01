// What a tap on an attachment does, the routes and file names it uses, and the lines said when it fails.
// Pure, so it tests without a phone.

import type { AttachmentShape, FileRef } from './chat';

export const GETTING = 'Getting the file…';
export const CANT_GET = "Can't get the file. Try again.";
export const GONE = 'The file is gone.';
export const NO_APP = 'No app on this phone opens this kind of file.';
export const SAVED = 'Saved to the folder you chose.';
export const CANT_SAVE = "Can't save the file there. Try another folder.";
export const CANT_SHOW = "Can't show this picture.";

export const uploadPath = (id: string) => `/uploads/${encodeURIComponent(id)}`;
/** A bot's picture scaled down by the computer: for the thread, and for the viewer. */
export const thumbPath = (src: string) => `${src}?w=960`;
export const largePath = (src: string) => `${src}?w=2560`;

export type Tap = 'view' | 'actions' | null;

// pages and designs stay closed: they are bot-written HTML, which the phone does not render
export const tapFor = (shape: AttachmentShape): Tap => (shape === 'picture' ? 'view' : shape === 'file' ? 'actions' : null);

export const fileTap = (f: FileRef): Exclude<Tap, null> => (f.kind === 'image' ? 'view' : 'actions');

const NAME_MAX = 120;

/** A name safe for one file in the cache folder. */
export function cacheName(name: string, fallback: string): string {
  // with no separator left and no leading dot, it cannot step out of the folder
  const safe = name.replace(/[^A-Za-z0-9._ -]/g, '_').replace(/^\.+/, '');
  if (safe.length <= NAME_MAX) return safe || fallback;
  // the suffix stays, as Android picks the app that opens a file by it
  const end = /\.[^.]{1,10}$/.exec(safe)?.[0] ?? '';
  return safe.slice(0, NAME_MAX - end.length) + end;
}

/** Where a fetched file goes in the cache: a folder for each path on the computer, so that two files of one name do
 *  not overwrite each other, and the file's own name inside it. */
export function cachePlace(path: string, name: string): { folder: string; file: string } {
  // the end of the path, as that is where two long ones differ and `cacheName` cuts a long name before its suffix
  return { folder: cacheName(path.slice(-NAME_MAX), 'file'), file: cacheName(name, 'file') };
}

/** The `n`th name for a file whose own name is taken: `a.pdf` gives `a (2).pdf`. */
export function nextName(name: string, n: number): string {
  // a leading dot starts a name, not a suffix
  const end = /(?<=.)\.[^.]*$/.exec(name)?.[0] ?? '';
  return `${name.slice(0, name.length - end.length)} (${n})${end}`;
}

// a Map, because a name such as 'a.constructor' would find an inherited key in an object
const MIME_TYPES = new Map([
  ['pdf', 'application/pdf'], ['txt', 'text/plain'], ['text', 'text/plain'], ['md', 'text/markdown'],
  ['markdown', 'text/markdown'], ['csv', 'text/csv'], ['json', 'application/json'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ['epub', 'application/epub+zip'], ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'], ['gif', 'image/gif'], ['zip', 'application/zip'], ['mp3', 'audio/mpeg'],
  ['mp4', 'video/mp4'], ['html', 'text/html'],
]);

/** The type a file is opened and shared as, by its suffix: Android's own guess from a path gives nothing for a
 *  name with a space in it. */
export function mimeFor(name: string): string {
  return MIME_TYPES.get(/\.([^.]*)$/.exec(name)?.[1].toLowerCase() ?? '') ?? 'application/octet-stream';
}

/** The line for a failed download: GONE for a 404, CANT_GET otherwise. */
export const downloadLine = (status: number | null) => (status === 404 ? GONE : CANT_GET);

/** What the picture viewer is opened with. `show` is what it displays; `original` is what Share and Save fetch. */
export interface ViewerParams { show: string; original: string; name: string }

export const viewerFor = (src: string, name: string): ViewerParams => ({ show: largePath(src), original: src, name });

export const viewerForUpload = (f: FileRef): ViewerParams => ({ show: uploadPath(f.id), original: uploadPath(f.id), name: f.name });

/** The viewer's route. Each value is encoded here because `useLocalSearchParams` decodes a value the router has decoded
 *  already: without it a name such as `a%20b.png`, or an encoded id, would come out changed. */
export const viewerRoute = (p: ViewerParams) => ({
  pathname: '/picture' as const,
  params: { show: encodeURIComponent(p.show), original: encodeURIComponent(p.original), name: encodeURIComponent(p.name) },
});

// what encodeURIComponent leaves, but not `.` or `..` (`%2e` is a dot too): a URL resolves those to another route
const ID = "(?!(?:\\.|%2[eE]){1,2}(?:[/?]|$))[\\w.!~*'()%-]+";
const ATTACHMENT_PATH = new RegExp(`^/(?:uploads/${ID}|(?:conversations|rooms)/${ID}/attachments/${ID})(?:\\?w=\\d+)?$`);

/** Whether the viewer may fetch `path`. Any app on the phone can open the viewer with a link of its own, and a path
 *  such as `@other.host/x` after the computer's name would send the phone's credential to that host. */
export const isAttachmentPath = (path: string) => ATTACHMENT_PATH.test(path);

const CAMERA_PATH = new RegExp(`^/unifi/cameras/${ID}/snapshot\\?high_quality=(?:true|false)&t=\\d+$`);

/** A UniFi camera's picture (`cameraPath` in `unifi.ts`): shown only. Each fetch of it takes a new picture, so Share
 *  and Save would hand over another one than the one on screen. */
export const isCameraPath = (path: string) => CAMERA_PATH.test(path);
