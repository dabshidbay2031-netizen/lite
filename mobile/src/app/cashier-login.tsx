/**
 * Staff sign in.
 *
 * PORT OF: views/CashierLoginView.tsx
 *
 * Cashiers are NOT Supabase auth users — they sign in with a phone + password
 * the owner set up, and the server hands back a signed X-Cashier-Token (see
 * lib/cashierAuth.ts) that every subsequent staff API call carries. On
 * success `loginAsCashier` persists that session and the whole app's role
 * gating (RouteGuard, the bottom tabs) switches to the cashier's privileges.
 */

import React, { useState } from 'react';
import { useRouter } from 'expo-router';

import { AuthLayout, AuthLogo, AuthCard, AuthCardTitle, AuthError, AuthSwitch } from '@/components/account/AuthLayout';
import { PasswordInput } from '@/components/account/PasswordInput';
import { Button, Input } from '@/ui';
import { useCashier, type CashierSession } from '@/context/CashierContext';

export default function CashierLoginScreen() {
  const router = useRouter();
  const { loginAsCashier } = useCashier();

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleLogin() {
    if (!phone.trim() || !password) { setError('Enter your phone and password'); return; }
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/cashiers/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phone.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? 'Login failed');
        setLoading(false);
        return;
      }
      loginAsCashier(data as CashierSession);
      const privileges = (data.privileges as string[] | undefined) ?? [];
      router.replace(privileges.includes('pos') ? '/pos' : '/');
    } catch {
      setError('Network error — please try again');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout headerTitle="Staff sign in" center>
      <AuthLogo emoji="🏪" subtitle="Sign in with your cashier account" />

      <AuthCard>
        <AuthCardTitle title="Staff login" />
        <AuthError message={error} />

        <Input
          label="Phone number"
          placeholder="+252…"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
        />

        <PasswordInput
          label="Password"
          placeholder="Your password"
          value={password}
          onChangeText={setPassword}
          visible={showPass}
          onToggleVisible={() => setShowPass(v => !v)}
          returnKeyType="done"
          onSubmitEditing={handleLogin}
          textContentType="password"
          autoComplete="current-password"
        />

        <Button title="Log in as staff" full size="lg" loading={loading} onPress={handleLogin} />

        <AuthSwitch
          prompt="Business owner?"
          actionLabel="Sign in here"
          onPress={() => router.replace('/auth/login')}
        />
      </AuthCard>
    </AuthLayout>
  );
}
