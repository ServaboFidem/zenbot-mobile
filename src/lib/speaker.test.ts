import type { Approval } from './approvals';
import { HttpError, type Client } from './http';
import { IDLE_MS, Speaker, type PhononLike } from './speaker';
import type { SpeechEvent } from '../../modules/phonon';
import { DEFAULT_PREFS } from './speechPrefs';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories cannot import
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

class FakePhonon implements PhononLike {
  can = true;
  isQuiet = false;
  calls: string[] = [];
  spoken: { id: string; text: string }[] = [];
  fn: ((e: SpeechEvent) => void) | null = null;
  available() { return this.can; }
  async load(dir: string) { this.calls.push(`load ${dir}`); }
  async unload() { this.calls.push('unload'); }
  async speak(id: string, text: string) { this.calls.push(`speak ${id}`); this.spoken.push({ id, text }); }
  stop() { this.calls.push('stop'); }
  quiet() { return this.isQuiet; }
  addSpeechListener(fn: (e: SpeechEvent) => void) { this.fn = fn; return { remove: () => { this.fn = null; } }; }
  end(id: string, state: SpeechEvent['state'] = 'done') { this.fn?.({ id, state }); }
}

const flush = () => new Promise<void>(r => setImmediate(() => r()));

const approval = (id: string, over: Partial<Approval> = {}): Approval => ({
  id, bot_id: 'darkroom', session_id: 's', title: 'shell: rm -rf SECRET-COMMAND', detail: '', rule: '',
  tool: 'shell', state: 'pending', created_at: '', decided_at: null, arguments: { command: 'rm -rf SECRET-COMMAND' }, ...over,
});
const names = (id: string) => (id === 'darkroom' ? 'Darkroom' : id);

const TODAY = { slot: '2026-12-02T06:45:00-05:00', until: '2026-12-02T12:00:00-05:00', sonos_played: false };

function client(over: { briefings?: unknown; text?: () => Promise<unknown> } = {}) {
  const calls: string[] = [];
  const c = {
    host: 'a.b.ts.net',
    request: jest.fn(async (method: string, path: string) => {
      calls.push(`${method} ${path}`);
      if (path === '/briefings') return over.briefings ?? { briefings: [{ kind: 'morning', enabled: true, state: 'idle', today: TODAY }] };
      if (path === '/briefings/morning/text') return over.text ? over.text() : { text: 'Good morning Sam.', built_at: '' };
      return {};
    }),
  } as unknown as Client;
  return { c, calls };
}

function make(opts: { now?: string; played?: string | null } = {}) {
  const phonon = new FakePhonon();
  const toasts: string[] = [];
  const played: Record<string, string> = opts.played ? { 'a.b.ts.net': opts.played } : {};
  const order: string[] = [];
  const s = new Speaker({
    phonon, dir: 'file:///files/phonon/phonon-31m-en', toast: t => toasts.push(t),
    playedOn: async host => played[host] ?? null,
    setPlayed: async (host, date) => { order.push('recorded'); played[host] = date; },
    now: () => Date.parse(opts.now ?? '2026-12-02T07:00:00-05:00'),
  });
  s.setVoiceReady(true);
  s.setPrefs(DEFAULT_PREFS);
  return { s, phonon, toasts, played, order };
}

describe('Speaker', () => {
  it('going to the background stops speech, clears the queue and unloads', async () => {
    const { s, phonon } = make();
    s.say('reply', 'One.');
    s.say('approval', 'Darkroom wants x.');
    await flush();
    s.background();
    await flush();
    expect(phonon.calls).toEqual(expect.arrayContaining(['stop', 'unload']));
    expect(s.speaking).toBeNull();
    phonon.end(phonon.spoken[0].id, 'stopped');
    await flush();
    expect(phonon.spoken).toHaveLength(1); // the waiting approval is gone
    s.say('reply', 'Two.'); // nothing speaks in the background
    await flush();
    expect(phonon.spoken).toHaveLength(1);
  });

  it('a fresh approval is said as bot name and what it wants, never the title', async () => {
    const { s, phonon } = make();
    s.approvals([], true, names, null);
    s.approvals([approval('a1', { rule: 'shell:writes-outside-allowed-folders' })], true, names, null);
    await flush();
    expect(phonon.spoken).toHaveLength(1);
    expect(phonon.spoken[0].text).toBe('Darkroom wants to run a command that may write outside its folders.');
    expect(phonon.spoken[0].text).not.toContain('SECRET-COMMAND');
  });

  it('the first approvals list seen is not announced, nor one before the first poll', async () => {
    const { s, phonon } = make();
    s.approvals([approval('cached')], false, names, null);
    s.approvals([approval('cached'), approval('a1')], true, names, null);
    await flush();
    expect(phonon.spoken).toHaveLength(0);
    s.approvals([approval('cached'), approval('a1'), approval('a2')], true, names, null);
    await flush();
    expect(phonon.spoken).toHaveLength(1);
  });

  it("approvals are not said with readApprovals off, while that approval's screen is open, or on silent", async () => {
    const { s, phonon } = make();
    s.approvals([], true, names, null);
    s.setPrefs({ ...DEFAULT_PREFS, readApprovals: false });
    s.approvals([approval('a1')], true, names, null);
    s.setPrefs(DEFAULT_PREFS);
    s.approvals([approval('a1'), approval('a2')], true, names, '/approval/a2');
    phonon.isQuiet = true;
    s.approvals([approval('a1'), approval('a2'), approval('a3')], true, names, null);
    await flush();
    expect(phonon.spoken).toHaveLength(0);
  });

  it('approvals that arrive while something plays are said together after it', async () => {
    const { s, phonon } = make();
    s.approvals([], true, names, null);
    s.say('reply', 'A reply.');
    s.approvals([approval('a1'), approval('a2', { bot_id: 'zen' })], true, names, null);
    await flush();
    expect(phonon.spoken).toHaveLength(1);
    phonon.end(phonon.spoken[0].id);
    await flush();
    expect(phonon.spoken[1].text).toBe('zen wants to run a command. And 1 more.');
  });

  it('the briefing plays once on open when due, recording the date first', async () => {
    const { s, phonon, played, order } = make();
    const { c, calls } = client({
      text: async () => { order.push('fetched'); return { text: 'Good morning Sam.', built_at: '' }; },
    });
    s.setClient(c);
    await s.briefingOnOpen();
    await flush();
    expect(order).toEqual(['recorded', 'fetched']);
    expect(played['a.b.ts.net']).toBe('2026-12-02');
    expect(phonon.spoken.map(x => x.text)).toEqual(['Good morning Sam.']);
    await s.briefingOnOpen(); // the next return to the app that day
    await flush();
    expect(phonon.spoken).toHaveLength(1);
    expect(calls.filter(x => x.endsWith('/text'))).toHaveLength(1);
  });

  it('the briefing does not play on open when quiet, when Sonos played it, while Sonos is making or playing it, or with briefingOnOpen off', async () => {
    for (const setup of [
      (m: ReturnType<typeof make>) => { m.phonon.isQuiet = true; },
      (m: ReturnType<typeof make>) => { m.s.setClient(client({ briefings: { briefings: [{ kind: 'morning', enabled: true, today: { ...TODAY, sonos_played: true } }] } }).c); },
      (m: ReturnType<typeof make>) => { m.s.setClient(client({ briefings: { briefings: [{ kind: 'morning', enabled: true, state: 'playing', today: TODAY }] } }).c); },
      (m: ReturnType<typeof make>) => { m.s.setPrefs({ ...DEFAULT_PREFS, briefingOnOpen: false }); },
    ]) {
      const m = make();
      m.s.setClient(client().c);
      setup(m);
      await m.s.briefingOnOpen();
      await flush();
      expect(m.phonon.spoken).toHaveLength(0);
      expect(m.played['a.b.ts.net']).toBeUndefined();
    }
  });

  it('the briefing does not play before the slot or after noon on the computer', async () => {
    for (const now of ['2026-12-02T06:00:00-05:00', '2026-12-02T12:30:00-05:00']) {
      const m = make({ now });
      m.s.setClient(client().c);
      await m.s.briefingOnOpen();
      expect(m.phonon.spoken).toHaveLength(0);
    }
  });

  it('stop during the briefing fetch drops the late text', async () => {
    const { s, phonon } = make();
    let answer!: (v: unknown) => void;
    s.setClient(client({ text: () => new Promise(r => { answer = r; }) }).c);
    const p = s.playBriefing();
    await flush();
    expect(s.busy).toBe('briefing');
    s.stop();
    expect(s.busy).toBeNull();
    answer({ text: 'Too late.', built_at: '' });
    await p;
    await flush();
    expect(phonon.spoken).toHaveLength(0);
  });

  it("a briefing that cannot be made shows the computer's sentence and says nothing", async () => {
    const { s, phonon, toasts } = make();
    s.setClient(client({ text: async () => { throw new HttpError(502, "This morning's briefing could not be made. Try again in a moment."); } }).c);
    await s.playBriefing();
    expect(toasts).toEqual(["This morning's briefing could not be made. Try again in a moment."]);
    expect(phonon.spoken).toHaveLength(0);
    expect(s.busy).toBeNull();
  });

  it('nothing is loaded or said when available() is false', async () => {
    const { s, phonon } = make();
    phonon.can = false;
    const other = new Speaker({ phonon, dir: 'x', toast: () => {}, playedOn: async () => null, setPlayed: async () => {}, now: () => 0 });
    other.setVoiceReady(true);
    other.setPrefs(DEFAULT_PREFS);
    other.setClient(client().c);
    other.say('reply', 'Hello.');
    other.approvals([], true, names, null);
    other.approvals([approval('a1')], true, names, null);
    await other.briefingOnOpen();
    await flush();
    expect(phonon.calls.filter(c => c.startsWith('load') || c.startsWith('speak'))).toEqual([]);
    expect(s.available).toBe(true);
  });

  it('loads once, and unloads after ten minutes with nothing said', async () => {
    jest.useFakeTimers();
    try {
      const { s, phonon } = make();
      s.say('reply', 'One.');
      await Promise.resolve();
      await Promise.resolve();
      phonon.end(phonon.spoken[0]?.id ?? 'reply-1');
      s.say('reply', 'Two.');
      await Promise.resolve();
      await Promise.resolve();
      expect(phonon.calls.filter(c => c.startsWith('load'))).toHaveLength(1);
      phonon.end(phonon.spoken[1]?.id ?? 'reply-2');
      jest.advanceTimersByTime(IDLE_MS - 1);
      expect(phonon.calls).not.toContain('unload');
      jest.advanceTimersByTime(2);
      expect(phonon.calls).toContain('unload');
    } finally {
      jest.useRealTimers();
    }
  });

  it('a reply replaces a briefing that plays', async () => {
    const { s, phonon } = make();
    s.say('briefing', 'Good morning.');
    await flush();
    s.say('reply', 'A reply.');
    await flush();
    expect(phonon.spoken.map(x => x.text)).toEqual(['Good morning.', 'A reply.']);
    phonon.end(phonon.spoken[0].id, 'stopped'); // the briefing's own end arrives late
    await flush();
    expect(s.speaking).toBe('reply');
  });
});

describe('Speaker and replies', () => {
  function withNarrator(answer: () => Promise<unknown>) {
    const m = make();
    const calls: { path: string; body: unknown }[] = [];
    m.s.setClient({
      host: 'a.b.ts.net',
      request: jest.fn(async (method: string, path: string, body?: unknown) => {
        calls.push({ path, body });
        return answer();
      }),
    } as unknown as Client);
    m.s.setPrefs({ ...DEFAULT_PREFS, readReplies: true });
    return { ...m, calls };
  }

  it('a reply finished in the open chat is narrated then said', async () => {
    const { s, phonon, calls } = withNarrator(async () => ({ text: 'Spoken words.' }));
    s.setViewingBot('zen');
    await s.replyFinished('zen', '# A reply', 'done', true);
    await flush();
    expect(calls).toEqual([{ path: '/speech/narrate', body: { text: '# A reply' } }]);
    expect(phonon.spoken.map(x => x.text)).toEqual(['Spoken words.']);
    expect(s.speaking).toBe('reply');
  });

  it('a reply in another chat, one not started here, one that failed, or with the switch off is not said', async () => {
    const { s, phonon, calls } = withNarrator(async () => ({ text: 'Spoken words.' }));
    s.setViewingBot('zen');
    await s.replyFinished('other', 'x', 'done', true);
    await s.replyFinished('zen', 'x', 'done', false);
    await s.replyFinished('zen', 'x', 'failed', true);
    await s.replyFinished('zen', '   ', 'done', true);
    s.setPrefs({ ...DEFAULT_PREFS, readReplies: false });
    await s.replyFinished('zen', 'x', 'done', true);
    await flush();
    expect(calls).toEqual([]);
    expect(phonon.spoken).toEqual([]);
  });

  it("a failed narration falls back to the phone's plain text", async () => {
    const { s, phonon } = withNarrator(async () => { throw new HttpError(409, 'No Narrator bot is loaded, so replies cannot be read aloud.'); });
    s.setViewingBot('zen');
    await s.replyFinished('zen', '# Title\n\nSome **bold** text.', 'done', true);
    await flush();
    expect(phonon.spoken.map(x => x.text)).toEqual(['Title. Some bold text.']);
  });

  it('a narration answering after a new message was sent is dropped', async () => {
    let answer!: (v: unknown) => void;
    const { s, phonon } = withNarrator(() => new Promise(r => { answer = r; }));
    s.setViewingBot('zen');
    const p = s.replyFinished('zen', 'x', 'done', true);
    await flush();
    s.stop(); // what sending a new message does
    answer({ text: 'Too late.' });
    await p;
    await flush();
    expect(phonon.spoken).toEqual([]);
  });

  it('leaving the chat stops a reply being read, and a narration on its way', async () => {
    const { s, phonon } = withNarrator(async () => ({ text: 'Spoken words.' }));
    s.setViewingBot('zen');
    await s.replyFinished('zen', 'x', 'done', true);
    await flush();
    expect(s.speaking).toBe('reply');
    s.setViewingBot(null);
    expect(phonon.calls).toContain('stop');
    expect(s.speaking).toBeNull();
  });

  it('leaving the chat does not stop the briefing', async () => {
    const { s, phonon } = withNarrator(async () => ({ text: 'x' }));
    s.setViewingBot('zen');
    s.say('briefing', 'Good morning.');
    await flush();
    s.setViewingBot(null);
    expect(s.speaking).toBe('briefing');
    expect(phonon.calls).not.toContain('stop');
  });

  it('turning the switch off stops speech', async () => {
    const { s, phonon } = withNarrator(async () => ({ text: 'Spoken words.' }));
    s.setViewingBot('zen');
    await s.replyFinished('zen', 'x', 'done', true);
    await flush();
    s.setPrefs({ ...DEFAULT_PREFS, readReplies: false });
    expect(phonon.calls).toContain('stop');
    expect(s.speaking).toBeNull();
  });
});
