/**
 * Online Payments wallet — port of components/OnlinePaymentsWallet.tsx.
 *
 * Sits at the top of the seller's dashboard and answers one question: how much
 * of what I have taken can I actually withdraw right now. `balance` is the
 * server's figure (earned − paid out − reserved); nothing is recomputed here,
 * because a second opinion about a seller's money is a bug waiting to happen.
 *
 * Requesting a payout does NOT move money — an admin reviews every request —
 * so the copy says so rather than implying the cash is on its way.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Input, Skeleton, Text } from '@/ui';
import { useApp } from '@/context/AppContext';
import { authHeaders } from '@/lib/clientAuth';
import { colors, formatPrice, radius, space } from '@/theme';
import { DashCard, KeyValue, Notice } from './kit';

interface Payout {
  id: number;
  amount: number;
  phone: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'rejected';
  note: string | null;
}

interface Wallet {
  onlineTotal: number;
  cashTotal: number;
  earnedTotal: number;
  paidOut: number;
  pending: number;
  balance: number;
  payoutNumber: string | null;
  payouts: Payout[];
  needsMigration: boolean;
}

const STATUS_LABEL: Record<Payout['status'], { label: string; tone: 'warning' | 'success' | 'danger' }> = {
  pending:  { label: '⏳ Awaiting approval', tone: 'warning' },
  approved: { label: '✓ Paid',               tone: 'success' },
  rejected: { label: '✕ Rejected',           tone: 'danger'  },
};

export function WalletCard({ supplierId }: { supplierId: number }) {
  const { toast } = useApp();

  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [loading, setLoading] = useState(true);
  const [phone, setPhone] = useState('');
  const [savingNumber, setSavingNumber] = useState(false);
  const [amount, setAmount] = useState('');
  const [paying, setPaying] = useState(false);

  const apply = useCallback((w: Wallet) => {
    setWallet(w);
    setPhone(w.payoutNumber ?? '');
  }, []);

  const load = useCallback(async () => {
    try {
      // The wallet is money — the route refuses to answer without the JWT.
      const res = await fetch(`/api/payouts?supplierId=${supplierId}`, { headers: await authHeaders() });
      if (res.ok) apply(await res.json());
    } catch {
      /* keep whatever was last shown rather than blanking a money figure */
    } finally {
      setLoading(false);
    }
  }, [supplierId, apply]);

  useEffect(() => { load(); }, [load]);

  const saveNumber = async () => {
    const p = phone.trim();
    if (!p) { toast('Enter your payout phone number', 'error'); return; }
    setSavingNumber(true);
    try {
      const res = await fetch('/api/payouts', {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ supplierId, phone: p }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) { toast('Payout number saved ✓', 'success'); await load(); }
      else toast(String(data?.error ?? 'Could not save the number'), 'error');
    } catch {
      toast('No connection — the number was not saved', 'error');
    } finally {
      setSavingNumber(false);
    }
  };

  const requestPayout = async () => {
    if (!wallet) return;
    // An empty box means "all of it" — the common case, and it saves typing a
    // figure the seller can already see above.
    const amt = amount.trim() === '' ? wallet.balance : Number(amount);
    if (!(amt > 0)) { toast('Enter an amount greater than 0', 'error'); return; }
    if (amt > wallet.balance + 0.001) {
      toast(`That is more than your ${formatPrice(wallet.balance)} balance`, 'error');
      return;
    }
    setPaying(true);
    try {
      const res = await fetch('/api/payouts', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ supplierId, amount: amt }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        toast(`Payout of ${formatPrice(amt)} requested — an admin will review it`, 'success');
        setAmount('');
        if (data && typeof data.balance === 'number') apply(data as Wallet);
        else await load();
      } else {
        toast(String(data?.error ?? 'The request failed'), 'error');
      }
    } catch {
      toast('No connection — the request was not sent', 'error');
    } finally {
      setPaying(false);
    }
  };

  if (loading || !wallet) {
    return (
      <DashCard title="💳 Payments" sub="Sifalo Pay + cash">
        <Skeleton height={64} />
      </DashCard>
    );
  }

  const savedNumber = wallet.payoutNumber ?? '';
  const numberChanged = phone.trim() !== savedNumber;

  return (
    <DashCard title="💳 Payments" sub="Sifalo Pay + cash">
      <View style={styles.balance}>
        <Text variant="caption" tone="muted">Available to withdraw</Text>
        <Text variant="title" tone="primary">{formatPrice(wallet.balance)}</Text>
      </View>

      <View style={styles.breakdown}>
        <KeyValue label="📱 Online" value={formatPrice(wallet.onlineTotal)} />
        <KeyValue label="💵 Cash" value={formatPrice(wallet.cashTotal)} />
        <KeyValue label="Paid out" value={formatPrice(wallet.paidOut)} tone="muted" />
      </View>

      {wallet.pending > 0 ? (
        <Notice tone="warning">
          <Text variant="bodySm" weight="semibold">
            ⏳ {formatPrice(wallet.pending)} awaiting admin approval
          </Text>
        </Notice>
      ) : null}

      <View style={styles.field}>
        <Input
          label="Payout phone number"
          placeholder="+252 61 XXX XXXX"
          keyboardType="phone-pad"
          value={phone}
          onChangeText={setPhone}
          hint={savedNumber && !numberChanged ? `✓ Payouts go to ${savedNumber}` : undefined}
        />
        <Button
          title={savingNumber ? '…' : savedNumber ? 'Update number' : 'Save number'}
          variant="outline"
          size="sm"
          full
          loading={savingNumber}
          disabled={!numberChanged}
          onPress={saveNumber}
        />
      </View>

      <View style={styles.field}>
        <Input
          label="Request a payout"
          placeholder={`Amount (max ${formatPrice(wallet.balance)})`}
          keyboardType="decimal-pad"
          value={amount}
          onChangeText={setAmount}
          hint={
            !savedNumber ? 'Save a payout number first.'
            : wallet.balance <= 0 ? 'No balance to withdraw yet.'
            : 'An admin reviews every request before it is paid.'
          }
        />
        <Button
          title="Request payout"
          full
          loading={paying}
          disabled={wallet.balance <= 0 || !savedNumber}
          onPress={requestPayout}
        />
      </View>

      {wallet.payouts.length > 0 ? (
        <View style={styles.history}>
          <Text variant="caption" weight="bold" tone="muted">PAYOUT REQUESTS</Text>
          {wallet.payouts.slice(0, 5).map(p => {
            const s = STATUS_LABEL[p.status] ?? STATUS_LABEL.approved;
            return (
              <View key={p.id} style={styles.historyRow}>
                <View style={styles.historyMain}>
                  <Text variant="bodySm" weight="bold">{formatPrice(p.amount)}</Text>
                  <Text variant="caption" tone="muted">
                    {new Date(p.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  </Text>
                </View>
                <Text variant="caption" weight="bold" tone={s.tone}>{s.label}</Text>
                {p.note ? (
                  <Text variant="caption" tone="muted" style={styles.note}>“{p.note}”</Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </DashCard>
  );
}

const styles = StyleSheet.create({
  balance: {
    alignItems: 'center',
    gap: 2,
    paddingVertical: space[3],
    backgroundColor: colors.primaryLight,
    borderRadius: radius.md,
  },
  breakdown: { gap: 0 },
  field: { gap: space[2] },
  history: { gap: space[1] },
  historyRow: {
    paddingTop: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  historyMain: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
  note: { fontStyle: 'italic' },
});

export default WalletCard;
