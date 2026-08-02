/**
 * Create account.
 *
 * PORT OF: views/SignupView.tsx
 *
 * Both paths are here — Email/password and Google — and both can create either
 * a CUSTOMER (a profile row) or a SELLER (business / supplier / field agent,
 * which is a store row). The steps are the web app's: pick a method, pick an
 * account type, fill in the details.
 *
 * ── The thing that must not break ────────────────────────────────────
 * `markSignupInFlight()` is called BEFORE the account's store/profile row is
 * POSTed and cleared once it exists. AuthContext starts resolving this user the
 * instant Supabase issues a session, and without the marker it finds no store,
 * concludes "customer", and creates a customer profile for a signup that asked
 * for a Business account — the "I chose Business but got a personal account,
 * with no error" report. See the comments on signupInFlight() in AuthContext.
 *
 * For the Google path the marker goes up before the browser opens, because the
 * session appears while we are still away at Google, and it is cleared again if
 * the user backs out. `auth/callback` re-marks it around its own POST, so a
 * cold start mid-flow (app killed in the browser) is still covered.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import {
  AuthCard, AuthCardTitle, AuthError, AuthLayout, AuthLogo, AuthNote, AuthSwitch,
} from '@/components/account/AuthLayout';
import {
  AccountTypePicker, acctIcon, acctNoun, isSellerType, nameFieldLabel, namePlaceholder,
  type AcctType,
} from '@/components/account/AccountTypePicker';
import { GoogleButton, GoogleMark, GoogleNote } from '@/components/account/GoogleButton';
import { OptionField, type FieldOption } from '@/components/account/OptionField';
import { PasswordInput } from '@/components/account/PasswordInput';
import { startGoogleOAuth } from '@/components/account/oauth';
import { useApp } from '@/context/AppContext';
import { clearSignupInFlight, markSignupInFlight, useAuth } from '@/context/AuthContext';
import { authHeaders } from '@/lib/clientAuth';
import { getSupabase } from '@/lib/supabase';
import { GENDERS, birthYearOptions, isCompleteDemographics, type Gender } from '@/lib/demographics';
import { SUBSCRIPTION_PRICES, SUBSCRIPTION_TRIAL_DAYS } from '@/lib/subscription';
import { Button, Icon, Input, Text } from '@/ui';
import { colors, formatPrice, radius, space } from '@/theme';

type Method = 'email' | 'google';
type EmailStep = 'type' | 'details';
type GoogleStep = 'type' | 'name';

const GENDER_OPTIONS: FieldOption<Gender>[] = GENDERS.map(g => ({ value: g.value, label: g.label }));
/** Built once — ~98 rows, and rebuilding it on every keystroke is wasted work. */
const BIRTH_YEARS: FieldOption<string>[] = birthYearOptions().map(y => ({ value: String(y), label: String(y) }));

export default function SignupScreen() {
  const router = useRouter();
  const { refreshAccount } = useAuth();
  const { toast } = useApp();

  const [method, setMethod] = useState<Method | null>(null);
  const [acctType, setAcctType] = useState<AcctType>('user');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [emailStep, setEmailStep] = useState<EmailStep>('type');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [emailSent, setEmailSent] = useState(false);

  const [googleStep, setGoogleStep] = useState<GoogleStep>('type');

  const [agreed, setAgreed] = useState(false);

  const [gender, setGender] = useState<Gender>('');
  const [birthYear, setBirthYear] = useState('');

  /* Sellers pay a monthly subscription; customers and agents never do. */
  const planFee = acctType === 'supplier' ? SUBSCRIPTION_PRICES.supplier
    : acctType === 'business' ? SUBSCRIPTION_PRICES.business
    : null;

  /**
   * Create the account's store (business/supplier/agent) or customer profile.
   *
   * Returns the failure reason, or null on success. Every caller MUST check it:
   * when this POST failed silently the user was left with a login and no store,
   * and AuthContext then resolved them as a plain customer.
   */
  async function createRecord(uid: string, userName: string, userPhone = ''): Promise<string | null> {
    const [url, payload]: [string, Record<string, unknown>] = isSellerType(acctType)
      ? ['/api/suppliers', { name: userName.trim(), authUserId: uid, accountType: acctType }]
      : ['/api/profile', {
          id: uid,
          fullName: userName.trim(),
          phone: userPhone,
          avatar: '👤',
          // Required for shoppers; the server re-validates.
          gender,
          birthYear: birthYear ? Number(birthYear) : null,
        }];

    // One retry: a single dropped request on a mobile connection shouldn't cost
    // someone the account type they paid attention to choosing.
    let lastError = 'Network error — check your connection.';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
          body: JSON.stringify(payload),
        });
        if (res.ok) return null;
        lastError = await res.json().then(
          (d: { error?: string }) => d?.error || `Server error (${res.status})`,
          () => `Server error (${res.status})`,
        );
      } catch { /* network — retry below */ }
      if (attempt === 0) await new Promise(r => setTimeout(r, 800));
    }
    return lastError;
  }

  /** Shared validation for both paths. Returns a message, or null if fine. */
  function validate(requireName: boolean, requirePasswords: boolean): string | null {
    if (requireName && !name.trim()) return `Enter your ${acctNoun(acctType)} name`;
    if (requirePasswords) {
      if (!email.trim()) return 'Enter your email address';
      if (password.length < 6) return 'Password must be at least 6 characters';
      if (password !== password2) return 'Passwords do not match';
    }
    // Shoppers must give gender + year of birth — both are required.
    if (acctType === 'user' && !isCompleteDemographics(gender, birthYear)) {
      return 'Please select your gender and year of birth';
    }
    return null;
  }

  /* ══ EMAIL ═══════════════════════════════════════════════════════ */
  async function handleEmailSignup() {
    const invalid = validate(true, true);
    if (invalid) { setError(invalid); return; }
    setError(''); setLoading(true);

    // Tell AuthContext a signup is running BEFORE Supabase issues the session.
    // The moment signUp() resolves, the auth listener starts resolving this
    // user — without the marker it would find no store yet, conclude
    // "customer", and create a customer profile for a business signup.
    markSignupInFlight();

    try {
      const { data, error: err } = await getSupabase().auth.signUp({
        email: email.trim(),
        password,
        options: { data: { full_name: name.trim() } },
      });

      if (err) { setError(err.message); return; }

      const uid = data.user?.id;
      if (!uid) { setError('Signup failed. Please try again.'); return; }

      const createErr = await createRecord(uid, name);
      if (createErr) {
        // The login exists but its store/profile doesn't. Say so plainly rather
        // than dropping the user into the wrong account type with no warning.
        const msg = acctType === 'user'
          ? `Your login was created, but we couldn’t finish your profile: ${createErr} Please sign in and try again.`
          : `Your login was created, but we couldn’t set up your ${acctNoun(acctType)} account: ${createErr} Please sign in and contact support so it isn’t left as a personal account.`;
        setError(msg);
        toast('Account setup didn’t finish — see the message above.', 'error');
        return;
      }

      if (data.session) {
        // Email confirmation is off — the user is signed in already. AuthContext
        // resolved this account BEFORE the row above existed (it saw nothing), so
        // re-resolve now or a fresh seller lands on the CUSTOMER UI.
        await refreshAccount().catch(() => {});
        // A new seller's next step is paying for the store, so send them to
        // Billing rather than a profile page they have no reason to visit yet.
        if (acctType === 'business' || acctType === 'supplier') router.replace('/billing');
        else router.replace('/profile');
      } else {
        // Email confirmation required — nothing more happens until they click it.
        setEmailSent(true);
      }
    } catch {
      const msg = 'Network error — check your connection and try again.';
      setError(msg);
      toast(msg, 'error');
    } finally {
      // Always clear the marker, or a later genuine "no account" case could
      // never auto-create a profile on this device again.
      clearSignupInFlight();
      setLoading(false);
    }
  }

  /* ══ GOOGLE ══════════════════════════════════════════════════════ */
  async function handleGoogleSignup() {
    // A shopper may leave the name blank and take whatever Google has on file;
    // a store must be named, because that name IS the storefront.
    const invalid = validate(isSellerType(acctType), false);
    if (invalid) { setError(invalid); return; }
    setError(''); setLoading(true);

    // The session appears while we're away at Google, so the marker has to be
    // up before the browser opens — otherwise AuthContext resolves the new user
    // as a customer in the gap before the callback screen POSTs the store.
    markSignupInFlight();

    const result = await startGoogleOAuth();
    setLoading(false);

    if (!result.ok) {
      clearSignupInFlight();
      if (result.cancelled) return;
      const msg = result.message ?? 'Google sign-up failed.';
      setError(msg);
      toast(msg, 'error');
      return;
    }

    // The chosen account type travels in the route params, the same way the web
    // app puts it in the return URL: it is the one copy guaranteed to reach the
    // callback, and losing it silently created a CUSTOMER account for someone
    // who asked for a store.
    router.replace({
      pathname: '/auth/callback',
      params: {
        url: result.url,
        type: acctType,
        name: name.trim(),
        ...(acctType === 'user' ? { gender, birthYear } : null),
      },
    });
  }

  /* ── Shared blocks ───────────────────────────────────────────────── */

  const demographics = (
    <>
      <View style={styles.pair}>
        <OptionField
          label="Gender *"
          value={gender}
          options={GENDER_OPTIONS}
          onChange={setGender}
        />
        <OptionField
          label="Year of birth *"
          value={birthYear}
          options={BIRTH_YEARS}
          onChange={setBirthYear}
          sheetTitle="Year of birth"
        />
      </View>
      <Text variant="caption" tone="muted">
        Used to show you products and offers relevant to you.
      </Text>
    </>
  );

  const agreeBlock = (
    <>
      {planFee != null ? (
        <AuthNote>
          <Text variant="bodySm">
            💳 The {acctType === 'supplier' ? 'Supplier' : 'Business'} plan is{' '}
            {formatPrice(planFee)}/month, charged when you activate your store — with a{' '}
            {SUBSCRIPTION_TRIAL_DAYS}-day money-back guarantee. You can create your account
            now and pay from the Billing screen.
          </Text>
        </AuthNote>
      ) : null}

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }}
        accessibilityLabel="I agree to the Terms of Use and Privacy Policy"
        onPress={() => setAgreed(v => !v)}
        style={styles.agreeRow}
      >
        <View style={[styles.checkbox, agreed && styles.checkboxOn]}>
          {agreed ? <Icon name="check" size={14} color={colors.onPrimary} strokeWidth={3} /> : null}
        </View>
        <Text variant="bodySm" style={styles.agreeText}>
          I agree to the{' '}
          <Text variant="bodySm" tone="primary" weight="bold" onPress={() => router.push('/legal/terms')}>
            Terms of Use
          </Text>
          {' '}and{' '}
          <Text variant="bodySm" tone="primary" weight="bold" onPress={() => router.push('/legal/privacy')}>
            Privacy Policy
          </Text>.
        </Text>
      </Pressable>
    </>
  );

  const backButton = (onPress: () => void) => (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={onPress} style={styles.back}>
      <Text variant="bodySm" weight="bold" tone="muted">← Back</Text>
    </Pressable>
  );

  const signInSwitch = (
    <AuthSwitch
      prompt="Already have an account?"
      actionLabel="Sign in"
      onPress={() => router.replace('/auth/login')}
    />
  );

  /* ── Method selector ─────────────────────────────────────────────── */
  if (!method) {
    return (
      <AuthLayout headerTitle="Create account" center>
        <AuthLogo emoji="🏪" subtitle="Create your account" />

        <AuthCard>
          <AuthCardTitle title="How would you like to sign up?" subtitle="Choose your preferred method" />

          <MethodRow
            icon={<Text style={styles.methodEmoji}>✉️</Text>}
            label="Email & Password"
            sub="Sign up with your email address"
            onPress={() => { setMethod('email'); setEmailStep('type'); }}
          />
          <MethodRow
            icon={<GoogleMark size={22} />}
            label="Continue with Google"
            sub="Quick one-tap sign up"
            onPress={() => { setMethod('google'); setGoogleStep('type'); }}
          />
        </AuthCard>

        {signInSwitch}
        <Pressable accessibilityRole="link" hitSlop={8} onPress={() => router.replace('/')} style={styles.backToShop}>
          <Text variant="caption" tone="muted">← Back to shop</Text>
        </Pressable>
      </AuthLayout>
    );
  }

  /* ── Email path ──────────────────────────────────────────────────── */
  if (method === 'email') {
    if (emailSent) {
      return (
        <AuthLayout headerTitle="Check your email" center>
          <AuthLogo emoji="📧" subtitle="Sign up with Email" />
          <AuthCard>
            <AuthCardTitle title="Check your email" />
            <Text variant="bodySm" tone="muted">
              We sent a confirmation link to <Text variant="bodySm" weight="bold">{email.trim()}</Text>.
            </Text>
            <Text variant="bodySm" tone="muted">
              Open the link to activate your account, then come back and sign in.
            </Text>
            <Button title="Go to Sign In →" full onPress={() => router.replace('/auth/login')} />
          </AuthCard>
        </AuthLayout>
      );
    }

    return (
      <AuthLayout headerTitle="Sign up with Email">
        <AuthLogo emoji={acctIcon(acctType)} subtitle="Sign up with Email" />

        {emailStep === 'type' ? (
          <>
            <AccountTypePicker value={acctType} onChange={setAcctType} />
            <View style={styles.stepNav}>
              <Button title="← Back" variant="ghost" size="lg" style={styles.navBack} onPress={() => setMethod(null)} />
              <Button
                title="Continue →"
                size="lg"
                style={styles.navNext}
                onPress={() => { setError(''); setEmailStep('details'); }}
              />
            </View>
          </>
        ) : (
          <AuthCard>
            {backButton(() => { setEmailStep('type'); setError(''); })}
            <AuthCardTitle
              title="Create your account"
              subtitle={
                acctType === 'user'
                  ? 'Fill in your details below'
                  : `Set up your ${acctNoun(acctType)} account`
              }
            />

            <AuthError message={error} />

            <Input
              label={`${nameFieldLabel(acctType)} *`}
              placeholder={namePlaceholder(acctType)}
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
            />
            <Input
              label="Email Address *"
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
            />

            {acctType === 'user' ? demographics : null}

            <PasswordInput
              label="Password *"
              placeholder="Min. 6 characters"
              value={password}
              onChangeText={setPassword}
              visible={showPass}
              onToggleVisible={() => setShowPass(v => !v)}
              textContentType="newPassword"
            />
            <PasswordInput
              label="Confirm Password *"
              placeholder="Repeat password"
              value={password2}
              onChangeText={setPassword2}
              visible={showPass}
              onToggleVisible={() => setShowPass(v => !v)}
              textContentType="newPassword"
              returnKeyType="go"
              onSubmitEditing={handleEmailSignup}
            />

            {agreeBlock}

            <Button
              title="Create Account →"
              size="lg"
              full
              loading={loading}
              disabled={!name.trim() || !email.trim() || password.length < 6 || !password2 || !agreed}
              onPress={handleEmailSignup}
            />
          </AuthCard>
        )}

        {signInSwitch}
      </AuthLayout>
    );
  }

  /* ── Google path ─────────────────────────────────────────────────── */
  return (
    <AuthLayout headerTitle="Sign up with Google">
      <AuthLogo emoji={acctIcon(acctType)} subtitle="Sign up with Google" />

      {googleStep === 'type' ? (
        <>
          <AccountTypePicker value={acctType} onChange={setAcctType} />
          <View style={styles.stepNav}>
            <Button title="← Back" variant="ghost" size="lg" style={styles.navBack} onPress={() => setMethod(null)} />
            <Button
              title="Continue →"
              size="lg"
              style={styles.navNext}
              onPress={() => { setError(''); setGoogleStep('name'); }}
            />
          </View>
        </>
      ) : (
        <AuthCard>
          {backButton(() => { setGoogleStep('type'); setError(''); })}
          <AuthCardTitle
            title={
              acctType === 'business' ? 'Business name'
                : acctType === 'supplier' ? 'Supplier name'
                : 'Your name'
            }
            subtitle={
              acctType === 'business' ? 'What is your business called?'
                : acctType === 'supplier' ? 'What is your company called?'
                : acctType === 'agent' ? 'What is your name? (used as your agent ID)'
                : 'What should we call you? (or leave it for Google to fill in)'
            }
          />

          <AuthError message={error} />

          <Input
            placeholder={acctType === 'user' ? 'Ahmed Hassan (optional)' : namePlaceholder(acctType)}
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
          />

          {acctType === 'user' ? demographics : null}

          {agreeBlock}

          <GoogleButton
            loading={loading}
            disabled={!agreed || (isSellerType(acctType) && !name.trim())}
            onPress={handleGoogleSignup}
          />
          <GoogleNote>You’ll be sent to Google to finish signing up.</GoogleNote>
        </AuthCard>
      )}

      {signInSwitch}
    </AuthLayout>
  );
}

/* ── Pieces ───────────────────────────────────────────────────────── */

function MethodRow({
  icon,
  label,
  sub,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  sub: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${sub}`}
      onPress={onPress}
      style={({ pressed }) => [styles.method, pressed && styles.methodPressed]}
    >
      {icon}
      <View style={styles.methodBody}>
        <Text variant="subheading">{label}</Text>
        <Text variant="caption" tone="muted">{sub}</Text>
      </View>
      <Icon name="chevron-right" size={18} color={colors.textLight} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: space[3] },

  agreeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], paddingVertical: space[2] },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  agreeText: { flex: 1, minWidth: 0 },

  back: { alignSelf: 'flex-start', paddingVertical: space[1] },
  backToShop: { alignSelf: 'center', paddingVertical: space[2] },

  stepNav: { flexDirection: 'row', gap: space[3], paddingTop: space[2] },
  navBack: { flex: 1 },
  navNext: { flex: 2 },

  method: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    padding: space[3],
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  methodPressed: { backgroundColor: colors.surfaceAlt },
  methodEmoji: { fontSize: 22 },
  methodBody: { flex: 1, minWidth: 0, gap: 2 },
});
