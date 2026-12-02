import AsyncStorage from '@react-native-async-storage/async-storage';

import { clearCache } from './cache';
import { DEFAULT_PREFS, briefingPlayedOn, loadSpeechPrefs, saveSpeechPrefs, setBriefingPlayed } from './speechPrefs';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories cannot import
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

beforeEach(() => AsyncStorage.clear());

describe('speech prefs', () => {
  it('start as replies off, approvals on, the briefing on open on', async () => {
    expect(DEFAULT_PREFS).toEqual({ readReplies: false, readApprovals: true, briefingOnOpen: true });
    expect(await loadSpeechPrefs()).toEqual(DEFAULT_PREFS);
  });
  it('round-trip, and survive clearing the cache (sign-out)', async () => {
    await saveSpeechPrefs({ readReplies: true, readApprovals: false, briefingOnOpen: false });
    await clearCache();
    expect(await loadSpeechPrefs()).toEqual({ readReplies: true, readApprovals: false, briefingOnOpen: false });
  });
  it('read a damaged entry as the defaults, field by field', async () => {
    await AsyncStorage.setItem('openzenbot.speech.prefs', '{"readReplies": "yes", "readApprovals": false');
    expect(await loadSpeechPrefs()).toEqual(DEFAULT_PREFS);
    await AsyncStorage.setItem('openzenbot.speech.prefs', '{"readReplies": "yes", "readApprovals": false}');
    expect(await loadSpeechPrefs()).toEqual({ ...DEFAULT_PREFS, readApprovals: false });
  });
  it('keep the date the briefing last played automatically, per computer', async () => {
    expect(await briefingPlayedOn('a.ts.net')).toBeNull();
    await setBriefingPlayed('a.ts.net', '2026-12-02');
    expect(await briefingPlayedOn('a.ts.net')).toBe('2026-12-02');
    expect(await briefingPlayedOn('b.ts.net')).toBeNull();
  });
});
