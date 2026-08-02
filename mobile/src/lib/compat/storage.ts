/**
 * A synchronous `localStorage` for React Native.
 *
 * WHY THIS EXISTS
 * The web app stores its caches, cart, wishlist, cashier session and on-device
 * affinity profile in `localStorage` — a SYNCHRONOUS API. React Native only
 * ships AsyncStorage. Rewriting every caller to be async would fork ~15 modules
 * away from the web codebase permanently, and would make reducers and render
 * paths async, which they cannot be.
 *
 * So instead: an in-memory Map is the source of truth for reads (synchronous,
 * exactly like the browser), and writes are mirrored to AsyncStorage on a short
 * debounce. `hydrate()` fills the Map from disk once at boot, BEFORE the app
 * tree renders — so by the time any module calls `localStorage.getItem`, the
 * real value is already there.
 *
 * The upshot: lib/affinity.ts, lib/offlineQueue.ts, lib/cashierSession.ts,
 * context/AppContext.tsx and friends are byte-for-byte the web files. A fix on
 * the web ports across with a copy.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

/** Namespace on disk, so app keys can never collide with a library's. */
const PREFIX = 'ls:';

const mem = new Map<string, string>();

/* Keys touched since the last flush. We persist deltas rather than the whole
   map — the product catalog cache alone is several hundred KB, and rewriting
   it on every cart tap would burn battery and jank the UI thread. */
const dirty = new Set<string>();
const removed = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** Coalesce a burst of writes (a reducer updating cart + wishlist together). */
const FLUSH_DEBOUNCE_MS = 300;

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flush();
  }, FLUSH_DEBOUNCE_MS);
}

/** Write pending changes to disk. Safe to call at any time. */
export async function flush(): Promise<void> {
  if (!dirty.size && !removed.size) return;

  const sets: [string, string][] = [];
  for (const k of dirty) {
    const v = mem.get(k);
    if (v !== undefined) sets.push([PREFIX + k, v]);
  }
  const dels = [...removed].map(k => PREFIX + k);

  dirty.clear();
  removed.clear();

  try {
    if (sets.length) await AsyncStorage.multiSet(sets);
    if (dels.length) await AsyncStorage.multiRemove(dels);
  } catch {
    /* Disk full or storage unavailable. The in-memory copy still serves this
       session — matching browser behaviour when a quota error is swallowed. */
  }
}

let hydrated = false;

/**
 * Load persisted values into memory. Call once, and AWAIT it, before rendering
 * the app — see src/app/_layout.tsx. Calling it twice is a no-op.
 */
export async function hydrate(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(PREFIX));
    if (!keys.length) return;
    const pairs = await AsyncStorage.multiGet(keys);
    for (const [k, v] of pairs) {
      if (v != null) mem.set(k.slice(PREFIX.length), v);
    }
  } catch {
    /* Start with an empty cache — every caller already treats a cache miss as
       normal, so a corrupt store degrades to "first launch", never to a crash. */
  }
}

/** Has boot-time hydration finished? Used by the splash gate. */
export function isHydrated(): boolean {
  return hydrated;
}

/** The `Storage` interface the browser exposes on `window.localStorage`. */
export const memoryStorage: Storage = {
  get length() {
    return mem.size;
  },
  key(index: number): string | null {
    return [...mem.keys()][index] ?? null;
  },
  getItem(key: string): string | null {
    const v = mem.get(key);
    return v === undefined ? null : v;
  },
  setItem(key: string, value: string): void {
    mem.set(key, String(value));
    removed.delete(key);
    dirty.add(key);
    scheduleFlush();
  },
  removeItem(key: string): void {
    mem.delete(key);
    dirty.delete(key);
    removed.add(key);
    scheduleFlush();
  },
  clear(): void {
    for (const k of mem.keys()) removed.add(k);
    mem.clear();
    dirty.clear();
    scheduleFlush();
  },
};
