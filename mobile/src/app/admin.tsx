/**
 * Admin — platform operations console.
 *
 * PORT OF: components/AdminDashboard.tsx (2277 lines on the web)
 *
 * SCOPE OF THIS PORT — read before extending it.
 *
 * The web component is twelve tabs (Overview, Businesses, Products, Orders,
 * Users, Review, Agents, Payouts, Storefront, Feed, Exports, Team). Porting
 * all twelve to a 5-inch screen in one pass was explicitly de-prioritised in
 * the build brief in favour of doing the highest-traffic ones properly. This
 * screen implements THREE:
 *
 *   • Overview   — platform KPIs, the "needs your attention" queue, recent orders.
 *   • Businesses — the full store directory: search, verify/unverify, edit,
 *                  delete, approve/reject a pending account.
 *   • Review     — the field-agent submission queue (approve/reject/grant trial).
 *
 * These three cover store approvals and verification, the workflow an admin
 * touches daily. NOT ported: Products/Orders/Users management tables, the
 * Agents desk, Payouts desk, Storefront hero-banner editor, Feed tier
 * controls, data Exports, and Team (admin roster) management — all admin-only
 * tools an operator currently reaches from the web dashboard. Nothing here
 * removes that web page; this is an additional surface, not a replacement.
 *
 * `/admin` is deliberately outside `RouteGuard` — see the note in
 * `src/lib/roles.ts`. Authorisation is resolved here, the same way the web
 * component does it: `/api/admin/check` reads the caller's identity from the
 * JWT and returns their role (or null), and the access-denied screen shows
 * the visitor's own UID so an existing admin can add them.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';

import { DashCard, Notice, StatGrid, StatTile, StatusPill } from '@/components/seller/kit';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { authHeaders } from '@/lib/clientAuth';
import type { Order, Supplier } from '@/lib/types';
import {
  Avatar, Badge, Button, Chip, EmptyState, ErrorState, Icon, Input, Screen, Sheet, Skeleton, Text,
  useBottomSpacing,
} from '@/ui';
import { colors, formatPrice, radius, shadow, space } from '@/theme';

type Tab = 'overview' | 'businesses' | 'review';

/** `lib/agentCommission.ts` was not ported to the mobile `src/lib/` — the
 *  Agents/commission desk is out of scope here (see the file header). This
 *  one constant is still needed for the Review tab's copy, so it is
 *  duplicated from the web source rather than pulled in. */
const COMMISSION_PER_STORE = 6; // USD per instalment

interface AdminStats {
  totalBusinesses: number; totalSuppliers: number; totalProducts: number;
  totalOrders: number; totalRevenue: number; totalUsers: number;
  pendingVerifications: number; recentOrders: Order[];
  seedExcluded?: boolean;
}

const APPROVAL_BADGE: Record<string, { label: string; tone: 'success' | 'warning' | 'primary' | 'danger' }> = {
  approved: { label: '✅ Approved', tone: 'success' },
  pending: { label: '🕐 Wants approval', tone: 'warning' },
  trial: { label: '⏳ On trial', tone: 'primary' },
  rejected: { label: '🚫 Rejected', tone: 'danger' },
};

export default function AdminScreen() {
  const router = useRouter();
  const bottom = useBottomSpacing();
  const { user } = useAuth();
  const { toast } = useApp();

  const [role, setRole] = useState<'admin' | 'semi_admin' | null>(null);
  const [checking, setChecking] = useState(true);
  const isAdmin = role === 'admin';

  const [tab, setTab] = useState<Tab>('overview');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [businesses, setBusinesses] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const [bizQuery, setBizQuery] = useState('');
  const [editBiz, setEditBiz] = useState<Supplier | null>(null);
  const [savingBiz, setSavingBiz] = useState(false);

  /* ── Auth check ───────────────────────────────────────────────────── */
  useEffect(() => {
    if (!user?.id) { setChecking(false); return; }
    (async () => {
      try {
        const r = await fetch('/api/admin/check', { headers: await authHeaders() });
        const d = await r.json();
        setRole((d?.role as 'admin' | 'semi_admin' | null) ?? null);
      } catch {
        setRole(null);
      } finally {
        setChecking(false);
      }
    })();
  }, [user?.id]);

  /* ── Data ─────────────────────────────────────────────────────────── */
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const getJson = async (url: string) => {
        const res = await fetch(url, { headers: await authHeaders() });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error((body as { error?: string }).error || `Request failed (${res.status})`);
        }
        return res.json();
      };
      // Businesses are fetched for every tab here: Overview's queue counts
      // come from them, and Review derives its queue from the same list —
      // fetching once keeps the three tabs from drifting out of sync.
      const [s, sup] = await Promise.all([
        getJson('/api/admin/stats'),
        fetch('/api/suppliers').then(r => r.json()),
      ]);
      setStats(s as AdminStats);
      setBusinesses(Array.isArray(sup) ? sup : []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load this page.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (role) load(); }, [role, load]);

  const filteredBusinesses = useMemo(() => {
    const q = bizQuery.trim().toLowerCase();
    if (!q) return businesses;
    return businesses.filter(b =>
      b.name.toLowerCase().includes(q)
      || (b.location ?? '').toLowerCase().includes(q)
      || (b.slug ?? '').toLowerCase().includes(q)
      || String(b.id) === q);
  }, [businesses, bizQuery]);

  const reviewQueue = useMemo(
    () => businesses.filter(b => b.approvalStatus === 'pending' && b.agentSubmittedAt),
    [businesses],
  );

  const todo = useMemo(() => ([
    { icon: '📝', label: 'Store setups awaiting review', count: reviewQueue.length, go: () => setTab('review') },
    { icon: '✅', label: 'Verification requests', count: stats?.pendingVerifications ?? 0, go: () => setTab('businesses') },
  ].filter(i => i.count > 0)), [reviewQueue.length, stats?.pendingVerifications]);

  /* ── Actions ──────────────────────────────────────────────────────── */
  const setApproval = async (b: Supplier, approvalStatus: 'approved' | 'rejected') => {
    setBusyId(b.id);
    try {
      const res = await fetch(`/api/suppliers/${b.id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ approvalStatus }),
      });
      if (res.ok) { toast(approvalStatus === 'approved' ? 'Account approved ✓' : 'Request rejected', 'success'); await load(); }
      else toast('Failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const grantTrial = async (b: Supplier, days: number) => {
    setBusyId(b.id);
    try {
      const r = await fetch('/api/admin/trial', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ supplierId: b.id, days }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { toast(`${days}-day free trial granted ✓`, 'success'); await load(); }
      else toast(d.error || 'Could not grant the trial', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const toggleVerify = async (b: Supplier) => {
    setBusyId(b.id);
    try {
      const res = await fetch(`/api/suppliers/${b.id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ verified: !b.verified }),
      });
      if (res.ok) { toast(b.verified ? 'Unverified' : 'Verified ✓', 'success'); await load(); }
      else toast('Failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const saveBiz = async () => {
    if (!editBiz) return;
    setSavingBiz(true);
    try {
      const res = await fetch(`/api/suppliers/${editBiz.id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          name: editBiz.name, bio: editBiz.bio ?? '', location: editBiz.location, verified: editBiz.verified,
        }),
      });
      if (res.ok) { toast('Saved ✓', 'success'); setEditBiz(null); await load(); }
      else toast('Save failed', 'error');
    } finally {
      setSavingBiz(false);
    }
  };

  const confirmDelete = (b: Supplier) => {
    Alert.alert(`Delete "${b.name}"?`, 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => doDelete(b.id) },
    ]);
  };
  const doDelete = async (id: number) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/suppliers/${id}`, { method: 'DELETE', headers: await authHeaders() });
      if (res.ok) { toast('Deleted', 'default'); await load(); }
      else toast('Delete failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const copyUid = async () => {
    if (!user) return;
    await Clipboard.setStringAsync(user.id);
    toast('UID copied', 'success');
  };

  /* ── Gates ────────────────────────────────────────────────────────── */
  if (checking) {
    return (
      <Screen>
        <View style={styles.centerFill}><Text variant="bodySm" tone="muted">Checking access…</Text></View>
      </Screen>
    );
  }

  if (!user) {
    return (
      <Screen padded>
        <View style={styles.centerFill}>
          <Text style={styles.gateEmoji}>🔒</Text>
          <Text variant="heading" align="center">Admin access</Text>
          <Text variant="bodySm" tone="muted" align="center" style={styles.gateMsg}>
            You need to be signed in to access this page.
          </Text>
          <Button title="Sign in" onPress={() => router.push('/auth/login')} style={styles.gateBtn} />
        </View>
      </Screen>
    );
  }

  if (role === null) {
    return (
      <Screen padded>
        <View style={styles.centerFill}>
          <Text style={styles.gateEmoji}>⛔</Text>
          <Text variant="heading" align="center">Access denied</Text>
          <Text variant="bodySm" tone="muted" align="center" style={styles.gateMsg}>
            Your account is not authorised to access the admin panel. Ask an existing admin to add you.
          </Text>
          <Pressable onPress={copyUid} style={styles.uidBox}>
            <Text variant="caption" tone="muted">Your user ID (tap to copy)</Text>
            <Text variant="bodySm" tone="primary" weight="bold" style={styles.uidText}>{user.id}</Text>
          </Pressable>
          <Button title="← Back to store" variant="ghost" onPress={() => router.replace('/')} />
        </View>
      </Screen>
    );
  }

  /* ── Shell ────────────────────────────────────────────────────────── */
  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Text style={styles.headerEmoji}>⚙️</Text>
          <View style={styles.headerTitles}>
            <Text variant="heading">Hamar Mall Admin</Text>
            <Text variant="caption" tone="muted">
              {isAdmin ? '👑 Full admin' : '👁️ View only'} — {user.displayName || user.id.slice(0, 8)}
            </Text>
          </View>
        </View>
        <View style={styles.tabRow}>
          <Chip label="📊 Overview" active={tab === 'overview'} onPress={() => setTab('overview')} />
          <Chip label="🏪 Businesses" active={tab === 'businesses'} onPress={() => setTab('businesses')} />
          <Chip
            label={reviewQueue.length > 0 ? `📝 Review (${reviewQueue.length})` : '📝 Review'}
            active={tab === 'review'}
            onPress={() => setTab('review')}
          />
        </View>
      </View>

      {!isAdmin ? (
        <Notice tone="warning">
          <Text variant="bodySm">
            👁️ View-only mode. You can see all data but cannot make changes. Contact an admin for full access.
          </Text>
        </Notice>
      ) : null}

      {loadError ? (
        <Screen padded><ErrorState title="Couldn't load this page" message={loadError} onRetry={load} /></Screen>
      ) : loading && !stats ? (
        <View style={styles.skeletons}>
          {[0, 1, 2].map(i => <Skeleton key={i} height={90} radius={radius.md} />)}
        </View>
      ) : tab === 'overview' ? (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom }]} showsVerticalScrollIndicator={false}>
          <OverviewTab stats={stats} todo={todo} />
        </ScrollView>
      ) : tab === 'review' ? (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom }]} showsVerticalScrollIndicator={false}>
          <ReviewTab
            queue={reviewQueue}
            isAdmin={isAdmin}
            busyId={busyId}
            onApprove={b => setApproval(b, 'approved')}
            onReject={b => setApproval(b, 'rejected')}
            onGrantTrial={b => grantTrial(b, 7)}
          />
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom }]} showsVerticalScrollIndicator={false}>
          <Input
            placeholder="Search name, location or ID…"
            value={bizQuery}
            onChangeText={setBizQuery}
            left={<Icon name="search" size={18} color={colors.textLight} />}
          />
          <Text variant="caption" tone="muted">
            {filteredBusinesses.length}{filteredBusinesses.length !== businesses.length ? ` of ${businesses.length}` : ''} business{filteredBusinesses.length === 1 ? '' : 'es'}
          </Text>
          {filteredBusinesses.length === 0 ? (
            <EmptyState emoji="🏪" title="No businesses found" message={bizQuery ? `No matches for "${bizQuery}"` : undefined} />
          ) : (
            filteredBusinesses.map(b => (
              <BusinessRow
                key={b.id}
                business={b}
                isAdmin={isAdmin}
                busy={busyId === b.id}
                onEdit={() => setEditBiz({ ...b })}
                onToggleVerify={() => toggleVerify(b)}
                onApprove={() => setApproval(b, 'approved')}
                onReject={() => setApproval(b, 'rejected')}
                onDelete={() => confirmDelete(b)}
              />
            ))
          )}
        </ScrollView>
      )}

      {/* ── Edit business sheet ─────────────────────────────────── */}
      <Sheet
        visible={!!editBiz}
        onClose={() => setEditBiz(null)}
        title={editBiz ? `✏️ Edit — ${editBiz.name}` : 'Edit'}
        footer={<Button title={savingBiz ? 'Saving…' : 'Save changes'} full loading={savingBiz} onPress={saveBiz} />}
      >
        {editBiz ? (
          <>
            <Input label="Business name" value={editBiz.name} onChangeText={t => setEditBiz(b => (b ? { ...b, name: t } : b))} />
            <Input label="Location" value={editBiz.location} onChangeText={t => setEditBiz(b => (b ? { ...b, location: t } : b))} />
            <Input
              label="Bio"
              multiline numberOfLines={3}
              value={editBiz.bio ?? ''}
              onChangeText={t => setEditBiz(b => (b ? { ...b, bio: t } : b))}
            />
            <Pressable style={styles.verifyRow} onPress={() => setEditBiz(b => (b ? { ...b, verified: !b.verified } : b))}>
              <View style={[styles.checkbox, editBiz.verified && styles.checkboxActive]}>
                {editBiz.verified ? <Icon name="check" size={14} color={colors.onPrimary} /> : null}
              </View>
              <Text variant="bodySm" weight="semibold">Verified ✓</Text>
            </Pressable>
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

/* ── Overview ─────────────────────────────────────────────────────── */

function OverviewTab({
  stats, todo,
}: {
  stats: AdminStats | null;
  todo: { icon: string; label: string; count: number; go: () => void }[];
}) {
  if (!stats) return null;
  return (
    <>
      <StatGrid>
        <StatTile emoji="🏪" value={stats.totalBusinesses.toLocaleString()} label="Businesses" />
        <StatTile emoji="🏭" value={stats.totalSuppliers.toLocaleString()} label="Suppliers" />
        <StatTile emoji="📦" value={stats.totalProducts.toLocaleString()} label="Products" />
        <StatTile emoji="🧾" value={stats.totalOrders.toLocaleString()} label="Orders" />
        <StatTile emoji="💰" value={formatPrice(stats.totalRevenue)} label="Revenue" />
        <StatTile emoji="👥" value={stats.totalUsers.toLocaleString()} label="Users" />
      </StatGrid>

      <Text variant="caption" tone="muted">
        {stats.seedExcluded
          ? '✅ Seed and test data excluded — these are real figures.'
          : '⚠️ Includes seed/test data.'}
      </Text>

      {todo.length > 0 ? (
        <DashCard title="⏳ Needs your attention">
          {todo.map(item => (
            <Pressable key={item.label} onPress={item.go} style={styles.todoRow}>
              <Text style={styles.todoIcon}>{item.icon}</Text>
              <Text variant="bodySm" style={styles.todoLabel}>{item.label}</Text>
              <Text variant="bodySm" weight="bold">{item.count}</Text>
              <Icon name="chevron-right" size={16} color={colors.textLight} />
            </Pressable>
          ))}
        </DashCard>
      ) : (
        <Notice tone="primary">
          <Text variant="bodySm">✅ Nothing waiting — no reviews or verifications pending.</Text>
        </Notice>
      )}

      <DashCard title="🕐 Recent orders">
        {(stats.recentOrders ?? []).length === 0 ? (
          <Text variant="bodySm" tone="muted">No orders yet.</Text>
        ) : (
          (stats.recentOrders ?? []).map(o => (
            <View key={o.id} style={styles.orderRow}>
              <View style={styles.orderText}>
                <Text variant="bodySm" weight="semibold" truncate>{o.customerName}</Text>
                <Text variant="caption" tone="light" truncate>{o.id}</Text>
              </View>
              <Text variant="bodySm" weight="bold">{formatPrice(Number(o.total) || 0)}</Text>
              <StatusPill status={o.status} />
            </View>
          ))
        )}
      </DashCard>
    </>
  );
}

/* ── Review queue ─────────────────────────────────────────────────── */

function ReviewTab({
  queue, isAdmin, busyId, onApprove, onReject, onGrantTrial,
}: {
  queue: Supplier[];
  isAdmin: boolean;
  busyId: number | null;
  onApprove: (b: Supplier) => void;
  onReject: (b: Supplier) => void;
  onGrantTrial: (b: Supplier) => void;
}) {
  return (
    <>
      <Text variant="bodySm" tone="muted">
        Stores a field agent has set up and submitted. Approving one ends the agent&apos;s edit
        access and starts their commission — the first {formatPrice(COMMISSION_PER_STORE)} is
        earned once the store makes a real payment.
      </Text>

      {queue.length === 0 ? (
        <EmptyState emoji="📝" title="Nothing waiting" message="No store setups need review right now." />
      ) : (
        queue.map(b => (
          <View key={b.id} style={styles.reviewCard}>
            <View style={styles.reviewTop}>
              <Text style={styles.reviewIcon}>{b.icon}</Text>
              <View style={styles.reviewInfo}>
                <Text variant="subheading" truncate>{b.name}</Text>
                <Text variant="caption" tone="muted">
                  {b.accountType} · submitted {b.agentSubmittedAt ? new Date(b.agentSubmittedAt).toLocaleDateString() : '—'}
                </Text>
              </View>
              <Text variant="caption" tone="light">agent #{b.registeredByAgentId ?? '—'}</Text>
            </View>
            {isAdmin ? (
              <View style={styles.reviewActions}>
                <Button title="✓ Approve" size="sm" style={styles.reviewBtn} loading={busyId === b.id} onPress={() => onApprove(b)} />
                <Button title="Reject" size="sm" variant="ghost" style={styles.reviewBtn} loading={busyId === b.id} onPress={() => onReject(b)} />
                <Button title="🎁 7-day trial" size="sm" variant="secondary" style={styles.reviewBtn} loading={busyId === b.id} onPress={() => onGrantTrial(b)} />
              </View>
            ) : null}
          </View>
        ))
      )}
    </>
  );
}

/* ── Business row ─────────────────────────────────────────────────── */

function BusinessRow({
  business, isAdmin, busy, onEdit, onToggleVerify, onApprove, onReject, onDelete,
}: {
  business: Supplier;
  isAdmin: boolean;
  busy: boolean;
  onEdit: () => void;
  onToggleVerify: () => void;
  onApprove: () => void;
  onReject: () => void;
  onDelete: () => void;
}) {
  const b = business;
  const approvalBadge = b.approvalStatus ? APPROVAL_BADGE[b.approvalStatus] : null;
  return (
    <View style={styles.bizCard}>
      <View style={styles.bizTop}>
        <Avatar
          uri={/^https?:\/\//i.test(b.icon) ? b.icon : undefined}
          emoji={/^https?:\/\//i.test(b.icon) ? undefined : b.icon}
          name={b.name}
          size={44}
          shape="rounded"
        />
        <View style={styles.bizInfo}>
          <Text variant="subheading" truncate>{b.name}</Text>
          <Text variant="caption" tone="muted">
            {b.accountType === 'supplier' ? '🏭 Supplier' : '🏪 Business'} · {b.location || '—'}
          </Text>
          <View style={styles.bizBadges}>
            <Badge label={b.verified ? '✅ Verified' : '⏳ Pending'} tone={b.verified ? 'success' : 'warning'} />
            {approvalBadge ? <Badge label={approvalBadge.label} tone={approvalBadge.tone} /> : null}
            {b.registeredByAgentId != null ? <Badge label={`🧑‍💼 Agent #${b.registeredByAgentId}`} tone="primary" /> : null}
          </View>
        </View>
      </View>

      {isAdmin ? (
        <View style={styles.bizActions}>
          {b.approvalStatus && b.approvalStatus !== 'approved' ? (
            <Button title="✔ Approve" size="sm" style={styles.bizActionBtn} loading={busy} onPress={onApprove} />
          ) : null}
          {b.approvalStatus === 'pending' ? (
            <Button title="✖ Reject" size="sm" variant="ghost" style={styles.bizActionBtn} loading={busy} onPress={onReject} />
          ) : null}
          <Button title={b.verified ? '⏸ Unverify' : '✅ Verify'} size="sm" variant="secondary" style={styles.bizActionBtn} loading={busy} onPress={onToggleVerify} />
          <Pressable accessibilityRole="button" accessibilityLabel="Edit business" hitSlop={8} onPress={onEdit} style={styles.iconBtn}>
            <Icon name="edit" size={18} color={colors.textMuted} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Delete business" hitSlop={8} onPress={onDelete} style={styles.iconBtn}>
            <Icon name="trash" size={18} color={colors.danger} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  centerFill: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[2], paddingBottom: space[12] },
  gateEmoji: { fontSize: 44, marginBottom: space[1] },
  gateMsg: { maxWidth: 300 },
  gateBtn: { marginTop: space[4], minWidth: 180 },
  uidBox: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[3],
    alignItems: 'center',
    gap: 2,
    marginVertical: space[3],
  },
  uidText: { textAlign: 'center' },

  header: {
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingHorizontal: space[4],
    paddingTop: space[3],
    paddingBottom: space[2],
    gap: space[3],
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  headerEmoji: { fontSize: 22 },
  headerTitles: { flex: 1, minWidth: 0 },
  tabRow: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },

  skeletons: { padding: space[4], gap: space[3] },
  body: { padding: space[4], gap: space[3] },

  todoRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[2] },
  todoIcon: { fontSize: 16 },
  todoLabel: { flex: 1, minWidth: 0 },

  orderRow: {
    flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[2],
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderLight,
  },
  orderText: { flex: 1, minWidth: 0 },

  reviewCard: {
    backgroundColor: colors.surface, borderRadius: radius.md, padding: space[3], gap: space[2], ...shadow.sm,
  },
  reviewTop: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  reviewIcon: { fontSize: 22 },
  reviewInfo: { flex: 1, minWidth: 0 },
  reviewActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  reviewBtn: { flexGrow: 1 },

  bizCard: {
    backgroundColor: colors.surface, borderRadius: radius.md, padding: space[3], gap: space[2], ...shadow.sm,
  },
  bizTop: { flexDirection: 'row', gap: space[3] },
  bizInfo: { flex: 1, minWidth: 0, gap: 2 },
  bizBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1], marginTop: 2 },
  bizActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  bizActionBtn: { flexGrow: 1 },
  iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },

  verifyRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  checkbox: {
    width: 22, height: 22, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxActive: { backgroundColor: colors.primary, borderColor: colors.primary },
});
