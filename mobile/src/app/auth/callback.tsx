/**
 * Signing in — OAuth / password-reset callback.
 *
 * PORT OF: views/AuthCallbackView.tsx
 *
 * On the web, Supabase's client auto-detects the session from the URL. Here
 * `detectSessionInUrl` is OFF (see lib/supabase.ts) — there is no URL bar, and
 * the return trip arrives as a DEEP LINK the app opened itself. Two ways in:
 *
 *   1. `router.replace('/auth/callback', { params: { url, type, name, … } })`
 *      — the signup/login screens push here directly after
 *      `startGoogleOAuth()` resolves, with the account type carried in route
 *      params (see components/account/oauth.ts for why: it's the only copy
 *      guaranteed to survive the round trip to Google).
 *   2. A deep link the OS hands straight to this route — a password-reset
 *      email opened on the phone. `useURL()` picks that up.
 *
 * Either way the code is exchanged for a session, then routed: a recovery link
 * goes to /auth/reset, a brand-new signup POSTs its store/profile row (wrapped
 * in markSignupInFlight/clearSignupInFlight so AuthContext can't race it and
 * stamp a new BUSINESS as a plain customer — see AuthContext's comments), and
 * everyone else lands on /profile.
 */

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';

import { Text } from '@/ui';
import { getSupabase } from '@/lib/supabase';
import { clearSignupInFlight } from '@/context/AuthContext';
import { parseAuthRedirect } from '@/components/account/oauth';
import { colors, space } from '@/theme';
import type { AccountType } from '@/lib/types';

export default function AuthCallbackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    url?: string;
    type?: string;
    name?: string;
    gender?: string;
    birthYear?: string;
  }>();
  const linkedUrl = Linking.useURL();

  const [status, setStatus] = useState('Completing sign-in…');
  const ran = useRef(false);

  useEffect(() => {
    // Deep links can fire this effect more than once (a stale re-render, the
    // OS re-delivering the link) — only the first attempt should run.
    if (ran.current) return;
    ran.current = true;

    const returnUrl = params.url ?? linkedUrl ?? '';
    const redirect = parseAuthRedirect(returnUrl);

    (async () => {
      const sb = getSupabase();

      if (redirect.errorDescription) {
        setStatus('Sign-in failed. Returning…');
        clearSignupInFlight();
        setTimeout(() => router.replace('/auth/login'), 1800);
        return;
      }

      // Exchange whatever the redirect carried for a real session.
      try {
        if (redirect.code) {
          const { error } = await sb.auth.exchangeCodeForSession(redirect.code);
          if (error) throw error;
        } else if (redirect.accessToken && redirect.refreshToken) {
          const { error } = await sb.auth.setSession({
            access_token: redirect.accessToken,
            refresh_token: redirect.refreshToken,
          });
          if (error) throw error;
        }
        // Neither present: this route was opened directly (e.g. resumed from
        // a cold start) rather than as part of a fresh round trip. Fall
        // through — getSession() below picks up whatever is already stored.
      } catch {
        setStatus('Sign-in failed. Returning…');
        clearSignupInFlight();
        setTimeout(() => router.replace('/auth/login'), 1800);
        return;
      }

      // Poll briefly: exchangeCodeForSession resolves before the client has
      // always finished persisting, and a session read one tick too early
      // would wrongly look like a failure.
      let session = null;
      for (let i = 0; i < 10; i++) {
        const { data } = await sb.auth.getSession();
        if (data.session) { session = data.session; break; }
        await new Promise(r => setTimeout(r, 300));
      }

      if (!session) {
        setStatus('Sign-in failed. Returning…');
        clearSignupInFlight();
        setTimeout(() => router.replace('/auth/login'), 1800);
        return;
      }

      if (redirect.recovery) {
        setStatus('Opening password reset…');
        router.replace('/auth/reset');
        return;
      }

      const uid = session.user.id;
      const accountType = (params.type as AccountType | undefined) ?? null;

      if (accountType) {
        setStatus('Setting up your account…');
        const isSeller = accountType === 'business' || accountType === 'supplier' || accountType === 'agent';
        const name = params.name ?? '';

        const [endpoint, body] = isSeller
          ? ['/api/suppliers', { name: name || 'My Business', authUserId: uid, accountType }] as const
          : ['/api/profile', {
              id: uid,
              fullName: name || (session.user.user_metadata?.full_name as string | undefined) || '',
              phone: session.user.phone ?? '',
              avatar: '👤',
              gender: params.gender ?? '',
              birthYear: params.birthYear ? Number(params.birthYear) : null,
            }] as const;

        // A failure here used to be swallowed, leaving a Google login with no
        // store — which AuthContext then "helpfully" turned into a customer
        // account. Check the response and retry once before giving up.
        let created = false;
        for (let attempt = 0; attempt < 2 && !created; attempt++) {
          try {
            const res = await fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            });
            created = res.ok;
          } catch { /* network — retry below */ }
          if (!created && attempt === 0) await new Promise(r => setTimeout(r, 800));
        }

        clearSignupInFlight();

        if (!created) {
          setStatus("Couldn't finish setting up your store. Taking you to your profile…");
          setTimeout(() => router.replace('/profile'), 2200);
          return;
        }

        // A new seller's next step is paying for the store, so land them on
        // Billing rather than a profile page they have no reason to visit yet.
        if (isSeller && accountType !== 'agent') { router.replace('/billing'); return; }
      } else {
        clearSignupInFlight();
      }

      router.replace('/profile');
    })();
  }, [params.url, params.type, params.name, params.gender, params.birthYear, linkedUrl, router]);

  return (
    <View style={styles.root}>
      <Text style={styles.emoji}>🏪</Text>
      <Text variant="title">Hamar Mall</Text>
      <Text variant="bodySm" tone="muted">{status}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[3],
    backgroundColor: colors.bg,
  },
  emoji: { fontSize: 40 },
});
