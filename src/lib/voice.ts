// The voice on this phone: Phonon's four files, fetched from the computer (which fetched them, pinned, from Hugging
// Face) and checked here, file by file, by size and SHA-256. A file is written to `<name>.part` and moved into place
// only when its hash matches; a stopped or failed download leaves no part behind.
import { HttpError, SignedOut, Unreachable, type Client } from './http';

export interface VoiceFile { name: string; local: string; size: number; sha256: string }

/** The computer's pins (`src/phonon/files.py`): its file name, where Phonon looks for it, size, SHA-256. */
export const VOICE_FILES: VoiceFile[] = [
  { name: 'config.json', local: 'config.json', size: 4634,
    sha256: 'b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85' },
  { name: 'tokenizer.json', local: 'tokenizer.json', size: 277967,
    sha256: '691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936' },
  { name: 'model.q8.gguf', local: 'model.q8.gguf', size: 64512352,
    sha256: 'a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae' },
  { name: 'Easton.safetensors', local: 'voices/Easton.safetensors', size: 256136,
    sha256: '45c582673cb20edb04ddcca2b5a8865ddfb0a82599efadb269021e87d20fbdd4' },
];
export const VOICE_TOTAL = VOICE_FILES.reduce((n, f) => n + f.size, 0);

/** The checkpoint folder Phonon loads, under the app's files folder (`root` ends in `/`). */
export const modelDir = (root: string) => `${root}phonon/phonon-31m-en`;

export const NOT_WHOLE = 'The voice did not arrive whole. Try again.';
export const STOPPED = 'The download stopped.';
export const COMPUTER_FAILED = 'The computer could not download the voice. Try again in a moment.';
export const COULD_NOT = 'The voice could not be downloaded. Try again.';
export const OFFLINE = "Your computer can't be reached. Try again when it's back.";
const POLL_MS = 2000;

export interface VoiceState { state: 'absent' | 'downloading' | 'ready' | 'failed'; done: number; error: string }

export interface VoiceDeps {
  client: Client;
  root: string;
  /** A file's size, or null when it is absent. */
  size(uri: string): Promise<number | null>;
  sha256(uri: string): Promise<string>;
  /** Replaces `to` if it exists. */
  move(from: string, to: string): Promise<void>;
  /** Deletes a file; nothing when it is absent. */
  remove(uri: string): Promise<void>;
  mkdir(uri: string): Promise<void>;
  wait(ms: number): Promise<void>;
}

/** `cancelled` is read between steps; `abort`, when given, also stops a file mid-way. */
export interface Cancel { cancelled: boolean; abort?: AbortSignal }

interface ComputerStatus { state: string; error?: string }

const path = (d: VoiceDeps, f: VoiceFile) => `${modelDir(d.root)}/${f.local}`;

/** Every file present with its pinned size (hashes were checked when each arrived). */
export async function checkVoice(d: VoiceDeps): Promise<boolean> {
  for (const f of VOICE_FILES) if ((await d.size(path(d, f))) !== f.size) return false;
  return true;
}

export async function downloadVoice(d: VoiceDeps, onState: (s: VoiceState) => void, signal: Cancel): Promise<VoiceState> {
  const parts: string[] = [];
  const end = async (error: string): Promise<VoiceState> => {
    for (const p of parts) await d.remove(p).catch(() => {});
    const s: VoiceState = { state: 'failed', done: 0, error };
    onState(s);
    return s;
  };
  try {
    onState({ state: 'downloading', done: 0, error: '' });
    await d.client.request('POST', '/speech/phone/download', {});
    for (;;) {
      if (signal.cancelled) return end(STOPPED);
      const s = await d.client.request<ComputerStatus>('GET', '/speech/phone/status');
      if (s.state === 'ready') break;
      if (s.state !== 'downloading') return end(COMPUTER_FAILED);
      await d.wait(POLL_MS);
    }
    await d.mkdir(`${modelDir(d.root)}/voices`);
    let done = 0;
    for (const f of VOICE_FILES) {
      if (signal.cancelled) return end(STOPPED);
      const dest = path(d, f);
      if ((await d.size(dest)) === f.size) {
        done += f.size;
        onState({ state: 'downloading', done, error: '' });
        continue;
      }
      const part = `${dest}.part`;
      parts.push(part);
      await d.client.download(`/speech/phone/files/${encodeURIComponent(f.name)}`, part,
        bytes => onState({ state: 'downloading', done: done + bytes, error: '' }), signal.abort);
      if ((await d.sha256(part)) !== f.sha256) return end(NOT_WHOLE);
      await d.move(part, dest);
      parts.pop();
      done += f.size;
    }
    const s: VoiceState = { state: 'ready', done: VOICE_TOTAL, error: '' };
    onState(s);
    return s;
  } catch (e) {
    if (signal.cancelled) return end(STOPPED);
    if (e instanceof SignedOut) return end('');
    if (e instanceof Unreachable) return end(OFFLINE);
    return end(e instanceof HttpError && e.detail ? e.detail : COULD_NOT);
  }
}

export async function removeVoice(d: VoiceDeps): Promise<void> {
  for (const f of VOICE_FILES) {
    await d.remove(path(d, f));
    await d.remove(`${path(d, f)}.part`);
  }
}

const MB = (bytes: number) => Math.round(bytes / 1_000_000);

/** One line for Settings › Voice. */
export function voiceLine(v: VoiceState): string {
  switch (v.state) {
    case 'ready':
      return 'Ready: Easton.';
    case 'downloading':
      return `Downloading… ${Math.floor(v.done / 1_000_000)} of ${MB(VOICE_TOTAL)} MB`;
    case 'failed':
      if (v.error) return v.error;
      break;
    default:
      break;
  }
  return `Not downloaded. About ${MB(VOICE_TOTAL)} MB, from your computer.`;
}
