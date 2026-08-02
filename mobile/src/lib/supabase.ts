/**
 * Supabase client for React Native.
 *
 * Same shape as the web app's lib/supabase.ts — `getSupabase()` returns a lazily
 * created singleton — so every module ported from the web (AuthContext,
 * clientAuth, useRealtimePing…) imports it unchanged.
 *
 * Three things differ from the browser build, all forced by the platform:
 *
 *   1. STORAGE. GoTrue persists the session through AsyncStorage rather than
 *      localStorage. It must be the REAL AsyncStorage, not the synchronous shim
 *      in compat/storage.ts — GoTrue awaits these calls, and its refresh token
 *      has to survive a cold start before hydration has run.
 *
 *   2. detectSessionInUrl: false. There is no URL bar. OAuth returns through a
 *      deep link, and the auth screen hands the code to `exchangeCodeForSession`
 *      explicitly. Leaving this on makes GoTrue look for a location that does
 *      not exist.
 *
 *   3. AUTO-REFRESH IS APP-STATE DRIVEN. A backgrounded app gets its timers
 *      throttled or killed by iOS and Android, so the web app's "keep a timer
 *      running forever" model silently stops renewing sessions. We stop the
 *      refresh loop on background and start it on foreground — the officially
 *      supported pattern for React Native.
 *
 * There is deliberately NO admin client here. The service-role key must never
 * ship in an app binary; every privileged operation goes through the existing
 * Next.js API routes, which already enforce authorization in lib/apiAuth.ts.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, type AppStateStatus } from 'react-native';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '@/lib/env';

let _supabase: SupabaseClient | null = null;
let _appStateHooked = false;

/**
 * A phone on a Somali mobile network is the target, not a fibre desktop: 15s
 * matches the budget the web app settled on after "signal timed out" reports.
 * Storage transfers (product photos, chat images) get far longer — a
 * multi-megabyte upload legitimately exceeds any request-sized budget.
 */
const REQUEST_TIMEOUT_MS = 15000;
const STORAGE_TIMEOUT_MS = 120000;

function reqUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return (input as Request).url ?? '';
}

const fetchWithTimeout: typeof fetch = (input, init) => {
  const ms = reqUrl(input).includes('/storage/v1/') ? STORAGE_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
  const budget = AbortSignal.timeout(ms);
  const signal =
    init?.signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([init.signal as AbortSignal, budget])
      : budget;
  return fetch(input, { ...init, signal });
};

/**
 * Tie token auto-refresh to app visibility. Without this a session can expire
 * while the app sits in the background and the user returns to a silent
 * logged-out state — the single most common Supabase-on-RN complaint.
 */
function hookAppState(client: SupabaseClient) {
  if (_appStateHooked) return;
  _appStateHooked = true;

  const apply = (status: AppStateStatus) => {
    if (status === 'active') client.auth.startAutoRefresh();
    else client.auth.stopAutoRefresh();
  };

  apply(AppState.currentState);
  AppState.addEventListener('change', apply);
}

/** The app's Supabase client. Throws only if the build was never configured. */
export function getSupabase(): SupabaseClient {
  if (!_supabase) {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      throw new Error(
        'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY — see mobile/.env.example',
      );
    }
    _supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: AsyncStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
      global: { fetch: fetchWithTimeout },
    });
    hookAppState(_supabase);
  }
  return _supabase;
}
