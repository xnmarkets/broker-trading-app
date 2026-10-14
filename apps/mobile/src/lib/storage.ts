import AsyncStorage from '@react-native-async-storage/async-storage';

const KEYS = {
  accountId: 'protrade.accountId',
  clientId: 'protrade.clientId',
  favorites: 'protrade.favorites',
  indicators: 'protrade.indicators',
  timeframe: 'protrade.timeframe',
  lastLots: 'protrade.lastLots',
  dismissedBanners: 'protrade.dismissedBanners',
} as const;

export type StorageKey = keyof typeof KEYS;

export async function load<T>(key: StorageKey, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(KEYS[key]);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export async function save(key: StorageKey, value: unknown): Promise<void> {
  try {
    if (value === null || value === undefined) await AsyncStorage.removeItem(KEYS[key]);
    else await AsyncStorage.setItem(KEYS[key], JSON.stringify(value));
  } catch {
    // Preferences are best-effort.
  }
}
