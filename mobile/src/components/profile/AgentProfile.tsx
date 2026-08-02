/**
 * Field-agent profile — the `accountType === 'agent'` branch of
 * views/ProfileView.tsx. An agent registers stores by link code, sets up their
 * profile/products (via `actingStore` in AuthContext — see StoreProfile's
 * banner for that state), and submits them for admin review to collect a bounty.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar, Button, Card, EmptyState, Input, Spinner, Text } from '@/ui';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { authHeaders } from '@/lib/clientAuth';
import { colors, formatPrice, radius, space } from '@/theme';

interface AgentStoreRow {
  id: number;
  name: string;
  icon?: string;
  approvalStatus: 'trial' | 'pending' | 'approved' | 'rejected' | null;
  bountyAmount: number | null;
  bountyPaidAt: string | null;
  storePaying: boolean;
}

interface AgentTotals {
  registered: number;
  approved: number;
  paidEarnings: number;
  pendingEarnings: number;
}

export function AgentProfile() {
  const { agentSelf, setActingStore } = useAuth();
  const { toast } = useApp();

  const [stores, setStores] = useState<AgentStoreRow[]>([]);
  const [totals, setTotals] = useState<AgentTotals | null>(null);
  const [loading, setLoading] = useState(true);
  const [linkCode, setLinkCode] = useState('');
  const [linking, setLinking] = useState(false);
  const [submittingId, setSubmittingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!agentSelf) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/agents/${agentSelf.id}/stores`, { headers: await authHeaders() });
      if (res.ok) {
        const d = await res.json();
        setStores(Array.isArray(d.stores) ? d.stores : []);
        setTotals(d.totals ?? null);
      }
    } catch { /* keep what we have */ } finally {
      setLoading(false);
    }
  }, [agentSelf]);

  useEffect(() => { load(); }, [load]);

  if (!agentSelf) return null;

  const linkStore = async () => {
    if (!linkCode.trim()) return;
    setLinking(true);
    try {
      const res = await fetch('/api/agents/link-store', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ agentId: agentSelf.id, linkCode: linkCode.trim() }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) { toast(d?.error ?? 'Could not register that store', 'error'); return; }
      toast('Store registered ✓', 'success');
      setLinkCode('');
      await load();
    } catch {
      toast('Network error', 'error');
    } finally {
      setLinking(false);
    }
  };

  const setUpStore = (store: AgentStoreRow) => {
    setActingStore({
      id: store.id,
      name: store.name,
      icon: store.icon ?? '🏪',
      rating: 0, reviews: 0, location: '', minOrder: 0, categories: [],
      description: '', productIds: [], discount: 0, deliveryDays: '', verified: false, badge: '',
    });
    toast(`Now setting up ${store.name} — go to Store settings below.`, 'default');
  };

  const submitStore = async (id: number) => {
    setSubmittingId(id);
    try {
      const res = await fetch(`/api/suppliers/${id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ approvalStatus: 'pending' }),
      });
      if (!res.ok) throw new Error();
      toast('Submitted for review ✓', 'success');
      await load();
    } catch {
      toast('Could not submit for review', 'error');
    } finally {
      setSubmittingId(null);
    }
  };

  const badgeFor = (s: AgentStoreRow) => {
    if (s.approvalStatus === 'approved') return { text: 'Approved · handed over', tone: 'success' as const };
    if (s.approvalStatus === 'pending') return { text: 'Under review', tone: 'warning' as const };
    return { text: 'Setting up', tone: 'primary' as const };
  };

  return (
    <View style={styles.body}>
      <Card style={styles.hero}>
        <View style={styles.heroTop}>
          <Avatar emoji="📋" name={agentSelf.name} size={56} shape="rounded" />
          <View style={styles.heroText}>
            <Text variant="heading" numberOfLines={1}>{agentSelf.name}</Text>
            <Text variant="caption" tone="primary" weight="bold">Field Agent · Store Acquisition</Text>
          </View>
        </View>

        <View style={styles.statsGrid}>
          <Stat value={String(totals?.registered ?? stores.length)} label="Registered" />
          <Stat value={String(totals?.approved ?? 0)} label="Approved" />
          <Stat value={formatPrice(totals?.paidEarnings ?? 0)} label="Paid" />
          <Stat value={formatPrice(totals?.pendingEarnings ?? 0)} label="Owed" />
        </View>
      </Card>

      <Card style={styles.form}>
        <Text variant="subheading">➕ Register a store</Text>
        <Text variant="bodySm" tone="muted">
          Have the store owner create their own account, then share their link code (shown in their Store settings).
          Enter it here to register the store — you can then set up its profile and products until it&apos;s approved.
        </Text>
        <View style={styles.linkRow}>
          <View style={styles.linkInput}>
            <Input
              placeholder="e.g. 3F9A2C7B"
              value={linkCode}
              onChangeText={t => setLinkCode(t.toUpperCase())}
              autoCapitalize="characters"
              maxLength={12}
            />
          </View>
          <Button title={linking ? '…' : 'Register'} loading={linking} disabled={!linkCode.trim()} onPress={linkStore} />
        </View>
      </Card>

      <View style={styles.listHead}>
        <Text variant="subheading">🏪 My stores ({stores.length})</Text>
      </View>

      {loading ? (
        <Spinner />
      ) : stores.length === 0 ? (
        <EmptyState emoji="🏪" title="No stores yet" message="Register your first store with its link code above." />
      ) : (
        <View style={{ gap: space[3] }}>
          {stores.map(s => {
            const b = badgeFor(s);
            const approved = s.approvalStatus === 'approved';
            return (
              <Card key={s.id} style={styles.storeCard}>
                <View style={styles.storeRow}>
                  <Avatar emoji={s.icon} name={s.name} size={40} shape="rounded" />
                  <View style={styles.storeText}>
                    <Text variant="subheading" numberOfLines={1}>{s.name}</Text>
                    <Text variant="caption" tone={b.tone} weight="bold">{b.text}</Text>
                  </View>
                  <View style={styles.storeMoney}>
                    {s.bountyPaidAt ? (
                      <Text variant="caption" tone="success" weight="bold">Paid {formatPrice(s.bountyAmount ?? 0)}</Text>
                    ) : s.bountyAmount != null ? (
                      <Text variant="caption" tone="warning" weight="bold">Owed {formatPrice(s.bountyAmount)}</Text>
                    ) : (
                      <Text variant="caption" tone="light">Bounty TBD</Text>
                    )}
                    <Text variant="caption" tone={s.storePaying ? 'success' : 'muted'}>
                      {s.storePaying ? '● Paying' : '○ Not paying'}
                    </Text>
                  </View>
                </View>

                {!approved ? (
                  <View style={styles.storeActions}>
                    <Button title="✏️ Set up" variant="outline" size="sm" style={styles.storeAction} onPress={() => setUpStore(s)} />
                    <Button
                      title={submittingId === s.id ? '…' : s.approvalStatus === 'pending' ? '↻ Re-submit' : '📤 Submit'}
                      size="sm" style={styles.storeAction} loading={submittingId === s.id}
                      onPress={() => submitStore(s.id)}
                    />
                  </View>
                ) : (
                  <Text variant="caption" tone="muted" style={styles.approvedNote}>
                    ✅ Approved — the owner now runs this store. Your setup access has ended.
                  </Text>
                )}
              </Card>
            );
          })}
        </View>
      )}
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Text variant="subheading">{value}</Text>
      <Text variant="caption" tone="muted">{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: space[4], gap: space[4], paddingBottom: space[10] },

  hero: { gap: space[3] },
  heroTop: { flexDirection: 'row', gap: space[3], alignItems: 'center' },
  heroText: { flex: 1, minWidth: 0, gap: 1 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  stat: { width: '23%', alignItems: 'center', gap: 2, paddingVertical: space[2] },

  form: { gap: space[2] },
  linkRow: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
  linkInput: { flex: 1 },

  listHead: { marginTop: space[1] },

  storeCard: { gap: space[3] },
  storeRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  storeText: { flex: 1, minWidth: 0, gap: 1 },
  storeMoney: { alignItems: 'flex-end', gap: 1 },
  storeActions: { flexDirection: 'row', gap: space[2] },
  storeAction: { flex: 1 },
  approvedNote: { paddingTop: space[1] },
});

export default AgentProfile;
