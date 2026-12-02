import { HttpError, type Client } from './http';
import { VOICE_FILES, VOICE_TOTAL, checkVoice, downloadVoice, modelDir, removeVoice, voiceLine, type VoiceDeps, type VoiceState } from './voice';

const ROOT = 'file:///data/files/';
const DIR = modelDir(ROOT);

interface World {
  files: Map<string, number>; // uri -> size
  hashes: Map<string, string>; // uri -> sha256
  calls: string[];
  statuses: string[]; // states the computer answers, in turn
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
      if (path === '/speech/phone/status') {
        const state = w.statuses.length > 1 ? w.statuses.shift()! : w.statuses[0];
        return { state, done: 0, total: VOICE_TOTAL, error: state === 'failed' ? 'network' : '' };
      }
      return { state: 'downloading', done: 0, total: VOICE_TOTAL, error: '' };
    }),
    download: jest.fn(async (path: string, dest: string, onProgress?: (b: number) => void) => {
      w.calls.push(`download ${path}`);
      const name = path.split('/').pop()!;
      if (w.failOn === name) throw new HttpError(409, '');
      const f = VOICE_FILES.find(v => v.name === name)!;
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

const local = (name: string) => `${DIR}/${VOICE_FILES.find(f => f.name === name)!.local}`;

describe('voice', () => {
  it("VOICE_FILES are the computer's pins", () => {
    expect(VOICE_FILES.map(f => [f.name, f.local, f.size, f.sha256])).toEqual([
      ['config.json', 'config.json', 4634, 'b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85'],
      ['tokenizer.json', 'tokenizer.json', 277967, '691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936'],
      ['model.q8.gguf', 'model.q8.gguf', 64512352, 'a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae'],
      ['Easton.safetensors', 'voices/Easton.safetensors', 256136, '45c582673cb20edb04ddcca2b5a8865ddfb0a82599efadb269021e87d20fbdd4'],
    ]);
    expect(VOICE_TOTAL).toBe(65_051_089);
    expect(DIR).toBe('file:///data/files/phonon/phonon-31m-en');
  });

  it('downloads every file and ends ready, asking the computer first', async () => {
    const w = world();
    const states: VoiceState[] = [];
    const end = await downloadVoice(deps(w), s => states.push(s), { cancelled: false });
    expect(end).toEqual({ state: 'ready', done: VOICE_TOTAL, error: '' });
    expect(w.calls[0]).toBe('POST /speech/phone/download');
    expect(w.calls.filter(c => c.startsWith('download'))).toHaveLength(4);
    for (const f of VOICE_FILES) expect(w.files.get(local(f.name))).toBe(f.size);
    expect([...w.files.keys()].some(k => k.endsWith('.part'))).toBe(false);
    expect(states.at(-1)!.state).toBe('ready');
    expect(states.some(s => s.state === 'downloading')).toBe(true);
  });

  it('downloads only what is missing', async () => {
    const w = world();
    w.files.set(local('model.q8.gguf'), 64512352);
    w.files.set(local('config.json'), 4634);
    await downloadVoice(deps(w), () => {}, { cancelled: false });
    expect(w.calls.filter(c => c.startsWith('download'))).toEqual([
      'download /speech/phone/files/tokenizer.json', 'download /speech/phone/files/Easton.safetensors']);
  });

  it('a wrong hash deletes the part and fails', async () => {
    const w = world();
    const d = deps(w, { sha256: async () => 'f'.repeat(64) });
    const end = await downloadVoice(d, () => {}, { cancelled: false });
    expect(end).toEqual({ state: 'failed', done: 0, error: 'The voice did not arrive whole. Try again.' });
    expect(w.files.size).toBe(0);
  });

  it('the computer failing shows as failed with its error', async () => {
    const w = world();
    w.statuses = ['failed'];
    const end = await downloadVoice(deps(w), () => {}, { cancelled: false });
    expect(end.state).toBe('failed');
    expect(end.error).toBe("The computer could not download the voice. Try again in a moment.");
    expect(w.calls.some(c => c.startsWith('download'))).toBe(false);
  });

  it("a refusal shows the harness's sentence, or a plain one", async () => {
    const w = world();
    w.failOn = 'tokenizer.json';
    const end = await downloadVoice(deps(w), () => {}, { cancelled: false });
    expect(end.state).toBe('failed');
    expect(end.error).toBe('The voice could not be downloaded. Try again.');
  });

  it('cancelling between files removes the parts', async () => {
    const w = world();
    const signal = { cancelled: false };
    const d = deps(w);
    const real = d.client.download;
    (d.client as { download: Client['download'] }).download = async (p, dest, on) => {
      await real(p, dest, on);
      signal.cancelled = true;
    };
    const end = await downloadVoice(d, () => {}, signal);
    expect(end).toEqual({ state: 'failed', done: 0, error: 'The download stopped.' });
    expect([...w.files.keys()].some(k => k.endsWith('.part'))).toBe(false);
    expect(w.calls.filter(c => c.startsWith('download'))).toHaveLength(1);
  });

  it('removeVoice deletes every file', async () => {
    const w = world();
    for (const f of VOICE_FILES) w.files.set(local(f.name), f.size);
    await removeVoice(deps(w));
    expect(w.files.size).toBe(0);
  });

  it('checkVoice is true only when every file has its size', async () => {
    const w = world();
    for (const f of VOICE_FILES) w.files.set(local(f.name), f.size);
    expect(await checkVoice(deps(w))).toBe(true);
    w.files.set(local('model.q8.gguf'), 1);
    expect(await checkVoice(deps(w))).toBe(false);
    w.files.delete(local('model.q8.gguf'));
    expect(await checkVoice(deps(w))).toBe(false);
  });
});

describe('voiceLine', () => {
  it('says where the voice stands', () => {
    expect(voiceLine({ state: 'absent', done: 0, error: '' })).toBe('Not downloaded. About 65 MB, from your computer.');
    expect(voiceLine({ state: 'downloading', done: 23_400_000, error: '' })).toBe('Downloading… 23 of 65 MB');
    expect(voiceLine({ state: 'downloading', done: 0, error: '' })).toBe('Downloading… 0 of 65 MB');
    expect(voiceLine({ state: 'ready', done: 0, error: '' })).toBe('Ready: Easton.');
    expect(voiceLine({ state: 'failed', done: 0, error: 'The download stopped.' })).toBe('The download stopped.');
    expect(voiceLine({ state: 'failed', done: 0, error: '' })).toBe('Not downloaded. About 65 MB, from your computer.');
  });
});
