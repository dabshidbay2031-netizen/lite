/**
 * Set a new password.
 *
 * PORT OF: views/ResetPasswordView.tsx
 *
 * Reached only after auth/callback has already established a temporary
 * session from the recovery link — this screen just collects a new password
 * and calls `updateUser({ password })`. If there's no session (the screen was
 * opened directly, or the link was already used), it sends the user back to
 * request a fresh one rather than showing a form that can't work.
 */

import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { AuthLayout, AuthLogo, AuthCard, AuthCardTitle, AuthError } from '@/components/account/AuthLayout';
import { PasswordInput } from '@/components/account/PasswordInput';
import { Button, Spinner, Text } from '@/ui';
import { getSupabase } from '@/lib/supabase';
import { space } from '@/theme';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await getSupabase().auth.getSession();
        setHasSession(!!data.session);
      } catch {
        setHasSession(false);
      }
      setChecking(false);
    })();
  }, []);

  async function handleSave() {
    if (password.length < 6) { setError('Password must be at least 6 characters'); return; }
    if (password !== confirm) { setError('Passwords do not match'); return; }
    setError('');
    setSaving(true);
    const { error: err } = await getSupabase().auth.updateUser({ password });
    setSaving(false);
    if (err) { setError(err.message); return; }
    setDone(true);
    setTimeout(() => router.replace('/profile'), 1400);
  }

  if (checking) {
    return (
      <AuthLayout headerTitle="Reset password" center>
        <Spinner />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout headerTitle="Reset password" center>
      <AuthLogo emoji="🔑" subtitle="Set a new password" />

      <AuthCard>
        {!hasSession ? (
          <>
            <AuthCardTitle
              title="Reset link expired"
              subtitle="This password-reset link is invalid or has expired. Request a new one from the sign-in page."
            />
            <Button title="Back to sign in" full onPress={() => router.replace('/auth/login')} />
          </>
        ) : done ? (
          <View style={{ alignItems: 'center', gap: space[2] }}>
            <Text style={{ fontSize: 40 }}>✅</Text>
            <Text variant="heading">Password updated</Text>
            <Text variant="bodySm" tone="muted">Signing you in…</Text>
          </View>
        ) : (
          <>
            <AuthCardTitle
              title="Choose a new password"
              subtitle="Enter a new password for your account."
            />

            <AuthError message={error} />

            <PasswordInput
              label="New password"
              placeholder="Min. 6 characters"
              value={password}
              onChangeText={setPassword}
              visible={showPass}
              onToggleVisible={() => setShowPass(v => !v)}
              autoFocus
            />
            <PasswordInput
              label="Confirm password"
              placeholder="Repeat password"
              value={confirm}
              onChangeText={setConfirm}
              visible={showPass}
              onToggleVisible={() => setShowPass(v => !v)}
              returnKeyType="done"
              onSubmitEditing={handleSave}
            />

            <Button
              title="Update password"
              full
              size="lg"
              loading={saving}
              disabled={saving || password.length < 6 || !confirm}
              onPress={handleSave}
            />
          </>
        )}
      </AuthCard>
    </AuthLayout>
  );
}
