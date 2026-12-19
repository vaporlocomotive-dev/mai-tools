/**
 * @param durationMs cache duration (milliseconds)
 * @param onCacheExpired function to load latest value when cache is expired
 * @param onCacheMiss function to load latest value on cache miss
 */
export async function cached<T>(
  key: string,
  durationMs: number,
  onCacheExpired: (expiredValue: T) => Promise<T>,
  onCacheMiss: () => Promise<T>,
  now: number = Date.now()
): Promise<T> {
  let item: string | null = null;
  try {
    item = window.localStorage.getItem(key);
  } catch (err) {
    console.warn(`Failed to read cache key ${key}`, err);
    item = null;
  }
  if (item) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(item);
    } catch {
      parsed = null;
    }
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      'value' in parsed
    ) {
      const {value, expiration} = parsed as {value: T; expiration: unknown};
      if (typeof expiration === 'number' && Number.isFinite(expiration)) {
        if (expiration > now) {
          // valid
          // console.log(`Found cache: ${key}=${value}`);
          return value;
        } else {
          return onCacheExpired(value);
        }
      }
    }
    expireCache(key);
  }

  // not found
  const value = await onCacheMiss();
  addToCache(key, value, durationMs, now);
  return value;
}

export function addToCache<T>(key: string, value: T, durationMs: number, now: number = Date.now()) {
  try {
    window.localStorage.setItem(key, JSON.stringify({value, expiration: now + durationMs}));
  } catch (err) {
    console.warn(`Failed to write cache key ${key}`, err);
  }
}

export function expireCache(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch (err) {
    console.warn(`Failed to remove cache key ${key}`, err);
  }
}
