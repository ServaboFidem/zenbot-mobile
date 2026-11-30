// What last loaded, kept so the app can show it while the computer cannot be reached. Never holds the credential.
import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'openzenbot.cache.';

export async function readCache<T>(key: string): Promise<{ at: number; value: T } | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function writeCache<T>(key: string, value: T): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value }));
  } catch {
    // a full or failing store only loses the offline copy
  }
}

export async function clearCache(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(PREFIX));
    await AsyncStorage.multiRemove(keys);
  } catch {
    // nothing to clear
  }
}
