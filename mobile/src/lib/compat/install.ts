/**
 * Boot-time compatibility installation.
 *
 * Call `installCompat()` ONCE, at the very top of the module graph, and await
 * `hydrate()` before rendering. src/app/_layout.tsx does both.
 *
 * After this runs, the modules ported verbatim from the web app —
 * lib/affinity, lib/offlineQueue, lib/cashierSession, lib/receiptSettings,
 * lib/useFeedTiers, context/AppContext, context/AuthContext
 * — behave exactly as they do in a browser.
 */

import 'react-native-url-polyfill/auto';

import { memoryStorage, hydrate as hydrateStorage, flush } from './storage';
import { installFetch, installConnectivity } from './net';

let done = false;
let unsubscribeConnectivity: (() => void) | null = null;

export function installCompat(): void {
  if (done) return;
  done = true;

  // `localStorage` — synchronous reads, disk-backed writes. See ./storage.ts.
  if (!('localStorage' in globalThis)) {
    Object.defineProperty(globalThis, 'localStorage', {
      value: memoryStorage,
      writable: false,
      configurable: true,
    });
  }

  installFetch();
  unsubscribeConnectivity = installConnectivity();
}

/** Load persisted state. Await before first render. */
export const hydrate = hydrateStorage;

/** Persist immediately — call when the app backgrounds so nothing is lost. */
export const flushStorage = flush;

/** Only needed in tests; the shims live for the process lifetime otherwise. */
export function uninstallCompat(): void {
  unsubscribeConnectivity?.();
  unsubscribeConnectivity = null;
  done = false;
}
