/**
 * Sign in.
 *
 * PORT OF: views/LoginView.tsx
 *
 * Same two methods as the web (email/password, Google) behind the same tabs.
 * Two things change, both because there is no browser:
 *
 *   • Google is a system auth-browser round trip that comes back as a deep
 *     link, so it hands off to `auth/callback` — see components/account/oauth.
 *   • "Forgot password" points its reset link at `hamarmall://auth/callback`
 *     with `flow=recovery`, which is how the callback screen knows to open the
 *     set-a-new-password screen instead of dropping the user into the app.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import {
  AuthCard, AuthCardTitle, AuthError, AuthLayout, AuthLogo, AuthNote, AuthSwitch,
} from '@/components/account/AuthLayout';
import { PasswordInput } from '@/components/account/PasswordInput';
import { GoogleButton, GoogleNote } from '@/components/account/GoogleButton';
import { callbackRedirectUri, startGoogleOAuth } from '@/components/account/oauth';
import { useApp } from '@/context/AppContext';
import { getSupabase } from '@/lib/supabase';
import { Button, Chip, Input, Text } from '@/ui';
import { space } from '@/theme';

type Tab = 'email' | 'google';

export default function LoginScreen() {
  const router = useRouter();
  const { toast } = useApp();

  const [tab, setTab] = useState<Tab>('email');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resetSent, setResetSent] = useState(false);

  const switchTab = (t: Tab) => { setTab(t); setError(''); setLoading(false); };

  /* ── Forgot password ─────────────────────────────────────────────── */
  async function handleForgotPassword() {
    const addr = email.trim();
    if (!addr) {
      setError('Enter your email above first, then tap “Forgot password”.');
      return;
    }
    setError(''); setLoading(true);
    try {
      const { error: err } = await getSupabase().auth.resetPasswordForEmail(addr, {
        redirectTo: callbackRedirectUri('flow=recovery'),
      });
      // Rate limiting is the one failure worth naming: it tells the user to
      // wait instead of tapping again, and it leaks nothing about the address.
      // Every other outcome shows the same confirmation, so this screen can't
      // be used to discover which emails have accounts.
      if (err && /rate|too many/i.test(err.message)) {
        setError('Too many attempts — wait a minute and try again.');
        return;
      }
      setResetSent(true);
    } catch {
      const msg = 'Couldn’t send the reset email. Check your connection and try again.';
      setError(msg);
      toast(msg, 'error');
    } finally {
      setLoading(false);
    }
  }

  /* ── Email / password ────────────────────────────────────────────── */
  async function handleEmailLogin() {
    if (!email.trim()) { setError('Enter your email'); return; }
    if (!password) { setError('Enter your password'); return; }
    setError(''); setLoading(true);

    try {
      const { error: err } = await getSupabase().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (err) {
        const msg = err.message || '';
        setError(
          /invalid|credentials/i.test(msg)
            ? 'Wrong email or password. Please try again.'
            : msg || 'Sign-in failed. Please try again.',
        );
        setLoading(false);
        return;
      }
      // Replace rather than push: the auth screens are a modal stack, and
      // leaving this one on it lets a back-swipe return to a form the user has
      // already completed.
      router.replace('/profile');
    } catch {
      const msg = 'Network error — check your connection and try again.';
      setError(msg);
      toast(msg, 'error');
      setLoading(false);
    }
  }

  /* ── Google ──────────────────────────────────────────────────────── */
  async function handleGoogleLogin() {
    setError(''); setLoading(true);
    const result = await startGoogleOAuth();
    setLoading(false);

    if (!result.ok) {
      if (result.cancelled) return;          // backed out on purpose
      const msg = result.message ?? 'Google sign-in failed.';
      setError(msg);
      toast(msg, 'error');
      return;
    }
    // The browser handed back the redirect URL; the callback screen turns it
    // into a session. It stays a route so a cold-start deep link — the same URL
    // arriving without this screen in the picture — lands in the same place.
    router.replace({ pathname: '/auth/callback', params: { url: result.url } });
  }

  return (
    <AuthLayout headerTitle="Sign in" center>
      <AuthLogo emoji="🏪" subtitle="Business Portal" />

      <AuthCard>
        <AuthCardTitle title="Welcome back" subtitle="Sign in to your account" />

        <View style={styles.tabs}>
          <Chip label="✉️ Email" active={tab === 'email'} onPress={() => switchTab('email')} />
          <Chip label="🌐 Google" active={tab === 'google'} onPress={() => switchTab('google')} />
        </View>

        <AuthError message={error} />

        {tab === 'email' ? (
          <>
            <Input
              label="Email Address"
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="next"
            />

            <View style={styles.passwordBlock}>
              <PasswordInput
                label="Password"
                placeholder="••••••••"
                value={password}
                onChangeText={setPassword}
                visible={showPass}
                onToggleVisible={() => setShowPass(v => !v)}
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={handleEmailLogin}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Forgot password"
                disabled={loading}
                hitSlop={8}
                onPress={handleForgotPassword}
                style={styles.forgot}
              >
                <Text variant="caption" weight="bold" tone="primary">Forgot password?</Text>
              </Pressable>
            </View>

            {resetSent ? (
              <AuthNote>
                <Text variant="bodySm">
                  📧 If an account exists for {email.trim()}, we’ve sent a password-reset
                  link. Open it on this device to set a new password.
                </Text>
              </AuthNote>
            ) : null}

            <Button
              title="Sign In →"
              size="lg"
              full
              loading={loading}
              disabled={!email.trim() || !password}
              onPress={handleEmailLogin}
            />
          </>
        ) : (
          <View style={styles.googleBlock}>
            <GoogleButton loading={loading} onPress={handleGoogleLogin} />
            <GoogleNote>You’ll be sent to Google to sign in securely.</GoogleNote>
          </View>
        )}
      </AuthCard>

      <AuthSwitch
        prompt="New here?"
        actionLabel="Create an account"
        onPress={() => router.replace('/auth/signup')}
      />
      <AuthSwitch
        prompt="Staff member?"
        actionLabel="Log in here"
        onPress={() => router.replace('/cashier-login')}
      />
      <Pressable
        accessibilityRole="link"
        hitSlop={8}
        onPress={() => router.replace('/')}
        style={styles.backToShop}
      >
        <Text variant="caption" tone="muted">← Back to shop</Text>
      </Pressable>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: space[2] },
  passwordBlock: { gap: space[1] },
  forgot: { alignSelf: 'flex-start', paddingVertical: space[1], paddingLeft: 2 },
  googleBlock: { paddingVertical: space[1] },
  backToShop: { alignSelf: 'center', paddingVertical: space[2] },
});
