/**
 * Suppliers — the wholesale-supplier directory a business sources from, and
 * (for platform staff) manages.
 *
 * PORT OF: views/SuppliersView.tsx
 *
 * A "supplier" here is a WHOLESALER account (`accountType === 'supplier'`),
 * distinct from the retail businesses that also live in the suppliers table —
 * this list is filtered to that subset, same as the web.
 *
 * The web's storefront link uses the slug-based web path (`storePath`, e.g.
 * `/city-care`). Mobile's storefront route is `/store/[id]` (see
 * `src/app/store/[id].tsx`), so cards navigate there directly instead.
 */

import React, { useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { AppHeader, HeaderAction } from '@/components/AppHeader';
import { RouteGuard } from '@/components/RouteGuard';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { authHeaders } from '@/lib/clientAuth';
import type { Supplier } from '@/lib/types';
import {
  Avatar, Badge, Button, Chip, EmptyState, Icon, Input, Screen, Sheet, Skeleton, Text,
  useBottomSpacing,
} from '@/ui';
import { colors, formatPrice, radius, shadow, space } from '@/theme';

const CATEGORY_OPTIONS = ['electronics', 'fashion', 'home', 'food', 'health', 'sports'];
const SUPPLIER_ICONS = ['🏭', '🏪', '🏬', '🚚', '🌿', '💊', '🎵', '👗', '🏠', '🍎', '📦', '🔧', '💡', '🔬', '🧪'];

const isLogoUrl = (v?: string | null) => !!v && /^https?:\/\//i.test(v.trim());

interface SupplierForm {
  name: string; location: string; icon: string; description: string; categories: string[];
  discount: string; deliveryDays: string; minOrder: string; badge: string; verified: boolean;
}
const emptyForm: SupplierForm = {
  name: '', location: '', icon: '🏭', description: '', categories: [],
  discount: '0', deliveryDays: '3-5', minOrder: '0', badge: 'New', verified: false,
};

export default function SuppliersScreen() {
  return (
    <RouteGuard path="/suppliers">
      <SuppliersInner />
    </RouteGuard>
  );
}

function SuppliersInner() {
  const router = useRouter();
  const bottom = useBottomSpacing();
  const { state, toast, reloadSuppliers } = useApp();
  const { accountType } = useAuth();
  const { suppliers, products, loading } = state;
  const isB2bViewer = accountType === 'business' || accountType === 'supplier';

  const wholesaleSuppliers = suppliers.filter(s => s.accountType === 'supplier');

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<SupplierForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const sf = <K extends keyof SupplierForm>(k: K, v: SupplierForm[K]) => setForm(f => ({ ...f, [k]: v }));

  const toggleCategory = (cat: string) => {
    setForm(f => ({
      ...f,
      categories: f.categories.includes(cat) ? f.categories.filter(c => c !== cat) : [...f.categories, cat],
    }));
  };

  const openAdd = () => { setEditingId(null); setForm(emptyForm); setShowForm(true); };
  const openEdit = (s: Supplier) => {
    setEditingId(s.id);
    setForm({
      name: s.name, location: s.location, icon: s.icon, description: s.description,
      categories: s.categories, discount: String(s.discount), deliveryDays: s.deliveryDays,
      minOrder: String(s.minOrder), badge: s.badge, verified: s.verified,
    });
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) { toast('Business name is required', 'error'); return; }
    setSaving(true);
    const body = {
      name: form.name.trim(), location: form.location.trim(), icon: form.icon,
      description: form.description.trim(), categories: form.categories,
      discount: form.discount, deliveryDays: form.deliveryDays,
      minOrder: form.minOrder, badge: form.badge.trim(), verified: form.verified,
      ...(editingId ? {} : { accountType: 'supplier' }),
    };
    const url = editingId ? `/api/suppliers/${editingId}` : '/api/suppliers';
    const method = editingId ? 'PATCH' : 'POST';
    try {
      const res = await fetch(url, { method, headers: await authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
      if (res.ok) {
        toast(editingId ? 'Supplier updated ✓' : 'Supplier added ✓', 'success');
        setShowForm(false);
        await reloadSuppliers();
      } else {
        const err = await res.json().catch(() => null);
        toast(err?.error ?? 'Save failed', 'error');
      }
    } catch {
      toast('No connection — save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (s: Supplier) => {
    Alert.alert(`Delete "${s.name}"?`, 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => handleDelete(s.id) },
    ]);
  };

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/suppliers/${id}`, { method: 'DELETE', headers: await authHeaders() });
      if (res.ok) { toast('Supplier deleted', 'default'); await reloadSuppliers(); }
      else toast('Delete failed', 'error');
    } catch {
      toast('No connection — delete failed', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Screen>
      <AppHeader
        title="🚚 Suppliers"
        subtitle={`${wholesaleSuppliers.length} wholesale supplier${wholesaleSuppliers.length !== 1 ? 's' : ''}`}
        actions={<HeaderAction icon="plus" label="Add supplier" onPress={openAdd} />}
      />

      {loading ? (
        <View style={styles.skeletons}>
          {[0, 1, 2].map(i => <Skeleton key={i} height={160} radius={radius.md} />)}
        </View>
      ) : (
        <FlatList
          data={wholesaleSuppliers}
          keyExtractor={s => String(s.id)}
          contentContainerStyle={{ padding: space[4], paddingBottom: bottom, gap: space[3] }}
          ListEmptyComponent={
            <EmptyState
              emoji="🚚"
              title="No suppliers yet"
              message="Add your first wholesale supplier."
              actionLabel="Add first supplier"
              onAction={openAdd}
            />
          }
          renderItem={({ item }) => (
            <SupplierCard
              supplier={item}
              products={products.filter(p => item.productIds.includes(p.id))}
              isB2bViewer={isB2bViewer}
              deleting={deletingId === item.id}
              onOpen={() => router.push(`/store/${item.id}`)}
              onEdit={() => openEdit(item)}
              onDelete={() => confirmDelete(item)}
            />
          )}
        />
      )}

      {/* ── Add / Edit sheet ─────────────────────────────────────── */}
      <Sheet
        visible={showForm}
        onClose={() => !saving && setShowForm(false)}
        title={editingId ? '✏️ Edit supplier' : '➕ Add supplier'}
        footer={(
          <Button
            title={saving ? 'Saving…' : editingId ? 'Update supplier' : 'Add supplier'}
            full loading={saving} onPress={handleSave}
          />
        )}
      >
        <View>
          <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>Icon</Text>
          <View style={styles.iconGrid}>
            {SUPPLIER_ICONS.map(em => (
              <Pressable
                key={em}
                onPress={() => sf('icon', em)}
                style={[styles.iconOpt, form.icon === em && styles.iconOptActive]}
              >
                <Text style={styles.iconOptGlyph}>{em}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <Input label="Business name *" placeholder="e.g. TechVault Global" value={form.name} onChangeText={t => sf('name', t)} />
        <Input label="Location" placeholder="City, Country" value={form.location} onChangeText={t => sf('location', t)} />
        <Input label="Badge" placeholder="e.g. Top Rated" value={form.badge} onChangeText={t => sf('badge', t)} />

        <View>
          <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>Categories</Text>
          <View style={styles.chipRow}>
            {CATEGORY_OPTIONS.map(cat => (
              <Chip key={cat} label={cat} active={form.categories.includes(cat)} onPress={() => toggleCategory(cat)} />
            ))}
          </View>
        </View>

        <Input label="Discount %" keyboardType="number-pad" placeholder="0" value={form.discount} onChangeText={t => sf('discount', t)} />
        <Input label="Delivery days" placeholder="3-5" value={form.deliveryDays} onChangeText={t => sf('deliveryDays', t)} />
        <Input label="Min order" keyboardType="number-pad" placeholder="0" value={form.minOrder} onChangeText={t => sf('minOrder', t)} />
        <Input
          label="Description"
          placeholder="Tell buyers about this supplier…"
          multiline numberOfLines={3} maxLength={300}
          value={form.description} onChangeText={t => sf('description', t)}
        />

        <Pressable style={styles.verifyRow} onPress={() => sf('verified', !form.verified)}>
          <View style={[styles.checkbox, form.verified && styles.checkboxActive]}>
            {form.verified ? <Icon name="check" size={14} color={colors.onPrimary} /> : null}
          </View>
          <Text variant="bodySm" weight="semibold">Mark as verified ✓</Text>
        </Pressable>
      </Sheet>
    </Screen>
  );
}

function SupplierCard({
  supplier, products, isB2bViewer, deleting, onOpen, onEdit, onDelete,
}: {
  supplier: Supplier;
  products: { id: number; name: string; price: number }[];
  isB2bViewer: boolean;
  deleting: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const router = useRouter();
  return (
    <View style={styles.card}>
      <Pressable style={styles.banner} onPress={onOpen}>
        <Avatar
          uri={isLogoUrl(supplier.icon) ? supplier.icon : undefined}
          emoji={isLogoUrl(supplier.icon) ? undefined : supplier.icon}
          name={supplier.name}
          size={54}
          shape="rounded"
        />
        <View style={styles.bannerInfo}>
          <Text variant="subheading" truncate>{supplier.name}</Text>
          <Text variant="caption" tone="muted">
            {supplier.onlineOnly ? '🌐 Online store' : `📍 ${supplier.location}`}
          </Text>
          <View style={styles.badgeRow}>
            {supplier.onlineOnly ? <Badge label="🌐 Online" tone="primary" /> : null}
            {supplier.verified ? <Badge label="✓ Verified" tone="success" /> : null}
            <Badge label={supplier.badge} tone="neutral" />
            {supplier.categories.slice(0, 3).map(c => <Badge key={c} label={c} tone="neutral" />)}
          </View>
        </View>
      </Pressable>

      <View style={styles.stats}>
        <Stat value={`⭐ ${supplier.rating}`} label={`${supplier.reviews} reviews`} />
        <Stat value={`${supplier.discount}%`} label="Bulk discount" />
        {isB2bViewer ? <Stat value={String(supplier.minOrder)} label="Min order" /> : null}
        <Stat value={`${supplier.deliveryDays}d`} label="Delivery" />
      </View>

      {products.length > 0 ? (
        <View style={styles.productsBlock}>
          <Text variant="caption" weight="bold" tone="muted">PRODUCTS ({products.length})</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.productsScroll}>
            {products.map(p => (
              <Pressable key={p.id} style={styles.productChip} onPress={() => router.push(`/product/${p.id}`)}>
                <Text style={styles.productChipIcon}>📦</Text>
                <Text variant="caption" weight="semibold" numberOfLines={1} style={styles.productChipName}>{p.name}</Text>
                <Text variant="caption" tone="primary" weight="bold">{formatPrice(p.price)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View style={styles.footer}>
        <Button title="View profile" variant="outline" size="sm" style={styles.footerBtn} onPress={onOpen} />
        <Pressable accessibilityRole="button" accessibilityLabel="Edit supplier" hitSlop={8} onPress={onEdit} style={styles.iconBtn}>
          <Icon name="edit" size={18} color={colors.textMuted} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Delete supplier" hitSlop={8} disabled={deleting} onPress={onDelete} style={styles.iconBtn}>
          <Icon name="trash" size={18} color={deleting ? colors.textLight : colors.danger} />
        </Pressable>
      </View>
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
  skeletons: { padding: space[4], gap: space[3] },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space[3],
    gap: space[3],
    ...shadow.sm,
  },
  banner: { flexDirection: 'row', gap: space[3] },
  bannerInfo: { flex: 1, minWidth: 0, gap: 3 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1], marginTop: 2 },

  stats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderLight,
  },
  stat: { alignItems: 'center', gap: 1, flex: 1 },

  productsBlock: { gap: space[1] },
  productsScroll: { gap: space[2] },
  productChip: {
    width: 96,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.sm,
    padding: space[2],
    gap: 2,
  },
  productChipIcon: { fontSize: 16 },
  productChipName: {},

  footer: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  footerBtn: { flex: 1 },
  iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },

  fieldLabel: { marginLeft: 2, marginBottom: space[1] },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },

  iconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  iconOpt: {
    width: 42, height: 42, borderRadius: radius.sm,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface,
  },
  iconOptActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  iconOptGlyph: { fontSize: 20 },

  verifyRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  checkbox: {
    width: 22, height: 22, borderRadius: radius.sm,
    borderWidth: 1.5, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxActive: { backgroundColor: colors.primary, borderColor: colors.primary },
});
