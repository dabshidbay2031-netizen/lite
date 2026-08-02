/**
 * Storefront — one store's identity and its whole catalog.
 *
 * PORT OF: views/SupplierProfileView.tsx
 *
 * Three deliberate departures from the web view, all platform-driven:
 *
 *  • The web embeds a Leaflet map (`<StoreMap>`). No map SDK ships in this app,
 *    so the location block is an address line plus a "Get directions" button
 *    that hands the coordinates to whichever maps app the phone actually has.
 *    That is what a shopper standing on the street wants anyway — a route, not
 *    a tile they have to pinch.
 *  • The web pages the grid with `useIncrementalList` + an IntersectionObserver
 *    sentinel to keep the DOM small. FlashList recycles cells, so the filtered
 *    list is handed over whole.
 *  • The bulk-order modal's `<select>` per row has no React Native equivalent.
 *    The sheet switches into a searchable product picker instead of nesting a
 *    second modal, which on Android is where stacked modals misbehave.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { AppHeader } from '@/components/AppHeader';
import { CategoryChips, SubCategoryChips } from '@/components/browse/FilterBar';
import {
  GRID_COLUMNS, GridCell, ProductGridSkeleton, SectionHeader, gridContentPadding,
} from '@/components/browse/grid';
import { storePropsFor, useStoreMeta } from '@/components/browse/useStoreMeta';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { authHeaders } from '@/lib/clientAuth';
import { CATEGORIES, getCategoryById, getCategoryColor, getSubcategories, hexToRgba } from '@/lib/data';
import { districtFor } from '@/lib/districts';
import { resolveListing, type ClaimRow, type Listing } from '@/lib/listings';
import { mapsDirectionsUrl } from '@/lib/maps';
import { shuffleStable, useShuffleSeed } from '@/lib/shuffle';
import type { Product, Supplier } from '@/lib/types';
import {
  Avatar, Button, EmptyState, Icon, Input, ProductCard, QtyStepper, Screen,
  Sheet, Skeleton, Text, useBottomSpacing,
} from '@/ui';
import { colors, formatPrice, layout, radius, shadow, space } from '@/theme';

interface BulkItem { productId: number; qty: number }

export default function StoreScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();

  const { state, addToCart, toggleWishlist, reloadSuppliers, reloadProducts, toast } = useApp();
  const { user, currentSupplier, accountType } = useAuth();
  const { products, suppliers, loading } = state;

  const supplierId = parseInt(id ?? '', 10);
  const supplier = suppliers.find(s => s.id === supplierId);
  const isOwner = currentSupplier?.id === supplierId;
  // MOQ and minimum order are wholesale terms — only a trade buyer sees them.
  const isB2bViewer = accountType === 'business' || accountType === 'supplier';

  const shuffleSeed = useShuffleSeed();
  const meta = useStoreMeta(suppliers);
  const bottom = useBottomSpacing();

  const [query, setQuery] = useState('');
  const [activeCat, setActiveCat] = useState('all');
  const [activeSub, setActiveSub] = useState('all');
  const [refreshing, setRefreshing] = useState(false);

  /* Claim-model stores (a shop sourcing from a wholesaler) own no catalog rows —
     what they sell lives in business_products. Pull those in so the storefront
     shows the shop's actual shelf, at the shop's own price. */
  const [claimed, setClaimed] = useState<Listing[]>([]);
  const [claimedLoaded, setClaimedLoaded] = useState(false);

  useEffect(() => {
    if (!Number.isFinite(supplierId) || supplierId <= 0) { setClaimedLoaded(true); return; }
    let cancelled = false;
    setClaimedLoaded(false);
    fetch(`/api/business-products?supplierId=${supplierId}`)
      .then(r => r.json())
      .then((bp: unknown) => {
        if (cancelled) return;
        if (Array.isArray(bp)) {
          // resolveListing lays this store's overrides (photos, name, price…)
          // over the shared catalog row.
          setClaimed((bp as ClaimRow[])
            .filter(x => x.isActive && x.product)
            .map(resolveListing)
            .filter((p): p is Listing => p !== null));
        }
      })
      .catch(() => { /* the store's own catalog rows still render */ })
      .finally(() => { if (!cancelled) setClaimedLoaded(true); });
    return () => { cancelled = true; };
  }, [supplierId]);

  const storeProducts = useMemo(() => {
    const byId = new Map<number, Product>(
      products.filter(p => p.supplierId === supplierId).map(p => [p.id, p]),
    );
    for (const p of claimed) if (!byId.has(p.id)) byId.set(p.id, p);
    return Array.from(byId.values());
  }, [products, supplierId, claimed]);

  const storeCategories = useMemo(() => {
    const present = new Set(storeProducts.map(p => p.category));
    return CATEGORIES.filter(c => present.has(c.id));
  }, [storeProducts]);

  const storeSubcategories = useMemo(() => {
    if (activeCat === 'all') return [];
    return getSubcategories(activeCat).filter(s =>
      storeProducts.some(p => p.category === activeCat && p.subCategory === s.id));
  }, [activeCat, storeProducts]);

  // A category chip can disappear while it is selected (last unit sold, listing
  // paused). Fall back to All rather than leaving an unexplained empty grid.
  useEffect(() => {
    if (activeCat !== 'all' && !storeCategories.some(c => c.id === activeCat)) {
      setActiveCat('all');
      setActiveSub('all');
    }
  }, [storeCategories, activeCat]);

  const filtered = useMemo(() => {
    // Shuffle first (stable for the session) so a bulk-imported catalog isn't
    // shown in upload order; the filters below preserve that order.
    let list = shuffleStable(storeProducts, shuffleSeed);
    if (activeCat !== 'all') list = list.filter(p => p.category === activeCat);
    if (activeSub !== 'all') list = list.filter(p => p.subCategory === activeSub);
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.brand ?? '').toLowerCase().includes(q) ||
        (p.tags ?? []).some(t => t.toLowerCase().includes(q)));
    }
    return list;
  }, [storeProducts, shuffleSeed, activeCat, activeSub, query]);

  const wishlistSet = useMemo(() => new Set(state.wishlist), [state.wishlist]);
  const inventoryMap = useMemo(
    () => new Map(state.inventory.map(i => [i.id, i.stock])),
    [state.inventory],
  );

  const openProduct = useCallback((pid: number) => router.push(`/product/${pid}`), [router]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([reloadProducts(), reloadSuppliers()]);
    } finally {
      setRefreshing(false);
    }
  }, [reloadProducts, reloadSuppliers]);

  /* ── Message this store ───────────────────────────────────────────── */
  const [opening, setOpening] = useState(false);

  const openChat = async () => {
    if (!user || !supplier?.authUserId) return;
    setOpening(true);
    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ userId1: user.id, userId2: supplier.authUserId }),
      });
      const conv = await res.json();
      if (!res.ok || !conv?.id) throw new Error(conv?.error ?? 'no id');
      router.push(`/chat/${conv.id}`);
    } catch {
      toast("Couldn't open the chat. Check your connection and try again.", 'error');
    } finally {
      setOpening(false);
    }
  };

  /* ── Bulk order ───────────────────────────────────────────────────── */
  const [showBulk, setShowBulk] = useState(false);
  const [bulkItems, setBulkItems] = useState<BulkItem[]>([{ productId: 0, qty: 1 }]);
  const [bulkName, setBulkName] = useState('');
  const [bulkPhone, setBulkPhone] = useState('');
  const [bulkNotes, setBulkNotes] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkSent, setBulkSent] = useState(false);
  /** Index of the row whose product is being chosen, or null for the form. */
  const [pickingRow, setPickingRow] = useState<number | null>(null);
  const [pickQuery, setPickQuery] = useState('');

  const resetBulk = () => {
    setShowBulk(false);
    setBulkSent(false);
    setBulkItems([{ productId: 0, qty: 1 }]);
    setBulkName('');
    setBulkPhone('');
    setBulkNotes('');
    setPickingRow(null);
    setPickQuery('');
  };

  const submitBulk = async () => {
    const valid = bulkItems.filter(r => r.productId > 0 && r.qty > 0);
    if (!bulkName.trim() || valid.length === 0) return;
    setBulkBusy(true);
    try {
      // Pricing, totals and the order id are all computed server-side. A bulk
      // order is an inquiry, so the server deliberately does not touch stock.
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({
          customerName: bulkName.trim(),
          customerPhone: bulkPhone.trim(),
          userId: user?.id ?? null,
          items: valid.map(r => ({ id: r.productId, qty: r.qty })),
          paymentMethod: 'bulk',
          status: 'bulk_pending',
          notes: `Bulk order for ${supplier?.name ?? 'supplier'}. ${bulkNotes.trim()}`,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        toast(err?.error ?? 'Could not submit the bulk order. Please try again.', 'error');
        return;
      }
      setBulkSent(true);
    } catch {
      toast('Network error — the bulk order was not sent.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  /* ── Loading ──────────────────────────────────────────────────────── */
  if (loading && !supplier) {
    return (
      <Screen>
        <AppHeader title="Store" cart />
        <View style={styles.heroSkeleton}>
          <Skeleton width={72} height={72} radius={radius.md} />
          <Skeleton width="55%" height={18} />
          <Skeleton width="35%" height={13} />
        </View>
        <ProductGridSkeleton />
      </Screen>
    );
  }

  if (!supplier) {
    return (
      <Screen>
        <AppHeader title="Store" cart />
        <EmptyState
          emoji="🔍"
          title="Business not found"
          message="It may have closed, or the link is out of date."
          actionLabel="Go to Explore"
          onAction={() => router.replace('/')}
        />
      </Screen>
    );
  }

  const district = districtFor(supplier.latitude, supplier.longitude);
  const hasPin =
    !supplier.onlineOnly &&
    typeof supplier.latitude === 'number' &&
    typeof supplier.longitude === 'number';

  const chosenIds = new Set(bulkItems.map(r => r.productId).filter(Boolean));
  const pickList = storeProducts.filter(p => {
    const q = pickQuery.trim().toLowerCase();
    return !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
  });

  return (
    <Screen>
      <AppHeader title={supplier.name} subtitle={district ?? supplier.location} cart />

      {/* Outside the list rather than in its header: a TextInput inside a
          recycling list loses focus the moment the data behind it changes. */}
      {storeProducts.length > 0 ? (
        <View style={styles.searchWrap}>
          <Input
            placeholder={`Search in ${supplier.name}…`}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            accessibilityLabel={`Search products in ${supplier.name}`}
            left={<Icon name="search" size={18} color={colors.textLight} />}
            right={query ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                hitSlop={10}
                onPress={() => setQuery('')}
              >
                <Icon name="close" size={18} color={colors.textMuted} />
              </Pressable>
            ) : null}
          />
        </View>
      ) : null}

      <FlashList
        data={filtered}
        numColumns={GRID_COLUMNS}
        keyExtractor={keyExtractor}
        contentContainerStyle={{ ...gridContentPadding, paddingBottom: bottom }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ListHeaderComponent={
          <StoreHeader
            supplier={supplier}
            district={district}
            hasPin={hasPin}
            productCount={storeProducts.length}
            shownCount={filtered.length}
            categories={storeCategories}
            activeCat={activeCat}
            onCat={id2 => { setActiveCat(id2); setActiveSub('all'); }}
            subs={storeSubcategories}
            activeSub={activeSub}
            onSub={setActiveSub}
            isOwner={isOwner}
            canChat={!!user}
            chatBusy={opening}
            onChat={openChat}
            onBulk={() => setShowBulk(true)}
            onEdit={() => router.push('/profile')}
            onDirections={() => {
              const url = mapsDirectionsUrl(supplier.latitude as number, supplier.longitude as number);
              Linking.openURL(url).catch(() =>
                toast("Couldn't open a maps app on this device.", 'error'));
            }}
            onCall={num => {
              Linking.openURL(`tel:${num}`).catch(() =>
                toast("Couldn't open the dialer on this device.", 'error'));
            }}
          />
        }
        ListEmptyComponent={
          !claimedLoaded && storeProducts.length === 0 ? (
            <ProductGridSkeleton count={4} />
          ) : storeProducts.length === 0 ? (
            <EmptyState emoji="📦" title="No products yet" message="This store hasn't listed anything." />
          ) : (
            <EmptyState
              emoji="🔍"
              title="No matching products"
              message={`Nothing here matches${query ? ` “${query}”` : ' this filter'}. Try a different search or category.`}
              actionLabel="Clear filters"
              onAction={() => { setQuery(''); setActiveCat('all'); setActiveSub('all'); }}
            />
          )
        }
        renderItem={({ item }) => (
          <GridCell>
            <ProductCard
              product={item}
              {...storePropsFor(meta, item)}
              isWishlisted={wishlistSet.has(item.id)}
              stock={inventoryMap.get(item.id) ?? item.stock}
              onAddToCart={addToCart}
              onToggleWishlist={toggleWishlist}
              onPress={openProduct}
            />
          </GridCell>
        )}
        // Recycled cells must repaint when the wishlist or stock changes, and
        // both live outside `data`.
        extraData={`${state.wishlist.length}|${state.inventory.length}`}
      />

      {/* ── Bulk order ────────────────────────────────────────────────── */}
      <Sheet
        visible={showBulk}
        onClose={() => { if (!bulkBusy) resetBulk(); }}
        title={
          bulkSent ? 'Bulk order sent'
          : pickingRow != null ? 'Choose a product'
          : `📦 Bulk order — ${supplier.name}`
        }
      >
        {bulkSent ? (
          <View style={styles.bulkDone}>
            <Text style={styles.bulkDoneEmoji}>✅</Text>
            <Text variant="heading" align="center">Bulk order sent!</Text>
            <Text variant="bodySm" tone="muted" align="center">
              {supplier.name} will contact you soon.
            </Text>
            <Button title="Done" full onPress={resetBulk} style={styles.bulkDoneCta} />
          </View>
        ) : pickingRow != null ? (
          <>
            <Input
              placeholder="Search this store…"
              value={pickQuery}
              onChangeText={setPickQuery}
              left={<Icon name="search" size={18} color={colors.textLight} />}
            />
            {pickList.length === 0 ? (
              <Text variant="bodySm" tone="muted" align="center">No products match that search.</Text>
            ) : (
              pickList.slice(0, 40).map(p => (
                <Pressable
                  key={p.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: chosenIds.has(p.id) }}
                  onPress={() => {
                    setBulkItems(rows => rows.map((r, i) =>
                      i === pickingRow ? { ...r, productId: p.id } : r));
                    setPickingRow(null);
                    setPickQuery('');
                  }}
                  style={({ pressed }) => [styles.pickRow, pressed && styles.pickRowPressed]}
                >
                  <Text variant="bodySm" truncate style={styles.pickName}>{p.name}</Text>
                  <Text variant="bodySm" weight="bold" tone="primary">{formatPrice(p.price)}</Text>
                </Pressable>
              ))
            )}
            <Button title="Back" variant="ghost" onPress={() => setPickingRow(null)} />
          </>
        ) : (
          <>
            <View style={styles.bulkNote}>
              <Text variant="bodySm" weight="semibold">
                🏷️ {supplier.discount}% bulk discount applies
                {isB2bViewer ? ` · Min order: ${supplier.minOrder} units` : ''}
              </Text>
            </View>

            <Input
              label="Your name *"
              placeholder="Full name"
              value={bulkName}
              onChangeText={setBulkName}
            />
            <Input
              label="Phone number"
              placeholder="+252 XX XXX XXXX"
              keyboardType="phone-pad"
              value={bulkPhone}
              onChangeText={setBulkPhone}
            />

            <Text variant="caption" weight="semibold" tone="muted">PRODUCTS</Text>
            {bulkItems.map((row, i) => {
              const chosen = storeProducts.find(p => p.id === row.productId);
              return (
                <View key={i} style={styles.bulkRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={chosen ? `Change product: ${chosen.name}` : 'Select a product'}
                    onPress={() => { setPickingRow(i); setPickQuery(''); }}
                    style={({ pressed }) => [styles.bulkPick, pressed && styles.pickRowPressed]}
                  >
                    <Text variant="bodySm" truncate tone={chosen ? 'default' : 'light'} style={styles.pickName}>
                      {chosen ? chosen.name : 'Select product…'}
                    </Text>
                    <Icon name="chevron-down" size={16} color={colors.textMuted} />
                  </Pressable>

                  <QtyStepper
                    value={row.qty}
                    size="sm"
                    onChange={n => setBulkItems(rows => rows.map((r, j) =>
                      j === i ? { ...r, qty: Math.max(1, n) } : r))}
                  />

                  {bulkItems.length > 1 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Remove this line"
                      hitSlop={8}
                      onPress={() => setBulkItems(rows => rows.filter((_, j) => j !== i))}
                    >
                      <Icon name="close" size={18} color={colors.textMuted} />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}

            <Button
              title="+ Add product"
              variant="ghost"
              size="sm"
              onPress={() => setBulkItems(rows => [...rows, { productId: 0, qty: 1 }])}
            />

            <Input
              label="Notes (optional)"
              placeholder="Delivery instructions, custom requirements…"
              value={bulkNotes}
              onChangeText={setBulkNotes}
              multiline
            />

            <Button
              title="Submit bulk order"
              full
              size="lg"
              loading={bulkBusy}
              disabled={!bulkName.trim() || bulkItems.every(r => r.productId === 0)}
              onPress={submitBulk}
            />
          </>
        )}
      </Sheet>
    </Screen>
  );
}

const keyExtractor = (p: Product) => String(p.id);

/* ── The block above the grid ─────────────────────────────────────────
   Top-level and memoised so FlashList re-renders it in place instead of
   remounting it — a remount would reset the chip rails' scroll position on
   every filter tap. */

interface StoreHeaderProps {
  supplier: Supplier;
  district: string | null;
  hasPin: boolean;
  productCount: number;
  shownCount: number;
  categories: { id: string; name: string; icon: string; color: string }[];
  activeCat: string;
  onCat: (id: string) => void;
  subs: { id: string; name: string; icon: string }[];
  activeSub: string;
  onSub: (id: string) => void;
  isOwner: boolean;
  canChat: boolean;
  chatBusy: boolean;
  onChat: () => void;
  onBulk: () => void;
  onEdit: () => void;
  onDirections: () => void;
  onCall: (num: string) => void;
}

const StoreHeader = React.memo(function StoreHeader({
  supplier, district, hasPin, productCount, shownCount,
  categories, activeCat, onCat, subs, activeSub, onSub,
  isOwner, canChat, chatBusy, onChat, onBulk, onEdit, onDirections, onCall,
}: StoreHeaderProps) {
  const tint = hexToRgba(getCategoryColor(supplier.categories?.[0] ?? 'default'), 0.14);
  const contacts = supplier.contactNumbers ?? [];

  return (
    <View>
      <View style={[styles.hero, { backgroundColor: tint }]}>
        <Avatar
          uri={null}
          emoji={supplier.icon}
          name={supplier.name}
          size={76}
          shape="rounded"
          verified={supplier.verified}
        />
        <Text variant="title" align="center">{supplier.name}</Text>

        {supplier.onlineOnly ? (
          <Text variant="bodySm" tone="primary" weight="semibold">🌐 Online store · delivery only</Text>
        ) : district || supplier.location ? (
          <Text variant="bodySm" tone="muted">📍 {district ?? supplier.location}</Text>
        ) : null}

        <View style={styles.badges}>
          {supplier.verified ? <Tag label="✓ Verified business" tone="success" /> : null}
          {supplier.onlineOnly ? <Tag label="🌐 Online only" tone="primary" /> : null}
          {supplier.badge ? <Tag label={supplier.badge} /> : null}
        </View>

        {supplier.bio ? (
          <Text variant="bodySm" tone="muted" align="center" style={styles.bio}>{supplier.bio}</Text>
        ) : null}

        {isOwner ? (
          <Button title="Edit store profile" variant="outline" size="sm" onPress={onEdit} />
        ) : null}
      </View>

      <View style={styles.stats}>
        <Stat value={supplier.rating ? `⭐ ${supplier.rating}` : '—'} label={`${supplier.reviews} reviews`} />
        <Stat value={`${supplier.discount}%`} label="Bulk discount" />
        <Stat value={supplier.deliveryDays || '—'} label="Delivery" />
        <Stat value={String(productCount)} label="Products" />
      </View>

      {contacts.length > 0 ? (
        <View style={styles.card}>
          <Text variant="subheading">Contact numbers</Text>
          {contacts.map(num => (
            <Pressable
              key={num}
              accessibilityRole="button"
              accessibilityLabel={`Call ${num}`}
              onPress={() => onCall(num)}
              style={({ pressed }) => [styles.contactRow, pressed && styles.rowPressed]}
            >
              <View style={styles.contactIcon}>
                <Icon name="phone" size={16} color={colors.primary} />
              </View>
              <View style={styles.grow}>
                <Text variant="subheading">{num}</Text>
                <Text variant="caption" tone="muted">Tap to call</Text>
              </View>
              <Icon name="chevron-right" size={18} color={colors.textLight} />
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* No map SDK ships in this app — hand the pin to the phone's own maps
          app, which is what someone trying to walk there actually wants. */}
      {hasPin ? (
        <View style={styles.card}>
          <Text variant="subheading">Find this store</Text>
          {supplier.location ? (
            <Text variant="bodySm" tone="muted">{supplier.location}</Text>
          ) : null}
          <Button
            title="Get directions"
            variant="outline"
            full
            icon={<Icon name="map-pin" size={16} color={colors.primary} />}
            onPress={onDirections}
          />
        </View>
      ) : null}

      {!isOwner ? (
        <View style={styles.actions}>
          <Button
            title={`📦 Bulk order (${supplier.discount}% off)`}
            style={styles.bulkCta}
            onPress={onBulk}
          />
          {canChat ? (
            <Button
              title="Chat"
              variant="outline"
              style={styles.chatCta}
              loading={chatBusy}
              icon={<Icon name="chat" size={16} color={colors.primary} />}
              onPress={onChat}
            />
          ) : null}
        </View>
      ) : null}

      {categories.length > 0 ? (
        <>
          <SectionHeader title="Categories" />
          <CategoryChips categories={categories} active={activeCat} onChange={onCat} />
          <SubCategoryChips
            subs={subs}
            active={activeSub}
            onChange={onSub}
            allLabel={`All ${getCategoryById(activeCat)?.name ?? ''}`.trim()}
          />
        </>
      ) : null}

      <SectionHeader
        title="Products"
        meta={shownCount === productCount
          ? `${productCount} item${productCount === 1 ? '' : 's'}`
          : `${shownCount} of ${productCount}`}
      />
    </View>
  );
});

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Text variant="subheading" align="center" truncate>{value}</Text>
      <Text variant="caption" tone="muted" align="center" truncate>{label}</Text>
    </View>
  );
}

function Tag({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'primary' | 'success' }) {
  const bg =
    tone === 'primary' ? colors.primary
    : tone === 'success' ? colors.success
    : colors.surface;
  return (
    <View style={[styles.tag, { backgroundColor: bg }]}>
      <Text variant="caption" weight="bold" tone={tone === 'neutral' ? 'muted' : 'onPrimary'}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heroSkeleton: { alignItems: 'center', gap: space[3], padding: space[6] },

  searchWrap: {
    paddingHorizontal: layout.screenPadding,
    paddingTop: space[3],
    paddingBottom: space[1],
  },

  hero: {
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: layout.screenPadding,
    paddingVertical: space[5],
  },
  badges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space[2] },
  bio: { maxWidth: 340 },
  tag: {
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },

  stats: {
    flexDirection: 'row',
    gap: space[2],
    marginHorizontal: layout.screenPadding,
    marginTop: space[3],
    padding: space[3],
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    ...shadow.sm,
  },
  stat: { flex: 1, minWidth: 0, gap: 2 },

  card: {
    marginHorizontal: layout.screenPadding,
    marginTop: space[3],
    padding: space[4],
    gap: space[2],
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    ...shadow.sm,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: layout.touchTarget,
    borderRadius: radius.sm,
  },
  rowPressed: { backgroundColor: colors.surfaceAlt },
  contactIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
  },
  grow: { flex: 1, minWidth: 0 },

  actions: {
    flexDirection: 'row',
    gap: space[3],
    marginHorizontal: layout.screenPadding,
    marginTop: space[4],
  },
  bulkCta: { flex: 2 },
  chatCta: { flex: 1 },

  bulkNote: {
    backgroundColor: colors.primaryLight,
    borderRadius: radius.sm,
    padding: space[3],
  },
  bulkRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  bulkPick: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: layout.touchTarget,
    paddingHorizontal: space[3],
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: layout.touchTarget,
    paddingHorizontal: space[2],
    borderRadius: radius.sm,
  },
  pickRowPressed: { backgroundColor: colors.surfaceAlt },
  pickName: { flex: 1, minWidth: 0 },

  bulkDone: { alignItems: 'center', gap: space[2], paddingVertical: space[4] },
  bulkDoneEmoji: { fontSize: 44 },
  bulkDoneCta: { marginTop: space[3] },
});
