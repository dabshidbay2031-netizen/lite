/**
 * Store subscription billing.
 *
 * PORT OF: views/BillingView.tsx
 *
 * All the eligibility logic — trial vs. active vs. expired vs. refundable — is
 * computed once in `deriveSubscription()` from `src/lib/subscription.ts`. This
 * screen only renders the state it returns; it must never re-derive dates or
 * eligibility itself, or the app and website could disagree about whether a
 * store is locked.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { AuthLayout, AuthError, AuthNote } from '@/components/account/AuthLayout';
import { Button, Card, EmptyState, Icon, Input, Screen, Spinner, Text } from '@/ui';
import { RouteGuard } from '@/components/RouteGuard';
import { AppHeader } from '@/components/AppHeader';
import { useAuth } from '@/context/AuthContext';
import { authHeaders } from '@/lib/clientAuth';
import {
  deriveSubscription, planLabel, SUBSCRIPTION_TRIAL_DAYS, SUBSCRIPTION_CURRENCY,
  SUBSCRIPTION_PERIOD_DAYS, SUBSCRIPTION_NOTICE_DAYS, SIGNUP_TRIAL_DAYS,
} from '@/lib/subscription';
import { colors, formatPrice, radius, space } from '@/theme';
import type { SifaloGateway } from '@/lib/types';

interface Receipt {
  id: number;
  kind: 'payment' | 'refund' | 'grant';
  amount: number;
  plan: string | null;
  method: string | null;
  createdAt: string;
  note?: string | null;
}

const RECEIPT_LABEL: Record<Receipt['kind'], { icon: string; text: string }> = {
  payment: { icon: '💳', text: 'Payment' },
  refund: { icon: '↩️', text: 'Refund' },
  grant: { icon: '🎁', text: 'Free month' },
};

const GATEWAYS: { value: SifaloGateway; label: string }[] = [
  { value: 'waafi', label: 'EVC Plus / ZAAD / SAHAL (Waafi)' },
  { value: 'edahab', label: 'eDahab' },
  { value: 'pbwallet', label: 'Premier Wallet' },
];

function money(n: number | null | undefined): string {
  return n == null ? '—' : formatPrice(n);
}
function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return iso;
  }
}

export default function BillingScreen() {
  return (
    <RouteGuard path="/" requireAuth>
      <BillingBody />
    </RouteGuard>
  );
}

function BillingBody() {
  const router = useRouter();
  const { user, loading, currentSupplier, refreshAccount } = useAuth();

  const [account, setAccount] = useState('');
  const [gateway, setGateway] = useState<SifaloGateway>('waafi');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [events, setEvents] = useState<Receipt[]>([]);
  const [showRenew, setShowRenew] = useState(false);
  const [showPayNow, setShowPayNow] = useState(false);
  const [gatewayPickerOpen, setGatewayPickerOpen] = useState(false);

  const sub = useMemo(() => deriveSubscription(currentSupplier), [currentSupplier]);
  const supplierId = currentSupplier?.id;

  useEffect(() => {
    if (!supplierId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/subscriptions?supplierId=${supplierId}`, { headers: await authHeaders() });
        if (res.ok && !cancelled) {
          const d = await res.json();
          setEvents(Array.isArray(d.events) ? d.events : []);
        }
      } catch { /* best-effort — needs the migration to exist server-side */ }
    })();
    return () => { cancelled = true; };
  }, [supplierId, sub.status]);

  if (loading) {
    return (
      <Screen>
        <AppHeader title="Billing" />
        <Spinner />
      </Screen>
    );
  }

  if (!user || !currentSupplier || !sub.requiresSubscription) {
    return (
      <Screen>
        <AppHeader title="Billing" />
        <EmptyState
          emoji="🧾"
          title="No subscription needed"
          message={
            user
              ? "This account doesn't require a paid store subscription."
              : 'Sign in with a business or supplier account to manage billing.'
          }
          actionLabel={user ? undefined : 'Sign in'}
          onAction={user ? undefined : () => router.push('/auth/login')}
        />
      </Screen>
    );
  }

  async function pay() {
    if (!supplierId) return;
    if (!account.trim()) { setError('Enter the wallet number to charge.'); return; }
    setError(''); setNotice(''); setBusy(true);
    try {
      const res = await fetch('/api/subscriptions', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ supplierId, account: account.trim(), gateway }),
      });
      const d = await res.json();
      if (!res.ok) { setError(d.error || 'Payment failed. Please try again.'); return; }
      const until = d.periodEnd ? ` Your store is paid through ${fmtDate(d.periodEnd)}.` : ' Your store is now active.';
      setNotice((d.mock ? 'Payment approved (test mode — no live charge yet).' : 'Payment approved.') + until);
      setShowRenew(false);
      setAccount('');
      await refreshAccount().catch(() => {});
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function startTrial() {
    if (!supplierId) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const res = await fetch('/api/subscriptions/trial', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ supplierId }),
      });
      const d = await res.json();
      if (!res.ok) { setError(d.error || 'Could not start your free trial.'); return; }
      setNotice(`Your ${d.days ?? SIGNUP_TRIAL_DAYS}-day free trial has started — your store is open.`);
      await refreshAccount().catch(() => {});
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function confirmRefund() {
    Alert.alert(
      'Request a refund?',
      `A full refund of ${money(sub.price)} will be issued and your store access locked until you pay again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Request refund', style: 'destructive', onPress: refund },
      ],
    );
  }

  async function refund() {
    if (!supplierId) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const res = await fetch('/api/subscriptions', {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ supplierId, action: 'refund' }),
      });
      const d = await res.json();
      if (!res.ok) { setError(d.error || 'Refund could not be processed.'); return; }
      setNotice('Refund recorded. Your subscription has been cancelled and access is now locked.');
      await refreshAccount().catch(() => {});
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const onFreeTrial = sub.onTrial && !sub.paidAt;

  const badge = onFreeTrial ? { t: 'Free trial', c: colors.primary }
    : sub.status === 'active' ? { t: 'Active', c: colors.success }
    : sub.status === 'refundable' ? { t: 'Active · money-back', c: colors.success }
    : sub.status === 'expired' ? { t: 'Expired · renew now', c: colors.danger }
    : sub.status === 'refunded' ? { t: 'Refunded · locked', c: colors.danger }
    : { t: 'Payment required', c: colors.danger };

  const renewSoon = !sub.locked && sub.daysLeftInPeriod > 0 && sub.daysLeftInPeriod <= SUBSCRIPTION_NOTICE_DAYS;

  const selectedGateway = GATEWAYS.find(g => g.value === gateway) ?? GATEWAYS[0];

  const payForm = (
    <>
      <Input
        label="Pay from wallet number"
        placeholder="e.g. 2526XXXXXXXX"
        value={account}
        onChangeText={setAccount}
        keyboardType="phone-pad"
      />
      <View style={styles.gatewayField}>
        <Text variant="caption" weight="semibold" tone="muted">Payment method</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => setGatewayPickerOpen(v => !v)}
          style={styles.gatewaySelect}
        >
          <Text variant="bodySm">{selectedGateway.label}</Text>
          <Icon name={gatewayPickerOpen ? 'chevron-down' : 'chevron-right'} size={16} color={colors.textMuted} />
        </Pressable>
        {gatewayPickerOpen ? (
          <View style={styles.gatewayOptions}>
            {GATEWAYS.map(g => (
              <Pressable
                key={g.value}
                accessibilityRole="button"
                onPress={() => { setGateway(g.value); setGatewayPickerOpen(false); }}
                style={styles.gatewayOption}
              >
                <Text variant="bodySm" weight={g.value === gateway ? 'bold' : 'regular'} tone={g.value === gateway ? 'primary' : 'default'}>
                  {g.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </>
  );

  const legalFooter = (
    <Text variant="caption" tone="light" align="center" style={styles.legalNote}>
      By paying you agree to the Terms of Use. Secured by Sifalo Pay.
    </Text>
  );

  return (
    <Screen scroll>
      <AppHeader title="Store subscription" />

      <View style={styles.body}>
        <Text variant="bodySm" tone="muted">
          {planLabel(sub.plan)} plan · <Text variant="bodySm" weight="bold">{money(sub.price)}</Text> / month ·
          {' '}billed every {SUBSCRIPTION_PERIOD_DAYS} days · {SUBSCRIPTION_TRIAL_DAYS}-day money-back guarantee
        </Text>

        {/* ── Status ─────────────────────────────────────────────── */}
        <Card>
          <View style={styles.statusHead}>
            <Text variant="subheading">Status</Text>
            <Text variant="bodySm" weight="bold" style={{ color: badge.c, marginLeft: 'auto' }}>
              ● {badge.t}
            </Text>
          </View>

          <View style={styles.statGrid}>
            <Stat label="Plan" value={planLabel(sub.plan)} />
            <Stat label="Fee" value={`${money(sub.price)} ${SUBSCRIPTION_CURRENCY} / month`} />
            {sub.paidAt ? <Stat label="Last paid" value={fmtDate(sub.paidAt)} /> : null}
            {sub.periodEnd ? (
              <Stat
                label={sub.locked ? 'Expired on' : 'Next payment due'}
                value={`${fmtDate(sub.periodEnd)}${!sub.locked ? ` · ${sub.daysLeftInPeriod}d left` : ''}`}
                danger={sub.locked}
              />
            ) : null}
            {onFreeTrial ? (
              <Stat label="Free trial ends" value={`${fmtDate(sub.trialEndsAt)} · ${sub.daysLeftInTrial}d left`} />
            ) : null}
            {sub.refundable ? <Stat label="Money-back until" value={fmtDate(sub.refundDeadline)} /> : null}
          </View>
        </Card>

        {renewSoon ? (
          <AuthNote>
            <Text variant="bodySm">
              ⏳ Your month ends in <Text variant="bodySm" weight="bold">{sub.daysLeftInPeriod} day{sub.daysLeftInPeriod === 1 ? '' : 's'}</Text>
              {' '}({fmtDate(sub.periodEnd)}). Renew below to keep your dashboard open — paying early adds
              {' '}{SUBSCRIPTION_PERIOD_DAYS} days on top of the time you have left.
            </Text>
          </AuthNote>
        ) : null}

        <AuthError message={error} />
        {notice ? (
          <AuthNote tone="success">
            <Text variant="bodySm" tone="success">{notice}</Text>
          </AuthNote>
        ) : null}

        {/* ── New store: trial or pay ───────────────────────────────── */}
        {sub.locked && sub.trialAvailable ? (
          <Card style={styles.gap}>
            <Text variant="subheading">Start selling today</Text>
            <Text variant="bodySm" tone="muted">
              Pick one to unlock your dashboard. The free trial is a one-time offer
              for new stores — once you pay, your monthly subscription starts and
              the trial no longer applies.
            </Text>
            <Button
              title={busy ? 'Starting…' : `🎁 Start ${SIGNUP_TRIAL_DAYS}-day free trial`}
              full size="lg" loading={busy} onPress={startTrial}
            />
            <Button
              title={`Pay ${money(sub.price)} now & start my subscription`}
              variant="secondary" full disabled={busy}
              onPress={() => setShowPayNow(true)}
            />
            <Text variant="caption" tone="light" align="center">
              No card needed for the trial. You can pay any time before it ends.
            </Text>
          </Card>
        ) : null}

        {/* ── Locked: pay to unlock ──────────────────────────────────── */}
        {sub.locked && (!sub.trialAvailable || showPayNow) ? (
          <Card style={styles.gap}>
            <Text variant="subheading">
              {sub.status === 'refunded' ? 'Reactivate your store'
                : sub.status === 'expired' ? 'Renew your subscription'
                : 'Activate your store'}
            </Text>
            <Text variant="bodySm" tone="muted">
              {sub.status === 'expired'
                ? `Your paid month ended on ${fmtDate(sub.periodEnd)}. Pay the ${planLabel(sub.plan)} fee of ${money(sub.price)} for another ${SUBSCRIPTION_PERIOD_DAYS} days of dashboard access.`
                : `Pay the ${planLabel(sub.plan)} fee of ${money(sub.price)} to unlock your dashboard for ${SUBSCRIPTION_PERIOD_DAYS} days. You can request a full refund any time within ${SUBSCRIPTION_TRIAL_DAYS} days.`}
            </Text>

            {payForm}

            <Button
              title={busy ? 'Processing…' : `Pay ${money(sub.price)} & ${sub.status === 'expired' ? 'renew' : 'activate'}`}
              full size="lg" loading={busy} disabled={busy || !account.trim()} onPress={pay}
            />
            {legalFooter}
          </Card>
        ) : onFreeTrial ? (
          /* ── Free trial: open now, pay whenever they like before it ends ── */
          <Card style={styles.gap}>
            <Text variant="subheading">
              Free trial · {sub.daysLeftInTrial} day{sub.daysLeftInTrial === 1 ? '' : 's'} left
            </Text>
            <Text variant="bodySm" tone="muted">
              Your dashboard is open until {fmtDate(sub.trialEndsAt)} — no payment needed
              to sell in the meantime. After that it locks until the {planLabel(sub.plan)} fee
              of {money(sub.price)} is paid.
            </Text>
            <Text variant="bodySm" tone="muted">
              You can pay now if you prefer: your {SUBSCRIPTION_PERIOD_DAYS} days start
              on {fmtDate(sub.trialEndsAt)}, not today, so paying early costs you none of the trial.
            </Text>

            {payForm}

            <Button
              title={busy ? 'Processing…' : `Pay ${money(sub.price)} & activate`}
              full size="lg" loading={busy} disabled={busy || !account.trim()} onPress={pay}
            />
            {legalFooter}
          </Card>
        ) : (
          /* ── Active: manage / refund ─────────────────────────────── */
          <>
            <Card style={styles.gap}>
              {sub.refundable ? (
                <>
                  <Text variant="subheading">Money-back guarantee active</Text>
                  <Text variant="bodySm" tone="muted">
                    You have {sub.daysLeftToRefund} day{sub.daysLeftToRefund === 1 ? '' : 's'} left to request a full refund
                    (until {fmtDate(sub.refundDeadline)}). After that the subscription is non-refundable.
                  </Text>
                  <Button
                    title={busy ? 'Processing…' : `Request full refund (${money(sub.price)})`}
                    variant="ghost" full loading={busy} onPress={confirmRefund}
                  />
                </>
              ) : (
                <>
                  <Text variant="subheading">Subscription active</Text>
                  <Text variant="bodySm" tone="muted">
                    The {SUBSCRIPTION_TRIAL_DAYS}-day money-back window has passed, so this month&apos;s payment is non-refundable.
                    {sub.periodEnd ? ` Your dashboard stays open until ${fmtDate(sub.periodEnd)}.` : ''}
                  </Text>
                  <Button title="Go to dashboard" full onPress={() => router.push('/my-dashboard')} />
                </>
              )}
            </Card>

            <Card style={styles.gap}>
              <View style={styles.renewHead}>
                <View style={styles.renewText}>
                  <Text variant="subheading">Renew early</Text>
                  <Text variant="caption" tone="muted">
                    Add another {SUBSCRIPTION_PERIOD_DAYS} days for {money(sub.price)}
                    {sub.periodEnd ? ` — starting ${fmtDate(sub.periodEnd)}, not today` : ''}.
                  </Text>
                </View>
                <Button
                  title={showRenew ? 'Cancel' : 'Renew now'}
                  variant="ghost" size="sm"
                  onPress={() => setShowRenew(v => !v)}
                />
              </View>

              {showRenew ? (
                <>
                  {payForm}
                  <Button
                    title={busy ? 'Processing…' : `Pay ${money(sub.price)} & extend`}
                    full loading={busy} disabled={busy || !account.trim()} onPress={pay}
                  />
                  {legalFooter}
                </>
              ) : null}
            </Card>
          </>
        )}

        {/* ── Receipts ───────────────────────────────────────────── */}
        {events.length > 0 ? (
          <View style={styles.gap}>
            <Text variant="label" tone="muted">Billing history</Text>
            <Card padding={0}>
              {events.map((ev, i) => {
                const meta = RECEIPT_LABEL[ev.kind] ?? { icon: '•', text: ev.kind };
                return (
                  <View
                    key={ev.id}
                    style={[styles.receiptRow, i < events.length - 1 && styles.receiptRowBorder]}
                  >
                    <Text>{meta.icon}</Text>
                    <Text variant="bodySm" style={styles.receiptLabel}>{meta.text}</Text>
                    <Text variant="caption" tone="muted">{fmtDate(ev.createdAt)}</Text>
                    <Text
                      variant="bodySm"
                      weight="bold"
                      tone={ev.kind === 'refund' ? 'danger' : 'default'}
                      style={styles.receiptAmount}
                    >
                      {ev.kind === 'grant' ? 'Free' : `${ev.kind === 'refund' ? '−' : ''}${money(ev.amount)}`}
                    </Text>
                  </View>
                );
              })}
            </Card>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

function Stat({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text variant="caption" tone="muted">{label}</Text>
      <Text variant="bodySm" weight="bold" tone={danger ? 'danger' : 'default'}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: space[4], gap: space[4], paddingBottom: space[10] },
  gap: { gap: space[3] },

  statusHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[4], marginTop: space[3] },
  stat: { width: '45%', gap: 2 },

  legalNote: { marginTop: space[1] },

  gatewayField: { gap: space[1] },
  gatewaySelect: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: space[3],
    paddingVertical: space[3],
  },
  gatewayOptions: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  gatewayOption: { padding: space[3], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },

  renewHead: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  renewText: { flex: 1, gap: 2 },

  receiptRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], padding: space[3] },
  receiptRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  receiptLabel: { flex: 1 },
  receiptAmount: { minWidth: 64, textAlign: 'right' },
});
