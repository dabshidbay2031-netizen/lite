/**
 * OAuth plumbing for the auth screens.
 *
 * The web app hands the whole round trip to the browser: `signInWithOAuth`
 * redirects the page, Google redirects back to /auth/callback, and the Supabase
 * client picks the session out of the URL. None of that exists here —
 * `detectSessionInUrl` is OFF (see lib/supabase.ts), there is no URL bar, and
 * the return trip arrives as a DEEP LINK into the app.
 *
 * So the flow is explicit:
 *   1. ask Supabase for the provider URL but DON'T let it navigate
 *      (`skipBrowserRedirect`), because there is nothing to navigate;
 *   2. open that URL in the system auth browser, which hands us back the
 *      redirect URL the moment it matches our scheme;
 *   3. pull the code out of it and let `auth/callback` exchange it for a
 *      session.
 *
 * The redirect URI is always `hamarmall://auth/callback`, which is both a real
 * expo-router route and a registered deep link — so a link opened from an EMAIL
 * (password reset) lands on the same screen without going through step 2.
 */

import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';

import { getSupabase } from '@/lib/supabase';
import { APP_SCHEME } from '@/lib/env';

/**
 * Where a provider (or a Supabase email link) should send the user back to.
 *
 * `extraQuery` rides along untouched — Supabase preserves the query string of
 * `redirectTo`, which is the only carrier that survives the trip. That is how
 * the password-reset link tells the callback screen it is a recovery and not a
 * sign-in (`flow=recovery`), and it is why the signup screen puts the chosen
 * account type in the URL rather than trusting local storage.
 */
export function callbackRedirectUri(extraQuery?: string): string {
  const base = AuthSession.makeRedirectUri({ scheme: APP_SCHEME, path: 'auth/callback' });
  return extraQuery ? `${base}?${extraQuery}` : base;
}

export type OAuthOutcome =
  | { ok: true; url: string }
  /** `cancelled` means the user backed out — never show that as an error. */
  | { ok: false; cancelled: boolean; message?: string };

/** Run the Google sign-in round trip. Resolves once the browser has closed. */
export async function startGoogleOAuth(): Promise<OAuthOutcome> {
  const redirectTo = callbackRedirectUri();

  try {
    const { data, error } = await getSupabase().auth.signInWithOAuth({
      provider: 'google',
      // Nothing to redirect: we open the URL ourselves so we get the return
      // value back in-process instead of losing it to a page navigation.
      options: { redirectTo, skipBrowserRedirect: true },
    });

    if (error || !data?.url) {
      return { ok: false, cancelled: false, message: error?.message ?? 'Could not start Google sign-in.' };
    }

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type === 'success') return { ok: true, url: result.url };

    // 'cancel' is the user tapping Done; 'dismiss' is the sheet being swiped
    // away. Both are deliberate, and neither deserves a red banner.
    return { ok: false, cancelled: result.type === 'cancel' || result.type === 'dismiss' };
  } catch (e) {
    return {
      ok: false,
      cancelled: false,
      message: e instanceof Error ? e.message : 'Google sign-in failed.',
    };
  }
}

export interface AuthRedirect {
  /** PKCE authorization code — exchanged by auth/callback. */
  code: string | null;
  /** Implicit-flow tokens, when the project isn't on PKCE. */
  accessToken: string | null;
  refreshToken: string | null;
  /** Whatever the provider said went wrong, ready to show. */
  errorDescription: string | null;
  /** A password-reset link rather than a sign-in. */
  recovery: boolean;
}

/**
 * Read a returned redirect URL.
 *
 * Both halves are searched. Supabase's PKCE flow puts `code` in the QUERY
 * string, while the implicit flow puts the tokens in the FRAGMENT — and the
 * fragment never reaches expo-router's params, so anything that only looked at
 * route params would silently see an empty URL on half the configurations.
 * Parsed by hand rather than through `URL`, which is not reliable for a custom
 * scheme.
 */
export function parseAuthRedirect(url: string): AuthRedirect {
  const hashAt = url.indexOf('#');
  const hash = hashAt >= 0 ? url.slice(hashAt + 1) : '';
  const head = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const queryAt = head.indexOf('?');
  const query = queryAt >= 0 ? head.slice(queryAt + 1) : '';

  const inQuery = new URLSearchParams(query);
  const inHash = new URLSearchParams(hash);
  const pick = (key: string) => inQuery.get(key) ?? inHash.get(key);

  return {
    code: pick('code'),
    accessToken: pick('access_token'),
    refreshToken: pick('refresh_token'),
    errorDescription: pick('error_description') ?? pick('error'),
    // `type=recovery` is Supabase's own marker; `flow=recovery` is ours, added
    // to the reset link's redirect. An account type is never 'recovery', so the
    // two uses of `type` can't collide.
    recovery: pick('flow') === 'recovery' || pick('type') === 'recovery',
  };
}
