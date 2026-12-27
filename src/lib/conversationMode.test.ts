import { cleanTranscript, conversationStatusLine, newRoomBotPosts, shouldListen } from './conversationMode';
import { enqueue, finished, narratedBy, type Queue, type Utterance } from './speech';

describe('conversationMode', () => {
  it('cleans transcripts and drops blank or noise-only artifacts', () => {
    expect(cleanTranscript('  Hello   ZenBot!  ')).toBe('Hello ZenBot!');
    expect(cleanTranscript('')).toBe('');
    expect(cleanTranscript('   ')).toBe('');
    expect(cleanTranscript('[BLANK_AUDIO]')).toBe('');
    expect(cleanTranscript(' (silence) ... ')).toBe('');
    expect(cleanTranscript('...')).toBe('');
  });

  it('enforces strict half-duplex listening', () => {
    const base = {
      active: true,
      muted: false,
      busy: false,
      speaking: false,
      waitingApproval: false,
      foreground: true,
      ready: true,
    };
    expect(shouldListen(base)).toBe(true);
    expect(shouldListen({ ...base, active: false })).toBe(false);
    expect(shouldListen({ ...base, muted: true })).toBe(false);
    expect(shouldListen({ ...base, busy: true })).toBe(false);
    expect(shouldListen({ ...base, speaking: true })).toBe(false);
    expect(shouldListen({ ...base, waitingApproval: true })).toBe(false);
    expect(shouldListen({ ...base, foreground: false })).toBe(false);
    expect(shouldListen({ ...base, ready: false })).toBe(false);
  });

  it('formats status lines for each phase', () => {
    expect(conversationStatusLine('listening', 'ZenBot')).toBe('Listening…');
    expect(conversationStatusLine('hearing', 'ZenBot')).toBe('Hearing you…');
    expect(conversationStatusLine('transcribing', 'ZenBot')).toBe('Transcribing…');
    expect(conversationStatusLine('waiting', 'Research Partner')).toBe('Research Partner is thinking…');
    expect(conversationStatusLine('speaking', 'Research Partner')).toBe('Research Partner is speaking…');
    expect(conversationStatusLine('error', 'ZenBot', 'Microphone permission is off.')).toBe('Microphone permission is off.');
  });

  it('extracts only new non-PASS bot posts from a room in order', () => {
    const seen = new Set(['p1', 'p2']);
    const posts = [
      { id: 'p1', author: 'personal-assistant', text: 'Old reply' },
      { id: 'p2', author: 'user', text: 'New question' },
      { id: 'p3', author: 'personal-assistant', text: 'PASS' },
      { id: 'p4', author: 'research-partner', text: 'Here is what I found.' },
      { id: 'p5', author: 'user', text: 'Follow up' },
      { id: 'p6', author: 'personal-assistant', text: 'Good summary.' },
    ];
    expect(newRoomBotPosts(seen, posts).map(p => p.id)).toEqual(['p4', 'p6']);
  });
});

describe('narrator attribution and room speech queue', () => {
  it('prefixes spoken text with "<Bot> says." without double-prefixing', () => {
    expect(narratedBy('ZenBot', 'Your calendar is clear.')).toBe('ZenBot says. Your calendar is clear.');
    expect(narratedBy('Research Partner', 'Research Partner says hello.')).toBe('Research Partner says hello.');
    expect(narratedBy('ZenBot', '   ')).toBe('');
  });

  it('queues room turns in order instead of cutting off the current speaker', () => {
    const empty: Queue = { now: null, waiting: [] };
    const u1: Utterance = { id: 'r1', source: 'room', text: 'ZenBot says. First.' };
    const u2: Utterance = { id: 'r2', source: 'room', text: 'Research Partner says. Second.' };
    const r1 = enqueue(empty, u1);
    expect(r1.start).toEqual(u1);
    const r2 = enqueue(r1.q, u2);
    expect(r2.start).toBeNull();
    expect(r2.stopFirst).toBe(false);
    expect(r2.q.waiting).toEqual([u2]);

    const next = finished(r2.q, 'r1');
    expect(next.start).toEqual(u2);
    expect(next.q.now).toEqual(u2);
    expect(next.q.waiting).toEqual([]);
  });
});
