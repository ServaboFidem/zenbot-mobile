// This phone's pairing: the host, the phone's id and name, and the credential. Kept in secure storage (the
// Android Keystore) only. The credential is never shown and never leaves except in the Authorization header.
import * as SecureStore from 'expo-secure-store';

export interface Pairing {
  host: string;
  phoneId: string;
  name: string;
  credential: string;
}

const KEY = 'openzenbot.pairing';

export async function loadPairing(): Promise<Pairing | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (typeof p?.host === 'string' && typeof p?.credential === 'string' && p.credential.startsWith('ozp_')) return p;
  } catch {
    // unreadable storage counts as not paired
  }
  return null;
}

export async function savePairing(p: Pairing): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(p));
}

export async function clearPairing(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}
