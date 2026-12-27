import { HttpError, type Client } from './http';
import type { VoiceDeps, VoiceState } from './voice';
import { STT_FILES, STT_TOTAL, checkStt, downloadStt, removeStt, sttLine, sttModelDir } from './voiceInput';

const ROOT = 'file:///data/files/';
const DIR = sttModelDir(ROOT);

interface World {
  files: Map<string, number>;
  hashes: Map<string, string>;
  calls: string[];
  statuses: string[];
  failOn?: string;
}

function world(): World {
  return { files: new Map(), hashes: new Map(), calls: [], statuses: ['downloading', 'ready'] };
}

function deps(w: World, override: Partial<VoiceDeps> = {}): VoiceDeps {
  const client = {
    host: 'a.b.ts.net',
    request: jest.fn(async (method: string, path: string) => {
      w.calls.push(`${method} ${path}`);
      if (path === '/speech/phone/stt/status') {
        const state = w.statuses.length > 1 ? w.statuses.shift()! : w.statuses[0];
        return { state, done: 0, total: STT_TOTAL, error: state === 'failed' ? 'network' : '' };
      }
      return { state: 'downloading', done: 0, total: STT_TOTAL, error: '' };
    }),
    download: jest.fn(async (path: string, dest: string, onProgress?: (b: number) => void) => {
      w.calls.push(`download ${path}`);
      const name = path.split('/').pop()!;
      if (w.failOn === name) throw new HttpError(409, '');
      const f = STT_FILES.find(v => v.name === name)!;
      onProgress?.(f.size);
      w.files.set(dest, f.size);
      w.hashes.set(dest, f.sha256);
    }),
    url: (p: string) => p,
    headers: () => ({}),
  } as unknown as Client;
  return {
    client,
    root: ROOT,
    size: async uri => w.files.get(uri) ?? null,
    sha256: async uri => w.hashes.get(uri) ?? '',
    move: async (from, to) => {
      w.files.set(to, w.files.get(from)!);
      w.hashes.set(to, w.hashes.get(from)!);
      w.files.delete(from);
      w.hashes.delete(from);
    },
    remove: async uri => { w.files.delete(uri); w.hashes.delete(uri); },
    mkdir: async () => {},
    wait: async () => {},
    ...override,
  };
}

const local = (name: string) => `${DIR}/${STT_FILES.find(f => f.name === name)!.local}`;

describe('voiceInput', () => {
  it('STT_FILES match the computer pins', () => {
    expect(STT_FILES).toHaveLength(6);
    expect(STT_TOTAL).toBe(124_611_393);
    expect(DIR).toBe('file:///data/files/stt/moonshine-tiny-en');
  });

  it('downloads every file and ends ready', async () => {
    const w = world();
    const states: VoiceState[] = [];
    const end = await downloadStt(deps(w), s => states.push(s), { cancelled: false });
    expect(end).toEqual({ state: 'ready', done: STT_TOTAL, error: '' });
    expect(w.calls[0]).toBe('POST /speech/phone/stt/download');
    expect(w.calls.filter(c => c.startsWith('download'))).toHaveLength(6);
    for (const f of STT_FILES) expect(w.files.get(local(f.name))).toBe(f.size);
    expect([...w.files.keys()].some(k => k.endsWith('.part'))).toBe(false);
    expect(states.at(-1)!.state).toBe('ready');
  });

  it('rejects a wrong hash and deletes the part', async () => {
    const w = world();
    const end = await downloadStt(deps(w, { sha256: async () => '0'.repeat(64) }), () => {}, { cancelled: false });
    expect(end).toEqual({ state: 'failed', done: 0, error: 'Speech recognition did not arrive whole. Try again.' });
    expect(w.files.size).toBe(0);
  });

  it('checkStt and removeStt track all six files', async () => {
    const w = world();
    for (const f of STT_FILES) w.files.set(local(f.name), f.size);
    expect(await checkStt(deps(w))).toBe(true);
    await removeStt(deps(w));
    expect(w.files.size).toBe(0);
    expect(await checkStt(deps(w))).toBe(false);
  });

  it('formats status lines', () => {
    expect(sttLine({ state: 'absent', done: 0, error: '' })).toBe('Not downloaded. About 125 MB, from your computer.');
    expect(sttLine({ state: 'downloading', done: 42_500_000, error: '' })).toBe('Downloading… 42 of 125 MB');
    expect(sttLine({ state: 'ready', done: 0, error: '' })).toBe('Ready: Moonshine Tiny + Silero VAD.');
    expect(sttLine({ state: 'failed', done: 0, error: 'Stopped.' })).toBe('Stopped.');
  });
});
