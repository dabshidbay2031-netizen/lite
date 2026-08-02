/**
 * Staff — the store's cashier accounts and what each one may do at the POS.
 *
 * PORT OF: views/StaffView.tsx
 *
 * Privilege names/descriptions come from `lib/cashierPrivileges.ts` (the
 * single source of truth shared with `RouteGuard` and the POS itself) rather
 * than being retyped here.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { AppHeader, HeaderAction } from '@/components/AppHeader';
import { RouteGuard } from '@/components/RouteGuard';
import { useCashier } from '@/context/CashierContext';
import { useStoreActor } from '@/lib/useStoreActor';
import { authHeaders } from '@/lib/clientAuth';
import { DEFAULT_PRIVILEGES, PRIVILEGES } from '@/lib/cashierPrivileges';
import {
  Badge, Button, EmptyState, Icon, Input, Screen, Sheet, Skeleton, Text, useBottomSpacing,
} from '@/ui';
import { colors, radius, shadow, space } from '@/theme';

interface Cashier {
  id: string;
  businessId: string;
  name: string;
  phone: string;
  privileges: string[];
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

function fmt(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Never';
}

export default function StaffScreen() {
  return (
    <RouteGuard path="/staff">
      <StaffInner />
    </RouteGuard>
  );
}

function StaffInner() {
  const bottom = useBottomSpacing();
  const actor = useStoreActor();
  const { cashier, updateCashierSession, logoutCashier } = useCashier();

  const [cashiers, setCashiers] = useState<Cashier[]>([]);
  const [fetching, setFetching] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Cashier | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', password: '', confirmPassword: '' });
  const [privs, setPrivs] = useState<string[]>(DEFAULT_PRIVILEGES);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [showPw, setShowPw] = useState(false);

  const [showPwModal, setShowPwModal] = useState(false);
  const [pwTarget, setPwTarget] = useState<Cashier | null>(null);
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  const load = useCallback(async () => {
    if (!actor.ownerUserId) return;
    setFetching(true);
    try {
      const res = await fetch(`/api/cashiers?businessId=${actor.ownerUserId}`, { headers: await authHeaders() });
      if (res.ok) setCashiers(await res.json());
    } catch { /* offline — keep whatever was last loaded */ }
    setFetching(false);
  }, [actor.ownerUserId]);

  useEffect(() => { load(); }, [load]);

  function openAdd() {
    setEditing(null);
    setForm({ name: '', phone: '', password: '', confirmPassword: '' });
    setPrivs(DEFAULT_PRIVILEGES);
    setFormError('');
    setShowPw(false);
    setShowModal(true);
  }

  function openEdit(c: Cashier) {
    setEditing(c);
    setForm({ name: c.name, phone: c.phone, password: '', confirmPassword: '' });
    setPrivs([...c.privileges]);
    setFormError('');
    setShowPw(false);
    setShowModal(true);
  }

  function togglePriv(key: string) {
    setPrivs(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));
  }

  /** Keep an active cashier session in sync when an owner edits their OWN
   *  privileges/name from this screen, or signs them out on deactivation. */
  function syncLiveSession(updated: Cashier) {
    if (!cashier || cashier.id !== updated.id) return;
    if (updated.isActive === false) {
      logoutCashier();
    } else {
      updateCashierSession({
        id: updated.id, name: updated.name, phone: updated.phone,
        businessId: updated.businessId, privileges: updated.privileges ?? [],
      });
    }
  }

  async function handleSave() {
    setFormError('');
    if (!form.name.trim()) { setFormError('Name is required'); return; }
    if (!form.phone.trim()) { setFormError('Phone is required'); return; }
    if (!editing) {
      if (!form.password) { setFormError('Password is required'); return; }
      if (form.password.length < 4) { setFormError('Password must be at least 4 characters'); return; }
      if (form.password !== form.confirmPassword) { setFormError('Passwords do not match'); return; }
    }

    setSaving(true);
    try {
      const res = editing
        ? await fetch(`/api/cashiers/${editing.id}`, {
            method: 'PATCH',
            headers: await authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ name: form.name, phone: form.phone, privileges: privs }),
          })
        : await fetch('/api/cashiers', {
            method: 'POST',
            headers: await authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              businessId: actor.ownerUserId, name: form.name, phone: form.phone,
              password: form.password, privileges: privs,
            }),
          });
      const data = await res.json();
      if (!res.ok) { setFormError(data.error ?? 'Failed to save'); return; }

      setCashiers(prev => (editing ? prev.map(c => (c.id === editing.id ? data : c)) : [data, ...prev]));
      syncLiveSession(data);
      setShowModal(false);
    } catch {
      setFormError('Network error');
    } finally {
      setSaving(false);
    }
  }

  function confirmToggleActive(c: Cashier) {
    Alert.alert(
      c.isActive ? `Deactivate ${c.name}?` : `Activate ${c.name}?`,
      c.isActive ? 'They will lose access to the POS and store tools immediately.' : 'They will be able to sign in again.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: c.isActive ? 'Deactivate' : 'Activate', style: c.isActive ? 'destructive' : 'default', onPress: () => toggleActive(c) },
      ],
    );
  }

  async function toggleActive(c: Cashier) {
    try {
      const res = await fetch(`/api/cashiers/${c.id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ isActive: !c.isActive }),
      });
      if (res.ok) {
        const updated = await res.json();
        setCashiers(prev => prev.map(x => (x.id === c.id ? updated : x)));
        syncLiveSession(updated);
      }
    } catch { /* the row stays as-is; the next load() will reconcile */ }
  }

  function openPwModal(c: Cashier) {
    setPwTarget(c);
    setNewPw('');
    setConfirmPw('');
    setPwError('');
    setShowPwModal(true);
  }

  async function handleChangePassword() {
    setPwError('');
    if (newPw.length < 4) { setPwError('Password must be at least 4 characters'); return; }
    if (newPw !== confirmPw) { setPwError('Passwords do not match'); return; }
    setPwSaving(true);
    try {
      const res = await fetch(`/api/cashiers/${pwTarget!.id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ password: newPw }),
      });
      if (res.ok) setShowPwModal(false);
      else { const d = await res.json(); setPwError(d.error ?? 'Failed'); }
    } catch {
      setPwError('Network error');
    } finally {
      setPwSaving(false);
    }
  }

  return (
    <Screen>
      <AppHeader
        title="👥 Staff"
        subtitle="Manage who can use the POS and what they can access"
        actions={<HeaderAction icon="plus" label="Add cashier" onPress={openAdd} />}
      />

      {fetching ? (
        <View style={styles.skeletons}>
          {[0, 1].map(i => <Skeleton key={i} height={104} radius={radius.md} />)}
        </View>
      ) : (
        <FlatList
          data={cashiers}
          keyExtractor={c => c.id}
          contentContainerStyle={{ padding: space[4], paddingBottom: bottom, gap: space[3] }}
          ListEmptyComponent={
            <EmptyState
              emoji="👤"
              title="No cashiers yet"
              message="Add your first cashier to let staff use the POS."
              actionLabel="Add cashier"
              onAction={openAdd}
            />
          }
          renderItem={({ item }) => (
            <CashierCard
              cashier={item}
              onEdit={() => openEdit(item)}
              onChangePassword={() => openPwModal(item)}
              onToggleActive={() => confirmToggleActive(item)}
            />
          )}
        />
      )}

      {/* ── Add / Edit sheet ─────────────────────────────────────── */}
      <Sheet
        visible={showModal}
        onClose={() => setShowModal(false)}
        title={editing ? `Edit — ${editing.name}` : '+ Add cashier'}
        footer={(
          <View style={styles.footerRow}>
            <Button title="Cancel" variant="secondary" style={styles.footerBtn} onPress={() => setShowModal(false)} />
            <Button
              title={saving ? 'Saving…' : editing ? 'Save changes' : 'Add cashier'}
              style={styles.footerBtn} loading={saving} onPress={handleSave}
            />
          </View>
        )}
      >
        <Input label="Full name" placeholder="e.g. Ahmed Ali" value={form.name} onChangeText={t => setForm(p => ({ ...p, name: t }))} />
        <Input label="Phone number" keyboardType="phone-pad" placeholder="+252…" value={form.phone} onChangeText={t => setForm(p => ({ ...p, phone: t }))} />

        {!editing ? (
          <>
            <Input
              label="Password"
              placeholder="Min. 4 characters"
              secureTextEntry={!showPw}
              value={form.password}
              onChangeText={t => setForm(p => ({ ...p, password: t }))}
              right={(
                <Pressable hitSlop={8} onPress={() => setShowPw(v => !v)}>
                  <Icon name={showPw ? 'eye-off' : 'eye'} size={18} color={colors.textLight} />
                </Pressable>
              )}
            />
            <Input
              label="Confirm password"
              placeholder="Same as above"
              secureTextEntry={!showPw}
              value={form.confirmPassword}
              onChangeText={t => setForm(p => ({ ...p, confirmPassword: t }))}
            />
          </>
        ) : null}

        <View>
          <Text variant="bodySm" weight="bold" style={styles.privTitle}>Permissions</Text>
          <View style={styles.privGrid}>
            {PRIVILEGES.map(p => {
              const selected = privs.includes(p.key);
              return (
                <Pressable
                  key={p.key}
                  onPress={() => togglePriv(p.key)}
                  style={[styles.privItem, selected && styles.privItemSelected]}
                >
                  <Text variant="bodySm" weight="bold">{p.label}</Text>
                  <Text variant="caption" tone="light">{p.desc}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {formError ? <Text variant="bodySm" tone="danger">{formError}</Text> : null}
      </Sheet>

      {/* ── Change password sheet ────────────────────────────────── */}
      <Sheet
        visible={showPwModal}
        onClose={() => setShowPwModal(false)}
        title={pwTarget ? `🔑 Change password — ${pwTarget.name}` : 'Change password'}
        footer={(
          <View style={styles.footerRow}>
            <Button title="Cancel" variant="secondary" style={styles.footerBtn} onPress={() => setShowPwModal(false)} />
            <Button title={pwSaving ? 'Saving…' : 'Change password'} style={styles.footerBtn} loading={pwSaving} onPress={handleChangePassword} />
          </View>
        )}
      >
        <Input label="New password" placeholder="Min. 4 characters" secureTextEntry value={newPw} onChangeText={setNewPw} />
        <Input label="Confirm new password" placeholder="Same as above" secureTextEntry value={confirmPw} onChangeText={setConfirmPw} />
        {pwError ? <Text variant="bodySm" tone="danger">{pwError}</Text> : null}
      </Sheet>
    </Screen>
  );
}

function CashierCard({
  cashier, onEdit, onChangePassword, onToggleActive,
}: {
  cashier: Cashier;
  onEdit: () => void;
  onChangePassword: () => void;
  onToggleActive: () => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <View style={styles.cardInfo}>
          <View style={styles.cardNameRow}>
            <Text variant="subheading">{cashier.name}</Text>
            <Badge label={cashier.isActive ? '● Active' : '○ Inactive'} tone={cashier.isActive ? 'success' : 'neutral'} />
          </View>
          <Text variant="caption" tone="light">{cashier.phone}</Text>
          <View style={styles.tagRow}>
            {PRIVILEGES.filter(p => cashier.privileges.includes(p.key)).map(p => (
              <Badge key={p.key} label={p.label} tone="primary" />
            ))}
          </View>
          <Text variant="caption" tone="muted" style={styles.meta}>
            Last login: {fmt(cashier.lastLoginAt)} · Added: {fmt(cashier.createdAt)}
          </Text>
        </View>
      </View>

      <View style={styles.cardActions}>
        <Button title="Edit" size="sm" variant="secondary" style={styles.cardActionBtn} onPress={onEdit} />
        <Pressable accessibilityRole="button" accessibilityLabel="Change password" hitSlop={8} onPress={onChangePassword} style={styles.iconBtn}>
          <Icon name="lock" size={18} color={colors.textMuted} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={cashier.isActive ? 'Deactivate' : 'Activate'}
          hitSlop={8}
          onPress={onToggleActive}
          style={styles.iconBtn}
        >
          <Icon name={cashier.isActive ? 'close' : 'check'} size={18} color={cashier.isActive ? colors.danger : colors.success} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  skeletons: { padding: space[4], gap: space[3] },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space[3],
    gap: space[2],
    ...shadow.sm,
  },
  cardTop: { flexDirection: 'row' },
  cardInfo: { flex: 1, minWidth: 0, gap: 2 },
  cardNameRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1], marginTop: 2 },
  meta: { marginTop: 4 },

  cardActions: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  cardActionBtn: { flex: 1 },
  iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },

  footerRow: { flexDirection: 'row', gap: space[2] },
  footerBtn: { flex: 1 },

  privTitle: { marginBottom: space[2] },
  privGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  privItem: {
    flexBasis: '47%',
    flexGrow: 1,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: space[3],
    gap: 2,
  },
  privItemSelected: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
});
