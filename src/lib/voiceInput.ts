// On-device speech recognition (Moonshine Tiny English int8) and Silero VAD: six pinned files fetched from the
// computer (`/speech/phone/stt/...`) and checked here by size and SHA-256. Same part-file-then-move contract as
// `voice.ts`.
import { HttpError, SignedOut, Unreachable } from './http';
import { OFFLINE, STOPPED, type Cancel, type VoiceDeps, type VoiceFile, type VoiceState } from './voice';

/** The computer's pins (`src/phonon/stt_files.py`): file name, local path under `sttModelDir`, size, SHA-256. */
export const STT_FILES: VoiceFile[] = [
  { name: 'preprocess.onnx', local: 'preprocess.onnx', size: 6_800_738,
    sha256: 'f33addce61a143460fe753b5ee5b7db255e5140b5b779c065b94f6c83ff0bf4e' },
  { name: 'encode.int8.onnx', local: 'encode.int8.onnx', size: 18_249_187,
    sha256: '8774dfba578de027ec6595c2c654a0836434489bc963a0db124a7f181f571acb' },
  { name: 'uncached_decode.int8.onnx', local: 'uncached_decode.int8.onnx', size: 53_216_096,
    sha256: '216737000dd5881a17aa043f6bbd286add33e4c3b0ae257153e2ec15438bdc41' },
  { name: 'cached_decode.int8.onnx', local: 'cached_decode.int8.onnx', size: 45_264_830,
    sha256: '2aff28bba6a03d8dcf5c9feac45462629bae37317442299f28115ad09da773f6' },
  { name: 'tokens.txt', local: 'tokens.txt', size: 436_688,
    sha256: '1165c2aeb9f72f457a83be2d459a09054f27490acd9b41bd43794dfd25e296ea' },
  { name: 'silero_vad.onnx', local: 'silero_vad.onnx', size: 643_854,
    sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6' },
];
export const STT_TOTAL = STT_FILES.reduce((n, f) => n + f.size, 0);

/** The folder the native voice-input module loads, under the app's files folder (`root` ends in `/`). */
export const sttModelDir = (root: string) => `${root}stt/moonshine-tiny-en`;

export const STT_NOT_WHOLE = 'Speech recognition did not arrive whole. Try again.';
export const STT_COMPUTER_FAILED = 'The computer could not download speech recognition. Try again in a moment.';
export const STT_COULD_NOT = 'Speech recognition could not be downloaded. Try again.';
const POLL_MS = 2000;

interface ComputerStatus { state: string; error?: string }

const path = (d: VoiceDeps, f: VoiceFile) => `${sttModelDir(d.root)}/${f.local}`;

/** Every STT and VAD file present with its pinned size. */
export async function checkStt(d: VoiceDeps): Promise<boolean> {
  for (const f of STT_FILES) if ((await d.size(path(d, f))) !== f.size) return false;
  return true;
}

export async function downloadStt(d: VoiceDeps, onState: (s: VoiceState) => void, signal: Cancel): Promise<VoiceState> {
  const parts: string[] = [];
  const end = async (error: string): Promise<VoiceState> => {
    for (const p of parts) await d.remove(p).catch(() => {});
    const s: VoiceState = { state: 'failed', done: 0, error };
    onState(s);
    return s;
  };
  try {
    onState({ state: 'downloading', done: 0, error: '' });
    await d.client.request('POST', '/speech/phone/stt/download', {});
    for (;;) {
      if (signal.cancelled) return end(STOPPED);
      const s = await d.client.request<ComputerStatus>('GET', '/speech/phone/stt/status');
      if (s.state === 'ready') break;
      if (s.state !== 'downloading') return end(STT_COMPUTER_FAILED);
      await d.wait(POLL_MS);
    }
    await d.mkdir(sttModelDir(d.root));
    let done = 0;
    for (const f of STT_FILES) {
      if (signal.cancelled) return end(STOPPED);
      const dest = path(d, f);
      if ((await d.size(dest)) === f.size) {
        done += f.size;
        onState({ state: 'downloading', done, error: '' });
        continue;
      }
      const part = `${dest}.part`;
      parts.push(part);
      await d.client.download(`/speech/phone/stt/files/${encodeURIComponent(f.name)}`, part,
        bytes => onState({ state: 'downloading', done: done + bytes, error: '' }), signal.abort);
      if ((await d.sha256(part)) !== f.sha256) return end(STT_NOT_WHOLE);
      await d.move(part, dest);
      parts.pop();
      done += f.size;
    }
    const s: VoiceState = { state: 'ready', done: STT_TOTAL, error: '' };
    onState(s);
    return s;
  } catch (e) {
    if (signal.cancelled) return end(STOPPED);
    if (e instanceof SignedOut) return end('');
    if (e instanceof Unreachable) return end(OFFLINE);
    return end(e instanceof HttpError && e.detail ? e.detail : STT_COULD_NOT);
  }
}

export async function removeStt(d: VoiceDeps): Promise<void> {
  for (const f of STT_FILES) {
    await d.remove(path(d, f));
    await d.remove(`${path(d, f)}.part`);
  }
}

const MB = (bytes: number) => Math.round(bytes / 1_000_000);

/** One line for Settings › Voice under Conversation mode. */
export function sttLine(v: VoiceState): string {
  switch (v.state) {
    case 'ready':
      return 'Ready: Moonshine Tiny + Silero VAD.';
    case 'downloading':
      return `Downloading… ${Math.floor(v.done / 1_000_000)} of ${MB(STT_TOTAL)} MB`;
    case 'failed':
      if (v.error) return v.error;
      break;
    default:
      break;
  }
  return `Not downloaded. About ${MB(STT_TOTAL)} MB, from your computer.`;
}
