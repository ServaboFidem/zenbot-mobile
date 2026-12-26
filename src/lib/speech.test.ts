import {
  CANT_SPEAK, GETTING_BRIEFING, SPOKEN_MAX, approvalLine, approvalsLine, briefingDate, briefingDue, enqueue, finished, isCurrent, plainForSpeech,
  shouldReadReply, type Queue, type Today, type Utterance,
} from './speech';

const u = (id: string, source: Utterance['source'], text = id): Utterance => ({ id, source, text });
const idle: Queue = { now: null, waiting: [] };

describe('plainForSpeech', () => {
  it('reads the words, not the marks', () => {
    expect(plainForSpeech('# Title\n\nSome **bold** text with [a link](https://x).')).toBe('Title. Some bold text with a link.');
  });
  it('says a code block is there instead of reading it', () => {
    const s = plainForSpeech('Run this:\n\n```sh\nrm -rf SECRET-CODE\n```\n\nThen wait.');
    expect(s).toContain('a code block');
    expect(s).not.toContain('SECRET-CODE');
  });
  it('reads list items as sentences and a bare link as "a link"', () => {
    expect(plainForSpeech('- one\n- two\n\nSee https://example.com/x')).toBe('one. two. See a link.');
  });
  it('cuts long text at a sentence or word end', () => {
    const s = plainForSpeech('This is a sentence. '.repeat(300));
    expect(s.length).toBeLessThanOrEqual(SPOKEN_MAX);
    expect(s.endsWith('.')).toBe(true);
    const w = plainForSpeech('word '.repeat(1200));
    expect(w.length).toBeLessThanOrEqual(SPOKEN_MAX);
    expect(w.endsWith('word')).toBe(true);
  });
  it('says a table is there instead of reading it', () => {
    const s = plainForSpeech('Here it is:\n\n| Name |\n|---|\n| cell words |');
    expect(s).toContain('a table');
    expect(s).not.toContain('cell words');
  });
  it('keeps raw HTML as text', () => {
    expect(plainForSpeech('<b>x</b>')).toContain('x');
  });
  it('is empty for nothing', () => {
    expect(plainForSpeech('')).toBe('');
  });
});

describe('approvals', () => {
  it('is the bot and what it wants', () => {
    expect(approvalLine('Darkroom', 'wants to run a command that writes outside its folders.'))
      .toBe('Darkroom wants to run a command that writes outside its folders.');
  });
  it('says the newest, then how many more', () => {
    expect(approvalsLine(['A wants x.', 'B wants y.', 'C wants z.'])).toBe('C wants z. And 2 more.');
    expect(approvalsLine(['A wants x.', 'B wants y.'])).toBe('B wants y. And 1 more.');
    expect(approvalsLine(['A wants x.'])).toBe('A wants x.');
  });
});

describe('the queue', () => {
  it('a reply replaces a briefing that plays', () => {
    const r = enqueue({ now: u('b', 'briefing'), waiting: [u('a1', 'approval')] }, u('r', 'reply'));
    expect(r.start).toEqual(u('r', 'reply'));
    expect(r.stopFirst).toBe(true);
    expect(r.q).toEqual({ now: u('r', 'reply'), waiting: [] });
  });
  it('an approval waits behind what plays', () => {
    const r = enqueue({ now: u('r', 'reply'), waiting: [] }, u('a1', 'approval'));
    expect(r.start).toBeNull();
    expect(r.stopFirst).toBe(false);
    expect(r.q.waiting).toEqual([u('a1', 'approval')]);
  });
  it('an approval starts when nothing plays', () => {
    const r = enqueue(idle, u('a1', 'approval'));
    expect(r.start).toEqual(u('a1', 'approval'));
    expect(r.stopFirst).toBe(false);
    expect(r.q.now).toEqual(u('a1', 'approval'));
  });
  it('the waiting approvals are said together when the current one ends', () => {
    const q: Queue = { now: u('r', 'reply'), waiting: [u('a1', 'approval', 'A wants x.'), u('a2', 'approval', 'B wants y.')] };
    const r = finished(q, 'r');
    expect(r.start?.source).toBe('approval');
    expect(r.start?.text).toBe('B wants y. And 1 more.');
    expect(r.q).toEqual({ now: r.start, waiting: [] });
    expect(finished(r.q, r.start!.id)).toEqual({ q: idle, start: null });
  });
  it('an end for something else changes nothing', () => {
    const q: Queue = { now: u('r', 'reply'), waiting: [u('a1', 'approval')] };
    expect(finished(q, 'old')).toEqual({ q, start: null });
  });
});

describe('isCurrent', () => {
  it('only the newest ask may start', () => {
    expect(isCurrent(3, 3)).toBe(true);
    expect(isCurrent(2, 3)).toBe(false);
  });
});

describe('briefingDue', () => {
  const today: Today = { slot: '2026-12-02T06:45:00-05:00', until: '2026-12-02T12:00:00-05:00', sonos_played: false };
  const at = (iso: string) => Date.parse(iso);
  const base = { onOpen: true, enabled: true, state: 'idle', today, nowMs: at('2026-12-02T07:00:00-05:00'), playedOn: null, quiet: false };

  it('is due after the slot and before noon', () => {
    expect(briefingDue(base)).toBe(true);
  });
  it('is not due before the slot, at or after noon, or with no line today', () => {
    expect(briefingDue({ ...base, nowMs: at('2026-12-02T06:44:59-05:00') })).toBe(false);
    expect(briefingDue({ ...base, nowMs: at('2026-12-02T12:00:00-05:00') })).toBe(false);
    expect(briefingDue({ ...base, today: { ...today, slot: null } })).toBe(false);
    expect(briefingDue({ ...base, today: undefined })).toBe(false);
  });
  it('is not due when Sonos played it, it played here today, the phone is quiet, or it is off', () => {
    expect(briefingDue({ ...base, today: { ...today, sonos_played: true } })).toBe(false);
    expect(briefingDue({ ...base, playedOn: '2026-12-02' })).toBe(false);
    expect(briefingDue({ ...base, quiet: true })).toBe(false);
    expect(briefingDue({ ...base, onOpen: false })).toBe(false);
    expect(briefingDue({ ...base, enabled: false })).toBe(false);
  });
  it('is not due while the computer is still making or playing it on Sonos', () => {
    expect(briefingDue({ ...base, state: 'building' })).toBe(false);
    expect(briefingDue({ ...base, state: 'playing' })).toBe(false);
    expect(briefingDue({ ...base, state: 'idle' })).toBe(true);
  });
  it("follows the computer's clock, not the phone's", () => {
    // 12:00 UTC is 07:00 at the computer (UTC-5); a phone in UTC would think it is noon
    expect(briefingDue({ ...base, nowMs: at('2026-12-02T12:00:00Z') })).toBe(true);
    expect(briefingDate(today)).toBe('2026-12-02');
    expect(briefingDue({ ...base, playedOn: '2026-12-01' })).toBe(true);
  });
});

describe('shouldReadReply', () => {
  it('needs the switch, the chat on screen and a message sent from this phone', () => {
    const yes = { on: true, viewingBot: 'b', botId: 'b', startedHere: true };
    expect(shouldReadReply(yes)).toBe(true);
    expect(shouldReadReply({ ...yes, on: false })).toBe(false);
    expect(shouldReadReply({ ...yes, viewingBot: 'c' })).toBe(false);
    expect(shouldReadReply({ ...yes, viewingBot: null })).toBe(false);
    expect(shouldReadReply({ ...yes, startedHere: false })).toBe(false);
  });
});

describe('the fixed sentences', () => {
  it('are the ones the spec fixes', () => {
    expect(CANT_SPEAK).toBe("This phone can't make speech.");
    expect(GETTING_BRIEFING).toBe("Getting this morning's briefing…");
  });
});
