// The phone's own speech switches, and the date the morning briefing last played on its own, per computer. Kept
// apart from the cache's prefix, so signing out keeps them.
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface SpeechPrefs { readReplies: boolean; readApprovals: boolean; briefingOnOpen: boolean }

export const DEFAULT_PREFS: SpeechPrefs = { readReplies: false, readApprovals: true, briefingOnOpen: true };
const PREFS = 'openzenbot.speech.prefs';
const PLAYED = 'openzenbot.speech.briefingPlayed.';

export async function loadSpeechPrefs(): Promise<SpeechPrefs> {
  let raw: unknown = null;
  try {
    raw = JSON.parse((await AsyncStorage.getItem(PREFS)) ?? 'null');
  } catch {
    raw = null;
  }
  const out = { ...DEFAULT_PREFS };
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(DEFAULT_PREFS) as (keyof SpeechPrefs)[]) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === 'boolean') out[k] = v;
    }
  }
  return out;
}

export async function saveSpeechPrefs(p: SpeechPrefs): Promise<void> {
  await AsyncStorage.setItem(PREFS, JSON.stringify(p));
}

export async function briefingPlayedOn(host: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(PLAYED + host);
  } catch {
    return null;
  }
}

export async function setBriefingPlayed(host: string, date: string): Promise<void> {
  await AsyncStorage.setItem(PLAYED + host, date);
}
