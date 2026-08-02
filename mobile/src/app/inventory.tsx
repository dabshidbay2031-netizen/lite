/**
 * Inventory.
 *
 * PORT OF: views/InventoryView.tsx, components/ProductFormModal.tsx,
 *          components/ProductImageUpload.tsx
 *
 * No existing scaffolding for this screen — built fresh. Mirrors the web
 * view's data rules exactly (see lib/useMyProductIds.ts, already ported):
 *
 *   • A store's inventory is what it OWNS (products.supplier_id) plus what it
 *     CLAIMED from the shared catalog (business_products). An owned row is
 *     edited/deleted on /api/products; a claimed row's price/stock/overrides
 *     live on its own /api/business-products/[id] row — the shared catalog
 *     row itself is never touched by a claim edit.
 *   • Stock on an OWNED product is always a RELATIVE delta via `adjustStock`
 *     from useApp() (see HANDOFF §8). A CLAIMED product's stock has no
 *     delta endpoint on the server — business_products only takes an
 *     absolute `stockQty` PATCH — so claim quantities are read-modify-write
 *     against the claim's OWN number, never the shared catalog's.
 *
 * Product photos have no dedicated upload API route (the "existing upload API
 * route" the brief mentions does not exist — grepped for one, found none).
 * The web's own ProductImageUpload.tsx uploads straight to Supabase Storage
 * client-side; this does the same, into the same `product-images` bucket.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';

import { RouteGuard } from '@/components/RouteGuard';
import { AppHeader, HeaderAction } from '@/components/AppHeader';
import { BarcodeScannerSheet } from '@/components/pos/BarcodeScannerSheet';

import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { useCashier } from '@/context/CashierContext';

import { authHeaders } from '@/lib/clientAuth';
import { CATEGORIES, SUBCATEGORIES, getCategoryColor, hexToRgba } from '@/lib/data';
import { reliableImageSrc } from '@/lib/imageFallback';
import { getSupabase } from '@/lib/supabase';
import { formToTiers, tiersToForm, type TierFormRow } from '@/lib/tierPricing';
import type { Product } from '@/lib/types';
import { useMyProductIds, type ClaimRecord } from '@/lib/useMyProductIds';

import {
  Button, Chip, EmptyState, Icon, Input, Screen, Sheet, Skeleton, Text, useBottomSpacing,
} from '@/ui';
import { colors, formatPrice, layout, radius, shadow, space } from '@/theme';

/* ── Form shape ──────────────────────────────────────────────────────
   Mirrors ProductFormShape in the web's ProductFormModal.tsx, minus the
   Supplier picker: this screen is scoped to the signed-in store, so a new or
   edited OWNED product is always attributed to `currentSupplier` — a store
   has no reason to assign its own Inventory entries to somebody else's shop. */
interface ProductFormShape {
  name: string; price: string; originalPrice: string; cost: string;
  category: string; subCategory: string; brand: string; tags: string;
  stock: string; sku: string; description: string;
  barcode: string; imageUrls: string[];
  taxMode: 'none' | 'included' | 'excluded';
  feeAbsorbedByStore: boolean;
  priceTiers: TierFormRow[];
}

const emptyForm: ProductFormShape = {
  name: '', price: '', originalPrice: '', cost: '', category: 'electronics',
  subCategory: '', brand: '', tags: '', stock: '0', sku: '', description: '',
  barcode: '', imageUrls: [], taxMode: 'none', feeAbsorbedByStore: false, priceTiers: [],
};

type StockFilter = 'all' | 'low' | 'out';

const MAX_PHOTOS = 8;
const PHOTO_MAX_BYTES = 20 * 1024 * 1024;

function stockTone(stock: number): 'danger' | 'warning' | 'success' {
  return stock === 0 ? 'danger' : stock <= 10 ? 'warning' : 'success';
}
function stockFillColor(stock: number): string {
  return stock === 0 ? colors.danger : stock <= 10 ? colors.warning : colors.success;
}

export default function InventoryScreen() {
  return (
    <RouteGuard path="/inventory">
      <InventoryBody />
    </RouteGuard>
  );
}

function InventoryBody() {
  const { state, adjustStock, toast, reloadProducts, getStock } = useApp();
  const { currentSupplier } = useAuth();
  const { cashier } = useCashier();
  const { products, loading } = state;
  const bottom = useBottomSpacing();

  const { ids: myIds, scoped: myScoped, claimed, refresh: refreshClaims } = useMyProductIds();

  // A cashier without 'inventory_edit' can SEE this screen (RouteGuard admits
  // 'inventory') but every write below 403s server-side without this
  // privilege (requireProductOwner / requireClaimOwner default to it) — hide
  // the controls rather than let staff tap something that silently fails.
  const canEdit = !cashier || cashier.privileges.includes('inventory_edit');

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingClaim, setEditingClaim] = useState<ClaimRecord | null>(null);
  const [form, setForm] = useState<ProductFormShape>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);

  const [restockFor, setRestockFor] = useState<number | null>(null);
  const [restockQtyInput, setRestockQtyInput] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<{ id: number; name: string; isClaim: boolean } | null>(null);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [scanTarget, setScanTarget] = useState<'lookup' | 'form' | null>(null);

  /* ── Scoped list ─────────────────────────────────────────────────── */
  const myProducts = useMemo(
    () => (myScoped ? products.filter(p => myIds.has(p.id)) : products),
    [products, myIds, myScoped],
  );

  // A claimed product's real price/stock are THIS store's own claim record —
  // the catalog only holds the wholesaler's numbers.
  const effectiveStock = useCallback((id: number) => claimed.get(id)?.stockQty ?? getStock(id), [claimed, getStock]);
  const effectivePrice = useCallback((p: Product) => claimed.get(p.id)?.customPrice ?? p.price, [claimed]);

  const items = useMemo(() => {
    return myProducts
      .map(p => ({ product: p, price: effectivePrice(p), stock: effectiveStock(p.id), isClaimed: claimed.has(p.id) }))
      .filter(it => (filter === 'low' ? it.stock > 0 && it.stock <= 10 : filter === 'out' ? it.stock === 0 : true))
      .filter(it => {
        if (!search.trim()) return true;
        const q = search.trim().toLowerCase();
        return it.product.name.toLowerCase().includes(q)
          || it.product.sku.toLowerCase().includes(q)
          || (it.product.barcode ?? '').toLowerCase().includes(q);
      });
  }, [myProducts, effectivePrice, effectiveStock, claimed, filter, search]);

  const totalUnits = useMemo(() => myProducts.reduce((n, p) => n + effectiveStock(p.id), 0), [myProducts, effectiveStock]);
  const lowStockCount = useMemo(
    () => myProducts.filter(p => { const s = effectiveStock(p.id); return s > 0 && s <= 10; }).length,
    [myProducts, effectiveStock],
  );
  const outOfStockCount = useMemo(() => myProducts.filter(p => effectiveStock(p.id) === 0).length, [myProducts, effectiveStock]);
  const totalValue = useMemo(
    () => myProducts.reduce((n, p) => n + effectivePrice(p) * effectiveStock(p.id), 0),
    [myProducts, effectivePrice, effectiveStock],
  );

  const formMargin = useMemo(() => {
    const price = parseFloat(form.price) || 0;
    const cost = parseFloat(form.cost) || 0;
    if (!form.cost || price <= 0) return null;
    const profit = price - cost;
    return { profit, pct: Math.round((profit / price) * 100) };
  }, [form.price, form.cost]);

  /* ── Open add / edit ─────────────────────────────────────────────── */
  const openAdd = () => { setEditingId(null); setEditingClaim(null); setForm(emptyForm); setShowForm(true); };

  function openEditFor(p: Product) {
    const claim = claimed.get(p.id) ?? null;
    const ov = (claim?.overrides ?? {}) as Partial<Record<string, unknown>>;
    const strOv = (key: string): string | null => {
      const v = ov[key];
      return v === null || v === undefined ? null : String(v);
    };
    const arrOv = (key: string): string[] | null => {
      const v = ov[key];
      if (v === null || v === undefined) return null;
      return Array.isArray(v) ? v.map(String) : [];
    };
    const numOv = (key: string): number | null => {
      const v = ov[key];
      return v === null || v === undefined ? null : Number(v);
    };

    const photos = arrOv('imageUrls')
      ?? (strOv('imageUrl') ? [strOv('imageUrl') as string] : null)
      ?? (p.imageUrls?.length ? p.imageUrls : (p.imageUrl ? [p.imageUrl] : []));
    const cost = numOv('cost') ?? p.cost ?? 0;

    setEditingId(p.id);
    setEditingClaim(claim);
    setForm({
      name: strOv('name') ?? p.name,
      price: String(claim ? claim.customPrice : p.price),
      originalPrice: String(numOv('originalPrice') ?? p.originalPrice ?? p.price),
      cost: cost ? String(cost) : '',
      category: strOv('category') ?? p.category,
      subCategory: p.subCategory ?? '',
      brand: p.brand ?? '',
      tags: Array.isArray(p.tags) ? p.tags.join(', ') : '',
      stock: String(claim ? claim.stockQty : getStock(p.id)),
      sku: strOv('sku') ?? p.sku,
      description: strOv('description') ?? p.description,
      barcode: p.barcode ?? '',
      imageUrls: photos,
      taxMode: p.taxMode ?? 'none',
      feeAbsorbedByStore: Boolean(p.feeAbsorbedByStore),
      priceTiers: tiersToForm(p.priceTiers),
    });
    setShowForm(true);
  }

  const openEdit = (productId: number) => {
    const p = products.find(x => x.id === productId);
    if (p) openEditFor(p);
  };

  /* ── Barcode lookup (top bar) ────────────────────────────────────── */
  const handleBarcodeLookup = useCallback(async (codeRaw: string) => {
    const code = codeRaw.trim();
    if (!code) return;
    setLookingUp(true);
    try {
      const res = await fetch(`/api/products?barcode=${encodeURIComponent(code)}`);
      const p = res.ok && res.status !== 404 ? await res.json() as Product | null : null;
      if (p && p.id) {
        toast(`Found: ${p.name}`, 'success');
        openEditFor(p);
      } else {
        toast('No product with that barcode — create one', 'default');
        setEditingId(null); setEditingClaim(null);
        setForm({ ...emptyForm, barcode: code });
        setShowForm(true);
      }
    } catch {
      toast('Lookup failed — check your connection', 'error');
    }
    setLookingUp(false);
    setBarcodeInput('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast, claimed, getStock]);

  /* ── Photos ──────────────────────────────────────────────────────── */
  async function uploadPhoto(uri: string, mimeType?: string | null): Promise<string | null> {
    try {
      const sb = getSupabase();
      const ext = (uri.split('.').pop() ?? 'jpg').split('?')[0];
      const path = `products/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const response = await fetch(uri);
      const blob = await response.blob();
      const { error } = await sb.storage.from('product-images').upload(path, blob, {
        upsert: false, contentType: mimeType ?? 'image/jpeg',
      });
      if (error) { toast(`Upload failed: ${error.message}`, 'error'); return null; }
      const { data } = sb.storage.from('product-images').getPublicUrl(path);
      return data.publicUrl;
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Upload failed', 'error');
      return null;
    }
  }

  async function addPhotosFromLibrary() {
    const remaining = MAX_PHOTOS - form.imageUrls.length;
    if (remaining <= 0) { toast(`Maximum ${MAX_PHOTOS} photos allowed`, 'warning'); return; }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { toast('Photo library access is needed', 'error'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], quality: 0.85, allowsMultipleSelection: true, selectionLimit: remaining,
    });
    if (result.canceled || !result.assets?.length) return;
    setUploadingPhotos(true);
    const urls: string[] = [];
    for (const asset of result.assets.slice(0, remaining)) {
      if (asset.fileSize && asset.fileSize > PHOTO_MAX_BYTES) { toast('Each photo must be under 20 MB', 'error'); continue; }
      const url = await uploadPhoto(asset.uri, asset.mimeType);
      if (url) urls.push(url);
    }
    if (urls.length) setForm(f => ({ ...f, imageUrls: [...f.imageUrls, ...urls] }));
    setUploadingPhotos(false);
  }

  async function addPhotoFromCamera() {
    const remaining = MAX_PHOTOS - form.imageUrls.length;
    if (remaining <= 0) { toast(`Maximum ${MAX_PHOTOS} photos allowed`, 'warning'); return; }
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) { toast('Camera access is needed', 'error'); return; }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    if (asset.fileSize && asset.fileSize > PHOTO_MAX_BYTES) { toast('Photo must be under 20 MB', 'error'); return; }
    setUploadingPhotos(true);
    const url = await uploadPhoto(asset.uri, asset.mimeType);
    setUploadingPhotos(false);
    if (url) setForm(f => ({ ...f, imageUrls: [...f.imageUrls, url] }));
  }

  function removePhoto(idx: number) {
    setForm(f => ({ ...f, imageUrls: f.imageUrls.filter((_, i) => i !== idx) }));
  }

  /* ── Save ────────────────────────────────────────────────────────── */
  async function handleSave() {
    if (!form.name.trim() || !form.price) { toast('Name and price required', 'error'); return; }
    setSaving(true);

    // A CLAIMED product: every detail is this store's own to change, but the
    // edit is saved as a per-store OVERRIDE on the claim — the shared catalog
    // row (and every other store selling it) is never touched.
    if (editingId && editingClaim) {
      const res = await fetch(`/api/business-products/${editingClaim.bpId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({
          customPrice: form.price,
          stockQty: form.stock,
          name: form.name.trim(),
          description: form.description.trim(),
          category: form.category,
          sku: form.sku.trim(),
          originalPrice: form.originalPrice || form.price,
          cost: form.cost || '0',
          imageUrl: form.imageUrls[0] ?? null,
          imageUrls: form.imageUrls,
        }),
      });
      setSaving(false);
      if (res.ok) {
        toast('Listing updated ✓', 'success');
        setShowForm(false);
        refreshClaims();
        await reloadProducts();
      } else {
        const err = await res.json().catch(() => null);
        toast(err?.error ?? 'Save failed', 'error');
      }
      return;
    }

    const body = {
      name: form.name.trim(), price: form.price,
      originalPrice: form.originalPrice || form.price,
      cost: form.cost || '0',
      category: form.category, stock: form.stock,
      subCategory: form.subCategory || null,
      brand: form.brand.trim() || null,
      tags: form.tags ? form.tags.split(',').map(t => t.trim()).filter(Boolean) : [],
      sku: form.sku.trim(), description: form.description.trim(),
      supplierId: currentSupplier?.id ?? null,
      barcode: form.barcode.trim() || null,
      imageUrl: form.imageUrls[0] ?? null,
      imageUrls: form.imageUrls,
      taxMode: form.taxMode,
      feeAbsorbedByStore: form.feeAbsorbedByStore,
      priceTiers: formToTiers(form.priceTiers),
    };
    const url = editingId ? `/api/products/${editingId}` : '/api/products';
    const method = editingId ? 'PATCH' : 'POST';
    const res = await fetch(url, {
      method, headers: { 'Content-Type': 'application/json', ...(await authHeaders()) }, body: JSON.stringify(body),
    });
    setSaving(false);
    if (res.ok) {
      toast(editingId ? 'Product updated ✓' : 'Product added ✓', 'success');
      setShowForm(false);
      await reloadProducts();
    } else {
      const err = await res.json().catch(() => null);
      toast(err?.error ?? 'Save failed', 'error');
    }
  }

  /* ── Delete ──────────────────────────────────────────────────────── */
  function handleDelete(productId: number, name: string) {
    setConfirmDelete({ id: productId, name, isClaim: claimed.has(productId) });
  }

  async function doDelete() {
    if (!confirmDelete) return;
    const { id: productId, isClaim } = confirmDelete;
    const claim = claimed.get(productId);
    setConfirmDelete(null);
    setDeletingId(productId);
    const res = isClaim && claim
      ? await fetch(`/api/business-products/${claim.bpId}`, { method: 'DELETE', headers: await authHeaders() })
      : await fetch(`/api/products/${productId}`, { method: 'DELETE', headers: await authHeaders() });
    setDeletingId(null);
    if (res.ok) {
      toast(isClaim ? 'Removed from your store' : 'Product deleted', 'default');
      if (isClaim) refreshClaims();
      await reloadProducts();
    } else {
      const err = await res.json().catch(() => null);
      toast(err?.error ?? 'Delete failed', 'error');
    }
  }

  /* ── Quick ±1 / bulk restock ─────────────────────────────────────── */
  async function quickAdjust(productId: number, delta: number) {
    const claim = claimed.get(productId);
    if (claim) {
      const nextQty = Math.max(0, claim.stockQty + delta);
      const res = await fetch(`/api/business-products/${claim.bpId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ stockQty: nextQty }),
      });
      if (res.ok) { refreshClaims(); await reloadProducts(); } else toast('Stock update failed', 'error');
      return;
    }
    adjustStock(productId, delta);
  }

  function handleRestock(productId: number) {
    setRestockQtyInput('');
    setRestockFor(productId);
  }

  async function doRestock() {
    if (restockFor == null) return;
    const productId = restockFor;
    const qty = parseInt(restockQtyInput, 10);
    if (!Number.isFinite(qty) || qty <= 0) { toast('Enter a quantity greater than 0', 'error'); return; }
    setRestockFor(null);

    const claim = claimed.get(productId);
    if (claim) {
      const res = await fetch(`/api/business-products/${claim.bpId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ stockQty: claim.stockQty + qty }),
      });
      if (res.ok) { toast(`Restocked ${qty} units ✓`, 'success'); refreshClaims(); await reloadProducts(); }
      else toast('Restock failed', 'error');
      return;
    }
    adjustStock(productId, qty);
    toast(`Restocked ${qty} units ✓`, 'success');
  }

  const restockTarget = restockFor != null ? products.find(p => p.id === restockFor) : null;

  const renderItem = useCallback(({ item }: { item: typeof items[number] }) => (
    <InventoryRow
      product={item.product}
      price={item.price}
      stock={item.stock}
      maxStock={item.product.stock || 100}
      isClaimed={item.isClaimed}
      canEdit={canEdit}
      deleting={deletingId === item.product.id}
      onMinus={() => quickAdjust(item.product.id, -1)}
      onPlus={() => quickAdjust(item.product.id, 1)}
      onRestock={() => handleRestock(item.product.id)}
      onEdit={() => openEdit(item.product.id)}
      onDelete={() => handleDelete(item.product.id, item.product.name)}
    />
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [canEdit, deletingId, claimed]);

  return (
    <>
      <Screen>
        <AppHeader
          title="Inventory"
          actions={canEdit ? <HeaderAction icon="plus" label="Add product" onPress={openAdd} /> : undefined}
        />

        {loading && myProducts.length === 0 ? (
          <View style={styles.skeletonList}>
            {Array.from({ length: 5 }).map((_, i) => (
              <View key={i} style={styles.skeletonRow}>
                <Skeleton width={52} height={52} radius={radius.sm} />
                <View style={styles.skeletonBody}>
                  <Skeleton height={13} width="60%" />
                  <Skeleton height={11} width="30%" />
                  <Skeleton height={6} />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <FlashList
            data={items}
            keyExtractor={it => String(it.product.id)}
            renderItem={renderItem}
            extraData={renderItem}
            ListHeaderComponent={
              <InventoryHeader
                canEdit={canEdit}
                barcodeInput={barcodeInput}
                onBarcodeInput={setBarcodeInput}
                lookingUp={lookingUp}
                onLookup={() => handleBarcodeLookup(barcodeInput)}
                onScan={() => setScanTarget('lookup')}
                totalUnits={totalUnits}
                lowStock={lowStockCount}
                outOfStock={outOfStockCount}
                totalValue={totalValue}
                search={search}
                onSearch={setSearch}
                filter={filter}
                onFilter={setFilter}
              />
            }
            ListEmptyComponent={
              <EmptyState
                emoji="📦"
                title="No items found"
                message={search.trim() || filter !== 'all' ? 'Try a different search or filter.' : 'Add your first product to get started.'}
                actionLabel={canEdit ? 'Add your first product' : undefined}
                onAction={canEdit ? openAdd : undefined}
              />
            }
            contentContainerStyle={{ paddingHorizontal: layout.screenPadding, paddingBottom: bottom }}
          />
        )}
      </Screen>

      {/* ── Add / Edit product ─────────────────────────────────────── */}
      <Sheet
        visible={showForm}
        onClose={() => !saving && setShowForm(false)}
        title={editingClaim ? '✏️ Edit Your Listing' : editingId ? '✏️ Edit Product' : '➕ Add Product'}
        footer={
          <Button
            title={saving ? 'Saving…' : editingClaim ? 'Update Listing' : editingId ? 'Update Product' : 'Add Product'}
            full size="lg" loading={saving} onPress={handleSave}
          />
        }
      >
        {editingClaim ? (
          <View style={styles.claimNotice}>
            <Text variant="bodySm">
              This is <Text variant="bodySm" weight="bold">your listing</Text> — the photos, name, price and every
              detail below are yours to change, and only your store sees them. Reviews stay shared with every store
              selling this product. Use Delete to remove it from your store.
            </Text>
          </View>
        ) : null}

        {/* Photos */}
        <View>
          <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>📷 Product Photos</Text>
          {form.imageUrls.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoRow}>
              {form.imageUrls.map((url, i) => (
                <View key={url} style={styles.photoThumb}>
                  <Image source={{ uri: url }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
                  {i === 0 ? (
                    <View style={styles.photoCoverBadge}><Text variant="caption" weight="bold" tone="onPrimary">Cover</Text></View>
                  ) : null}
                  <Pressable accessibilityRole="button" accessibilityLabel="Remove photo" onPress={() => removePhoto(i)} style={styles.photoRemove}>
                    <Icon name="close" size={14} color={colors.onPrimary} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : null}
          {form.imageUrls.length < MAX_PHOTOS ? (
            <View style={styles.photoActions}>
              <Button
                title="📷 Take Photo" variant="outline" size="sm" style={styles.photoActionBtn}
                disabled={uploadingPhotos} loading={uploadingPhotos} onPress={addPhotoFromCamera}
              />
              <Button
                title={`Gallery (${form.imageUrls.length}/${MAX_PHOTOS})`} variant="outline" size="sm" style={styles.photoActionBtn}
                disabled={uploadingPhotos} loading={uploadingPhotos} onPress={addPhotosFromLibrary}
              />
            </View>
          ) : null}
        </View>

        <Input label="Product Name *" placeholder="e.g. iPhone 15 Pro" value={form.name} onChangeText={v => setForm(f => ({ ...f, name: v }))} />

        <View style={styles.row2}>
          <Input
            label={editingClaim ? 'Your Price ($) *' : 'Sale Price ($) *'} placeholder="0.00" keyboardType="decimal-pad"
            value={form.price} onChangeText={v => setForm(f => ({ ...f, price: v }))} containerStyle={styles.rowField}
          />
          <Input
            label="Original Price ($)" placeholder="0.00" keyboardType="decimal-pad"
            value={form.originalPrice} onChangeText={v => setForm(f => ({ ...f, originalPrice: v }))} containerStyle={styles.rowField}
          />
        </View>

        <View style={styles.row2}>
          <Input
            label="Cost ($)" placeholder="0.00" keyboardType="decimal-pad"
            value={form.cost} onChangeText={v => setForm(f => ({ ...f, cost: v }))} containerStyle={styles.rowField}
          />
          <View style={styles.rowField}>
            <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>Profit Margin</Text>
            <View style={styles.marginBox}>
              <Text variant="bodySm" weight="bold" tone={formMargin == null ? 'muted' : formMargin.profit >= 0 ? 'success' : 'danger'}>
                {formMargin == null ? '— enter a cost' : `${formatPrice(formMargin.profit)} (${formMargin.pct}%)`}
              </Text>
            </View>
          </View>
        </View>

        <View>
          <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>Category *</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            {CATEGORIES.map(c => (
              <Chip
                key={c.id} label={`${c.icon} ${c.name}`} active={form.category === c.id}
                onPress={() => setForm(f => ({ ...f, category: c.id, subCategory: '' }))}
              />
            ))}
          </ScrollView>
        </View>

        {(SUBCATEGORIES[form.category] ?? []).length > 0 ? (
          <View>
            <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>Subcategory</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
              <Chip label="None" active={!form.subCategory} onPress={() => setForm(f => ({ ...f, subCategory: '' }))} />
              {(SUBCATEGORIES[form.category] ?? []).map(s => (
                <Chip
                  key={s.id} label={`${s.icon} ${s.name}`} active={form.subCategory === s.id}
                  onPress={() => setForm(f => ({ ...f, subCategory: s.id }))}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.row2}>
          <Input
            label="Stock Qty" placeholder="0" keyboardType="number-pad"
            value={form.stock} onChangeText={v => setForm(f => ({ ...f, stock: v }))} containerStyle={styles.rowField}
          />
          <Input
            label="Brand" placeholder="Apple, Samsung…"
            value={form.brand} onChangeText={v => setForm(f => ({ ...f, brand: v }))} containerStyle={styles.rowField}
          />
        </View>

        <Input label="Tags (comma-separated)" placeholder="Wireless, USB-C, 5G" value={form.tags} onChangeText={v => setForm(f => ({ ...f, tags: v }))} />
        <Input label="SKU" placeholder="e.g. PRD-001" value={form.sku} onChangeText={v => setForm(f => ({ ...f, sku: v }))} />

        {!editingClaim ? (
          <>
            <View>
              <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>VAT / Tax (5%)</Text>
              <View style={styles.taxRow}>
                {([
                  { value: 'none', label: 'No Tax' },
                  { value: 'included', label: 'Tax Included' },
                  { value: 'excluded', label: 'Tax Excluded' },
                ] as const).map(opt => (
                  <Pressable
                    key={opt.value}
                    onPress={() => setForm(f => ({ ...f, taxMode: opt.value }))}
                    style={[styles.taxOption, form.taxMode === opt.value && styles.taxOptionActive]}
                  >
                    <Text variant="caption" weight="semibold" tone={form.taxMode === opt.value ? 'primary' : 'default'} align="center">
                      {opt.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <Pressable
              onPress={() => setForm(f => ({ ...f, feeAbsorbedByStore: !f.feeAbsorbedByStore }))}
              style={[styles.feeRow, form.feeAbsorbedByStore && styles.feeRowActive]}
            >
              <View style={[styles.checkbox, form.feeAbsorbedByStore && styles.checkboxActive]}>
                {form.feeAbsorbedByStore ? <Icon name="check" size={13} color={colors.onPrimary} /> : null}
              </View>
              <View style={styles.feeText}>
                <Text variant="bodySm" weight="semibold">Transaction fee on us</Text>
                <Text variant="caption" tone="muted">
                  {form.feeAbsorbedByStore
                    ? 'You pay the 3% — the buyer pays exactly your listed price.'
                    : 'The buyer pays 3% on top at checkout (online payments only).'}
                </Text>
              </View>
            </Pressable>

            <View>
              <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>Bulk pricing (optional)</Text>
              <Text variant="caption" tone="muted" style={styles.tierHint}>
                Cheaper per-unit price at higher quantities. Leave "To" empty for "and above".
              </Text>
              {form.priceTiers.map((t, i) => (
                <View key={i} style={styles.tierRow}>
                  <Input
                    placeholder="From" keyboardType="number-pad" value={t.minQty} containerStyle={styles.tierField}
                    onChangeText={v => setForm(f => ({ ...f, priceTiers: f.priceTiers.map((row, j) => j === i ? { ...row, minQty: v } : row) }))}
                  />
                  <Input
                    placeholder="To (∞)" keyboardType="number-pad" value={t.maxQty} containerStyle={styles.tierField}
                    onChangeText={v => setForm(f => ({ ...f, priceTiers: f.priceTiers.map((row, j) => j === i ? { ...row, maxQty: v } : row) }))}
                  />
                  <Input
                    placeholder="Price" keyboardType="decimal-pad" value={t.price} containerStyle={styles.tierField}
                    onChangeText={v => setForm(f => ({ ...f, priceTiers: f.priceTiers.map((row, j) => j === i ? { ...row, price: v } : row) }))}
                  />
                  <Pressable
                    accessibilityRole="button" accessibilityLabel="Remove this tier" hitSlop={8}
                    onPress={() => setForm(f => ({ ...f, priceTiers: f.priceTiers.filter((_, j) => j !== i) }))}
                    style={styles.tierRemove}
                  >
                    <Icon name="trash" size={16} color={colors.danger} />
                  </Pressable>
                </View>
              ))}
              <Button
                title="+ Add tier" variant="outline" size="sm"
                onPress={() => setForm(f => ({ ...f, priceTiers: [...f.priceTiers, { minQty: '', maxQty: '', price: '' }] }))}
              />
            </View>

            <Input
              label="Barcode" placeholder="EAN-13, UPC-A, Code-128…" value={form.barcode}
              onChangeText={v => setForm(f => ({ ...f, barcode: v }))}
              right={
                <Pressable accessibilityRole="button" accessibilityLabel="Scan the barcode with the camera" onPress={() => setScanTarget('form')} hitSlop={6}>
                  <Icon name="camera" size={20} color={colors.textMuted} />
                </Pressable>
              }
            />
          </>
        ) : (
          <Text variant="caption" tone="muted">Barcode and reviews stay shared with the catalog — they identify the product itself.</Text>
        )}

        <Input
          label="Description" placeholder="Product details…" value={form.description}
          onChangeText={v => setForm(f => ({ ...f, description: v }))}
          multiline numberOfLines={3} style={styles.textarea}
        />
      </Sheet>

      {/* ── Bulk restock ────────────────────────────────────────────── */}
      <Sheet
        visible={restockFor !== null}
        onClose={() => setRestockFor(null)}
        title={`↑ Restock ${restockTarget?.name ?? 'product'}`}
        footer={<Button title="Add to stock" full size="lg" onPress={doRestock} />}
      >
        <Input
          label="Quantity to add" placeholder="e.g. 50" keyboardType="number-pad" autoFocus
          value={restockQtyInput} onChangeText={setRestockQtyInput} onSubmitEditing={doRestock}
        />
      </Sheet>

      {/* ── Delete / unclaim confirm ────────────────────────────────── */}
      <Sheet
        visible={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title={confirmDelete?.isClaim ? '🔗 Remove from your store' : '🗑️ Delete product'}
        footer={
          <View style={styles.confirmFooter}>
            <Button title="Cancel" variant="outline" style={styles.confirmBtn} onPress={() => setConfirmDelete(null)} />
            <Button title={confirmDelete?.isClaim ? 'Remove' : 'Delete'} variant="danger" style={styles.confirmBtn} onPress={doDelete} />
          </View>
        }
      >
        <Text variant="bodySm">
          {confirmDelete?.isClaim
            ? <>Remove <Text variant="bodySm" weight="bold">{confirmDelete.name}</Text> from your store? Other stores that claimed it are unaffected.</>
            : <>Delete <Text variant="bodySm" weight="bold">{confirmDelete?.name}</Text>? This cannot be undone.</>}
        </Text>
      </Sheet>

      <BarcodeScannerSheet
        visible={scanTarget !== null}
        onClose={() => setScanTarget(null)}
        onDetected={code => {
          if (scanTarget === 'lookup') handleBarcodeLookup(code);
          else if (scanTarget === 'form') setForm(f => ({ ...f, barcode: code }));
        }}
        title={scanTarget === 'form' ? 'Scan product barcode' : 'Scan to find product'}
        allowAnyFormat={scanTarget === 'form'}
      />
    </>
  );
}

/* ── List header: barcode lookup + stats + search/filter ────────────── */

interface InventoryHeaderProps {
  canEdit: boolean;
  barcodeInput: string;
  onBarcodeInput: (v: string) => void;
  lookingUp: boolean;
  onLookup: () => void;
  onScan: () => void;
  totalUnits: number;
  lowStock: number;
  outOfStock: number;
  totalValue: number;
  search: string;
  onSearch: (v: string) => void;
  filter: StockFilter;
  onFilter: (v: StockFilter) => void;
}

const InventoryHeader = React.memo(function InventoryHeader({
  canEdit, barcodeInput, onBarcodeInput, lookingUp, onLookup, onScan,
  totalUnits, lowStock, outOfStock, totalValue, search, onSearch, filter, onFilter,
}: InventoryHeaderProps) {
  return (
    <View style={styles.header}>
      {!canEdit ? (
        <View style={styles.viewOnlyNote}>
          <Text variant="caption" tone="muted">👁️ View only — ask an owner to grant "Edit Inventory" to make changes.</Text>
        </View>
      ) : null}

      <View style={styles.lookupRow}>
        <Input
          placeholder="Scan or type barcode to find / edit…" value={barcodeInput} onChangeText={onBarcodeInput}
          editable={!lookingUp} onSubmitEditing={onLookup} containerStyle={styles.lookupField}
          left={<Icon name={lookingUp ? 'refresh' : 'barcode'} size={18} color={colors.textMuted} />}
        />
        <Button title={lookingUp ? '…' : 'Find'} size="sm" variant="secondary" disabled={!barcodeInput.trim() || lookingUp} onPress={onLookup} />
        <Pressable accessibilityRole="button" accessibilityLabel="Scan with camera" onPress={onScan} style={styles.lookupScanBtn}>
          <Icon name="camera" size={20} color={colors.onPrimary} />
        </Pressable>
      </View>

      <View style={styles.statsGrid}>
        <StatTile emoji="📦" value={totalUnits.toLocaleString()} label="Total Units" />
        <StatTile emoji="⚠️" value={String(lowStock)} label="Low Stock" tone="warning" />
        <StatTile emoji="❌" value={String(outOfStock)} label="Out of Stock" tone="danger" />
        <StatTile emoji="💰" value={`$${Math.round(totalValue / 1000)}k`} label="Total Value" tone="success" />
      </View>

      <Input
        placeholder="Search by name, SKU or barcode…" value={search} onChangeText={onSearch}
        left={<Icon name="search" size={18} color={colors.textMuted} />}
      />
      <View style={styles.filterRow}>
        <Chip label="All" active={filter === 'all'} onPress={() => onFilter('all')} />
        <Chip label="Low Stock" active={filter === 'low'} onPress={() => onFilter('low')} />
        <Chip label="Out of Stock" active={filter === 'out'} onPress={() => onFilter('out')} />
      </View>
    </View>
  );
});

function StatTile({ emoji, value, label, tone }: { emoji: string; value: string; label: string; tone?: 'warning' | 'danger' | 'success' }) {
  return (
    <View style={styles.statTile}>
      <Text style={styles.statEmoji}>{emoji}</Text>
      <Text variant="subheading" tone={tone ?? 'default'}>{value}</Text>
      <Text variant="caption" tone="muted">{label}</Text>
    </View>
  );
}

/* ── Row ──────────────────────────────────────────────────────────── */

interface InventoryRowProps {
  product: Product;
  price: number;
  stock: number;
  maxStock: number;
  isClaimed: boolean;
  canEdit: boolean;
  deleting: boolean;
  onMinus: () => void;
  onPlus: () => void;
  onRestock: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

const InventoryRow = React.memo(function InventoryRow({
  product, price, stock, maxStock, isClaimed, canEdit, deleting,
  onMinus, onPlus, onRestock, onEdit, onDelete,
}: InventoryRowProps) {
  const [failed, setFailed] = useState(false);
  const raw = product.imageUrls?.length ? product.imageUrls[0] : product.imageUrl;
  const photo = raw ? (reliableImageSrc(raw) ?? raw) : null;
  const tint = hexToRgba(getCategoryColor(product.category), 0.12);
  const pct = Math.min(100, Math.round((stock / Math.max(maxStock, 1)) * 100));

  return (
    <View style={styles.row}>
      <View style={styles.rowTop}>
        <View style={[styles.rowThumb, { backgroundColor: tint }]}>
          {photo && !failed ? (
            <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" onError={() => setFailed(true)} />
          ) : (
            <Text style={styles.rowThumbEmoji}>📦</Text>
          )}
        </View>

        <View style={styles.rowInfo}>
          <View style={styles.rowNameLine}>
            <Text variant="bodySm" weight="semibold" numberOfLines={2} style={styles.rowName}>{product.name}</Text>
            {isClaimed ? (
              <View style={styles.claimedBadge}><Text variant="caption" tone="primary" weight="semibold">🔗 Claimed</Text></View>
            ) : null}
          </View>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {product.sku} · {formatPrice(price)}{product.barcode ? ` · 🔖 ${product.barcode}` : ''}
          </Text>
          <View style={styles.stockBarWrap}>
            <View style={styles.stockBar}>
              <View style={[styles.stockBarFill, { width: `${pct}%`, backgroundColor: stockFillColor(stock) }]} />
            </View>
            <Text variant="caption" weight="bold" tone={stockTone(stock)}>
              {stock === 0 ? '❌ Out' : stock <= 10 ? `⚠️ ${stock}` : `${stock} units`}
            </Text>
          </View>
        </View>
      </View>

      {canEdit ? (
        <>
          <View style={styles.rowActions}>
            <Button title="−1" variant="outline" size="sm" style={styles.rowActionBtn} disabled={stock <= 0} onPress={onMinus} />
            <Button title="↑ Restock" variant="outline" size="sm" style={styles.rowActionBtn} onPress={onRestock} />
            <Button title="+1" variant="outline" size="sm" style={styles.rowActionBtn} onPress={onPlus} />
          </View>
          <View style={styles.rowActions}>
            <Button title="✏️ Edit" variant="outline" size="sm" style={styles.rowActionBtn} onPress={onEdit} />
            <Button
              title={deleting ? '…' : isClaimed ? '🔗 Remove' : '🗑️ Delete'}
              variant="danger" size="sm" style={styles.rowActionBtn} disabled={deleting}
              onPress={onDelete}
            />
          </View>
        </>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  header: { gap: space[3], paddingTop: space[3], paddingBottom: space[2] },
  viewOnlyNote: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.sm,
    padding: space[2],
  },

  lookupRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  lookupField: { flex: 1 },
  lookupScanBtn: {
    width: layout.touchTarget, height: layout.touchTarget, borderRadius: radius.sm,
    backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
  },

  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  statTile: {
    flexBasis: '47%', flexGrow: 1,
    backgroundColor: colors.surface, borderRadius: radius.md, padding: space[3],
    alignItems: 'center', gap: 2, ...shadow.sm,
  },
  statEmoji: { fontSize: 22 },

  filterRow: { flexDirection: 'row', gap: space[2] },

  skeletonList: { padding: layout.screenPadding, gap: space[3] },
  skeletonRow: { flexDirection: 'row', gap: space[3] },
  skeletonBody: { flex: 1, gap: space[2], justifyContent: 'center' },

  row: {
    backgroundColor: colors.surface, borderRadius: radius.md, padding: space[3],
    marginBottom: space[3], gap: space[2], ...shadow.sm,
  },
  rowTop: { flexDirection: 'row', gap: space[3] },
  rowThumb: { width: 56, height: 56, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rowThumbEmoji: { fontSize: 24 },
  rowInfo: { flex: 1, minWidth: 0, gap: 3 },
  rowNameLine: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  rowName: { flexShrink: 1 },
  claimedBadge: { backgroundColor: colors.primaryLight, borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 1 },

  stockBarWrap: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: 2 },
  stockBar: { flex: 1, height: 6, borderRadius: radius.pill, backgroundColor: colors.borderLight, overflow: 'hidden' },
  stockBarFill: { height: '100%', borderRadius: radius.pill },

  rowActions: { flexDirection: 'row', gap: space[2] },
  rowActionBtn: { flex: 1 },

  claimNotice: { backgroundColor: colors.primaryLight, borderRadius: radius.md, padding: space[3] },

  fieldLabel: { marginBottom: space[1], marginLeft: 2 },
  row2: { flexDirection: 'row', gap: space[2] },
  rowField: { flex: 1 },
  marginBox: {
    minHeight: layout.touchTarget, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.border,
    paddingHorizontal: space[3], justifyContent: 'center', backgroundColor: colors.surfaceAlt,
  },

  chipsRow: { gap: space[2] },

  taxRow: { flexDirection: 'row', gap: space[2] },
  taxOption: {
    flex: 1, paddingVertical: space[2], borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.border,
    alignItems: 'center', backgroundColor: colors.surface,
  },
  taxOptionActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },

  feeRow: {
    flexDirection: 'row', gap: space[3], alignItems: 'flex-start', padding: space[3],
    borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface,
  },
  feeRowActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  checkbox: {
    width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center', marginTop: 1,
  },
  checkboxActive: { borderColor: colors.primary, backgroundColor: colors.primary },
  feeText: { flex: 1, gap: 2 },

  tierHint: { marginBottom: space[2] },
  tierRow: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start', marginBottom: space[2] },
  tierField: { flex: 1 },
  tierRemove: { height: layout.touchTarget, justifyContent: 'center', paddingHorizontal: space[1] },

  textarea: { minHeight: 80, textAlignVertical: 'top', paddingTop: space[3] },

  photoRow: { gap: space[2], paddingBottom: space[1] },
  photoThumb: { width: 88, height: 88, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  photoCoverBadge: {
    position: 'absolute', left: 4, bottom: 4, backgroundColor: colors.overlay,
    borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 1,
  },
  photoRemove: {
    position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11,
    backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center',
  },
  photoActions: { flexDirection: 'row', gap: space[2], marginTop: space[2] },
  photoActionBtn: { flex: 1 },

  confirmFooter: { flexDirection: 'row', gap: space[2] },
  confirmBtn: { flex: 1 },
});
