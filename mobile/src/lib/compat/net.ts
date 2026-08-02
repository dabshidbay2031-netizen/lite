/**
 * Network compatibility shims.
 *
 * 1. RELATIVE URLS. Every ported module calls `fetch('/api/products')` — a
 *    relative path that means "this origin" in a browser and throws in React
 *    Native. Rather than rewrite ~200 call sites (and permanently fork them
 *    from the web codebase), we wrap the global fetch and resolve any path
 *    starting with `/` against API_BASE.
 *
 * 2. `navigator.onLine`. lib/offlineQueue.ts checks it before attempting a
 *    send. React Native has no such property, so we back it with NetInfo and
 *    keep it live.
 *
 * Both are installed once at boot by ./install.ts.
 */

import NetInfo from '@react-native-community/netinfo';
import { API_BASE } from '@/lib/env';

/** Requests that take longer than this are treated as failed. Matches the
 *  budget lib/supabase.ts uses on the web — chosen for a 3G phone in Somalia,
 *  not for a fibre desktop. Uploads get their own, much larger, allowance. */
const REQUEST_TIMEOUT_MS = 20000;
const UPLOAD_TIMEOUT_MS = 120000;

/** Absolute-ise a request path. Leaves full URLs and data: URIs untouched. */
export function resolveUrl(input: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(input)) return input; // http:, https:, data:, file:
  if (input.startsWith('/')) return API_BASE + input;
  return input;
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return (input as Request).url ?? '';
}

let installed = false;

export function installFetch(): void {
  if (installed) return;
  installed = true;

  const nativeFetch = globalThis.fetch;

  const patched: typeof fetch = (input, init) => {
    let target: RequestInfo | URL = input;

    if (typeof input === 'string') {
      target = resolveUrl(input);
    } else if (!(input instanceof URL) && typeof (input as Request)?.url === 'string') {
      const resolved = resolveUrl((input as Request).url);
      // Only rebuild the Request when the URL actually changed — cloning has a
      // real cost and would consume an already-read body for no reason.
      if (resolved !== (input as Request).url) {
        target = new Request(resolved, input as Request);
      }
    }

    // A caller-supplied signal always wins; we only ADD a ceiling.
    const isUpload = init?.body instanceof FormData;
    const budget = AbortSignal.timeout(isUpload ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS);
    const signal =
      init?.signal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([init.signal as AbortSignal, budget])
        : (init?.signal ?? budget);

    return nativeFetch(target as RequestInfo, { ...init, signal });
  };

  globalThis.fetch = patched;
}

/* ── navigator.onLine ─────────────────────────────────────────────── */

let online = true;

/** Live connectivity flag. Also exposed as `navigator.onLine` for ported code. */
export function isOnline(): boolean {
  return online;
}

export function installConnectivity(): () => void {
  const nav = (globalThis as unknown as { navigator?: Record<string, unknown> }).navigator;
  if (nav && !('onLine' in nav)) {
    Object.defineProperty(nav, 'onLine', { get: () => online, configurable: true });
  }

  return NetInfo.addEventListener(state => {
    // `isInternetReachable` is null while NetInfo is still probing. Treating
    // "unknown" as offline would make the app refuse to send during the first
    // second of every cold start, so only an explicit false counts.
    online = state.isConnected !== false && state.isInternetReachable !== false;
  });
}
