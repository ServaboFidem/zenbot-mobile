// The rules for files added to a chat message: what the phone takes before the computer sees them (the computer
// has the last word: it refuses animated pictures and checks the bytes), the chips under the message, when Send
// waits, and the line about a model that cannot see pictures. Ported from the desktop's chat-files.js.
// Pure, so it tests without a phone.

export const MAX_FILES = 10;
export const MAX_PICTURES = 4;
export const PICTURE_UPLOAD_MAX = 50_000_000;
export const DOCUMENT_MAX = 20_000_000;
/** A picture's longest side once fitted, and the quality it is saved at as a JPEG. */
export const FIT_SIDE = 2048;
export const JPEG_QUALITY = 0.9;
/** Longer than an ordinary request's limit: a file crosses the tailnet from a phone, and the computer reads it. */
export const UPLOAD_TIMEOUT_MS = 120_000;
export const SEND_WITH_FILES_TIMEOUT_MS = 60_000;
// equal to the harness's chat_files.DOCUMENT_SUFFIXES (pages such as .html and .xml are never taken)
export const DOCUMENT_SUFFIXES = ['.csv', '.docx', '.epub', '.json', '.markdown', '.md', '.pdf', '.pptx', '.text', '.txt', '.xlsx'];

export const REFUSED = "ZenBot can't work with this kind of file yet.";
export const TOO_LARGE = 'This file is too large.';
export const TOO_MANY = `At most ${MAX_FILES} files a message.`;
export const TOO_MANY_PICTURES = `At most ${MAX_PICTURES} pictures a message.`;
export const WAIT_UPLOADS = 'Wait for the files to finish uploading.';
export const UNREADABLE = 'That file could not be read.';
export const NOT_ADDED = "Can't reach ZenBot. The file was not added.";
export const NO_CAMERA = 'ZenBot needs the camera to take a photo. Allow it in Android settings.';

/** A file as a picker gives it. `type` and `name` may be empty; `size` may be 0 when unknown. */
export interface Picked { uri: string; name: string; type: string; size: number; width?: number; height?: number }

type Kind = 'convert' | 'asis' | 'document';

// A phone takes HEIC too, because it converts before sending; a GIF has no entry, as it may be animated.
// a Map, because a picker's type such as 'constructor' would find an inherited key in an object
const PICTURE_TYPES = new Map<string, Kind>([
  ['image/png', 'convert'], ['image/jpeg', 'convert'], ['image/heic', 'convert'], ['image/heif', 'convert'], ['image/webp', 'asis'],
]);
const PICTURE_SUFFIXES: Record<string, Kind> = {
  '.png': 'convert', '.jpg': 'convert', '.jpeg': 'convert', '.heic': 'convert', '.heif': 'convert', '.webp': 'asis',
};

const suffix = (name: string): string => /\.[^./\\]+$/.exec(name)?.[0].toLowerCase() ?? '';

// Android's pickers say octet-stream when they do not know, which tells no more than saying nothing.
function typeOf(f: Picked): string {
  const type = f.type.toLowerCase();
  return type === 'application/octet-stream' ? '' : type;
}

/** 'convert': fitted and saved as PNG or JPEG. 'asis': a WebP, sent unchanged. null: refused. */
export function pickedKind(f: Picked): Kind | null {
  const type = typeOf(f);
  const end = suffix(f.name);
  // it may be animated, whatever it is named
  if (type === 'image/gif') return null;
  // some providers spell a picture's type their own way (`image/jpg`, `image/x-png`): the suffix says what it is
  const picture = PICTURE_TYPES.get(type) ?? (!type || type.startsWith('image/') ? PICTURE_SUFFIXES[end] : undefined);
  if (picture) return picture;
  return DOCUMENT_SUFFIXES.includes(end) ? 'document' : null;
}

/** The sentence a file is refused with before it is sent, or null when it may go to the computer. */
export function precheck(f: Picked): string | null {
  const kind = pickedKind(f);
  if (!kind) return REFUSED;
  // a converted picture has no limit here: fitting it makes it small before it is sent
  if (kind === 'document' && f.size > DOCUMENT_MAX) return TOO_LARGE;
  if (kind === 'asis' && f.size > PICTURE_UPLOAD_MAX) return TOO_LARGE;
  return null;
}

/** The name it is uploaded under. */
export function uploadName(f: Picked): string {
  const name = f.name.trim();
  const kind = pickedKind(f);
  if (kind === 'convert') {
    // the suffix follows what the picture is saved as, not what it was picked as
    return `${name.slice(0, name.length - suffix(name).length) || 'photo'}.${saveFormat(f) === 'png' ? 'png' : 'jpg'}`;
  }
  if (kind === 'asis') {
    if (!name) return 'picture.webp';
    return suffix(name) ? name : `${name}.webp`;
  }
  return name;
}

/** A PNG stays one, so that a screenshot's text and transparency survive; every other picture becomes a JPEG. */
export function saveFormat(f: Picked): 'png' | 'jpeg' {
  const type = typeOf(f);
  // as `pickedKind`: a type not in the table leaves it to the suffix
  return (PICTURE_TYPES.has(type) ? type === 'image/png' : suffix(f.name) === '.png') ? 'png' : 'jpeg';
}

/** The size to fit a picture to, or null when neither side is over FIT_SIDE (or the size is unknown). */
export function fitSize(width: number, height: number): { width: number; height: number } | null {
  if (!(width > 0 && height > 0) || Math.max(width, height) <= FIT_SIDE) return null;
  const scale = FIT_SIDE / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A file under the message being written. `uri` and `picture` are for its thumbnail. */
export type Chip = { key: string; name: string; size: number; uri: string; picture: boolean } &
  ({ state: 'uploading' } | { state: 'ready'; id: string; kind: string } | { state: 'refused'; error: string });

let seq = 0;
const counts = (c: Chip) => c.state !== 'refused';

/** The chips with one more per file: uploading, or refused with its sentence (past MAX_FILES too). */
export function addChips(chips: Chip[], files: Picked[]): Chip[] {
  const out = [...chips];
  for (const file of files) {
    const kind = pickedKind(file);
    const error = precheck(file) ?? (out.filter(counts).length >= MAX_FILES ? TOO_MANY : null);
    const chip = {
      key: `f${++seq}`,
      // a refused file keeps its own name, so that the owner knows which one it was
      name: error ? file.name || 'file' : uploadName(file),
      size: file.size || 0,
      uri: file.uri,
      picture: kind === 'convert' || kind === 'asis',
    };
    out.push(error ? { ...chip, state: 'refused', error } : { ...chip, state: 'uploading' });
  }
  return out;
}

// what a chip keeps whatever its state, so that a change of state leaves nothing of the old one behind
const base = ({ key, name, size, uri, picture }: Chip) => ({ key, name, size, uri, picture });

// an answer for a chip no longer there gives back the same array, so nothing redraws
const change = (chips: Chip[], key: string, fn: (c: Chip) => Chip): Chip[] =>
  chips.some(c => c.key === key) ? chips.map(c => (c.key === key ? fn(c) : c)) : chips;

/** The computer took the file: the chip is ready with its id and kind. A chip no longer there stays gone. */
export function chipUploaded(chips: Chip[], key: string, answer: { id: string; kind: string }): Chip[] {
  return change(chips, key, c => ({ ...base(c), state: 'ready', id: answer.id, kind: answer.kind }));
}

/** The file did not get there, or the computer refused it: the chip shows why. */
export function chipRefused(chips: Chip[], key: string, error?: string): Chip[] {
  return change(chips, key, c => ({ ...base(c), state: 'refused', error: error || REFUSED }));
}

export function removeChip(chips: Chip[], key: string): Chip[] {
  return chips.filter(c => c.key !== key);
}

/** Once the computer took the message: the chips that went with it, and the refused ones, are gone. */
export function afterSend(chips: Chip[], ids: string[]): Chip[] {
  return chips.filter(c => c.state !== 'refused' && !(c.state === 'ready' && ids.includes(c.id)));
}

/** What a send would carry: held while any chip uploads; the ready ids; how many are pictures. */
export function sendable(chips: Chip[]): { held: boolean; ids: string[]; pictures: number } {
  const ready = chips.filter(c => c.state === 'ready');
  return {
    held: chips.some(c => c.state === 'uploading'),
    ids: ready.map(c => c.id),
    // by the computer's word on what each file is, not the phone's guess
    pictures: ready.filter(c => c.kind === 'image').length,
  };
}

/** Of the ids a send captured before an await, those still on a ready chip: a file removed meanwhile does not go,
 * and one added meanwhile is not part of this message. */
export function stillSendable(captured: string[], chips: Chip[]): string[] {
  const ready = new Set(sendable(chips).ids);
  return captured.filter(id => ready.has(id));
}

/** Why Send waits for the files, or null. */
export function holdLine(chips: Chip[]): string | null {
  const s = sendable(chips);
  if (s.held) return WAIT_UPLOADS;
  if (s.pictures > MAX_PICTURES) return TOO_MANY_PICTURES;
  return null;
}

/** The note under the composer when a picture is ready for a bot whose model is not known to see pictures. */
export function blindLine(bot: { name: string; sees_images?: boolean | null } | null | undefined, chips: Chip[]): string | null {
  if (!bot || bot.sees_images === true) return null;
  if (!chips.some(c => c.state === 'ready' && c.kind === 'image')) return null;
  return `${bot.name}'s model can't see pictures. It can still work with the file.`;
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
