/**
 * Search.
 *
 * PORT OF: views/SearchView.tsx
 *
 * Three result surfaces, in the order a shopper wants them:
 *   1. stores whose NAME matches — searching "techzone" should find the store,
 *      not only its items;
 *   2. nearby offers — every store selling a match, ranked by distance, so the
 *      answer to "who near me has this" is one screen, not ten;
 *   3. the product grid itself.
 *
 * Filtering runs over the catalog already in AppContext, so typing is instant
 * and costs no data. Only the nearby-offers query hits the network, debounced.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, useRouter } from 'expo-router';

import {
  Avatar, EmptyState, Icon, Input, ProductCard, Screen, Spinner, Text, useBottomSpacing,
} from '@/ui';
import { AppHeader } from '@/components/AppHeader';
import {
  CategoryChips, SubCategoryChips, DistrictFilter,
} from '@/components/browse/FilterBar';
import {
  GridCell, GRID_COLUMNS, gridContentPadding, ProductGridSkeleton, SectionHeader,
} from '@/components/browse/grid';
import { useStoreMeta, useAvailableDistricts, storePropsFor } from '@/components/browse/useStoreMeta';
import { useApp } from '@/context/AppContext';
import { useClaimProduct } from '@/lib/useClaimProduct';
import { useLiveLocation } from '@/lib/useLiveLocation';
import { recordInterest } from '@/lib/affinity';
import { CATEGORIES, SUBCATEGORIES } from '@/lib/data';
import { colors, layout, radius, space } from '@/theme';
import type { Product } from '@/lib/types';

interface NearbyOffer {
  productId: number;
  price: number;
  distanceKm?: number | null;
  store: { id: number; name: string; slug?: string | null; icon?: string; verified?: boolean };
}

export default function SearchScreen() {
  const router = useRouter();
  const bottom = useBottomSpacing();
  const params = useLocalSearchParams<{ q?: string }>();

  const { state, addToCart, toggleWishlist, getStock } = useApp();
  const { canClaim, claim, isMine, claimingId } = useClaimProduct();
  const { products, suppliers, wishlist } = state;

  const [query, setQuery] = useState(params.q ?? '');
  const [category, setCategory] = useState('all');
  const [subCategory, setSubCategory] = useState('all');
  const [district, setDistrict] = useState('all');

  const meta = useStoreMeta(suppliers);
  const districts = useAvailableDistricts(products, meta.recognized);

  const trimmed = query.trim();
  const searching = trimmed.length >= 2;

  /* ── Filter the in-memory catalog ──────────────────────────────────── */
  const filtered = useMemo<Product[]>(() => {
    const q = trimmed.toLowerCase();
    return products.filter(p => {
      if (category !== 'all' && p.category !== category) return false;
      if (subCategory !== 'all' && p.subCategory !== subCategory) return false;
      if (district !== 'all') {
        const d = p.supplierId != null ? meta.recognized.get(p.supplierId) : null;
        if (d !== district) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q)
        || p.description?.toLowerCase().includes(q)
        || p.brand?.toLowerCase().includes(q)
        || p.sku?.toLowerCase().includes(q)
        || p.barcode === trimmed
        || p.tags?.some(t => t.toLowerCase().includes(q))
      );
    });
  }, [products, trimmed, category, subCategory, district, meta.recognized]);

  /* ── Learn from searches ───────────────────────────────────────────
     A search is the clearest statement of intent there is ("laptop" →
     electronics/laptops), so record the dominant category of the matches;
     Explore later blends part of its grid toward it. Debounced, so typing
     "laptop" logs one signal rather than one per keystroke. Never leaves the
     device. */
  useEffect(() => {
    if (!searching || filtered.length === 0) return;
    const t = setTimeout(() => {
      const top = filtered.slice(0, 12);
      const commonest = (vals: (string | null | undefined)[]) => {
        const tally = new Map<string, number>();
        for (const v of vals) if (v) tally.set(v, (tally.get(v) ?? 0) + 1);
        return Array.from(tally.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      };
      const cat = commonest(top.map(p => p.category));
      if (!cat) return;
      const sub = commonest(top.filter(p => p.category === cat).map(p => p.subCategory));
      recordInterest(cat, sub, 'search');
    }, 1000);
    return () => clearTimeout(t);
  }, [trimmed, filtered, searching]);

  /* ── Nearby offers ─────────────────────────────────────────────────
     The location watch only starts once the user actually searches — asking
     for GPS on an idle screen is both rude and a battery cost. */
  const coords = useLiveLocation(searching);
  const [offers, setOffers] = useState<NearbyOffer[]>([]);
  const [offersLoading, setOffersLoading] = useState(false);

  // ~110 m buckets, so results refetch on real movement rather than GPS jitter.
  const posKey = coords ? `${coords.latitude.toFixed(3)},${coords.longitude.toFixed(3)}` : '';

  useEffect(() => {
    if (!searching) { setOffers([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setOffersLoading(true);
      try {
        const qs = new URLSearchParams({ q: trimmed });
        if (posKey) {
          const [lat, lng] = posKey.split(',');
          qs.set('lat', lat);
          qs.set('lng', lng);
        }
        const res = await fetch(`/api/search/offers?${qs}`, { signal: ctrl.signal });
        const data = await res.json();
        setOffers(Array.isArray(data?.offers) ? data.offers : []);
      } catch {
        /* aborted or offline — keep the previous results rather than blanking */
      } finally {
        setOffersLoading(false);
      }
    }, 350);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [trimmed, posKey, searching]);

  /* ── Stores whose name matches ─────────────────────────────────────── */
  const matchingStores = useMemo(() => {
    if (!searching) return [];
    const q = trimmed.toLowerCase();
    return suppliers.filter(s => s.name.toLowerCase().includes(q)).slice(0, 6);
  }, [suppliers, trimmed, searching]);

  const subs = category !== 'all' ? SUBCATEGORIES[category] ?? [] : [];

  return (
    <Screen>
      <AppHeader title="Search" />

      <View style={styles.searchBar}>
        <Input
          placeholder="Search products, brands or stores"
          value={query}
          onChangeText={setQuery}
          autoFocus={!params.q}
          returnKeyType="search"
          left={<Icon name="search" size={18} color={colors.textLight} />}
          right={
            query ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                hitSlop={8}
                onPress={() => setQuery('')}
              >
                <Icon name="close" size={18} color={colors.textLight} />
              </Pressable>
            ) : null
          }
        />
      </View>

      <CategoryChips
        categories={CATEGORIES}
        active={category}
        onChange={id => { setCategory(id); setSubCategory('all'); }}
      />
      {subs.length > 0 ? (
        <SubCategoryChips subs={subs} active={subCategory} onChange={setSubCategory} />
      ) : null}
      <DistrictFilter value={district} districts={districts} onChange={setDistrict} />

      {state.loading && products.length === 0 ? (
        <ProductGridSkeleton />
      ) : (
        <FlashList
          data={filtered}
          keyExtractor={p => String(p.id)}
          numColumns={GRID_COLUMNS}
          contentContainerStyle={{ ...gridContentPadding, paddingBottom: bottom }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View>
              {matchingStores.length > 0 ? (
                <>
                  <SectionHeader title="Stores" />
                  {matchingStores.map(s => (
                    <Pressable
                      key={s.id}
                      accessibilityRole="button"
                      onPress={() => router.push(`/store/${s.id}`)}
                      style={({ pressed }) => [styles.storeRow, pressed && { opacity: 0.9 }]}
                    >
                      <Avatar emoji={s.icon} name={s.name} size={38} shape="rounded" verified={s.verified} />
                      <View style={styles.storeText}>
                        <Text variant="subheading" truncate>{s.name}</Text>
                        <Text variant="caption" tone="muted" truncate>
                          {s.onlineOnly ? '🌐 Online store' : s.location}
                        </Text>
                      </View>
                      <Icon name="chevron-right" size={18} color={colors.textLight} />
                    </Pressable>
                  ))}
                </>
              ) : null}

              {searching ? (
                <>
                  <SectionHeader
                    title="Nearby offers"
                    meta={coords ? 'closest first' : 'location off'}
                  />
                  {offersLoading && offers.length === 0 ? (
                    <Spinner size="small" />
                  ) : offers.length === 0 ? (
                    <Text variant="bodySm" tone="muted" style={styles.noOffers}>
                      No nearby stores matched this search.
                    </Text>
                  ) : (
                    offers.map(o => (
                      <Pressable
                        key={`${o.store.id}-${o.productId}`}
                        accessibilityRole="button"
                        onPress={() => router.push(`/product/${o.productId}`)}
                        style={({ pressed }) => [styles.storeRow, pressed && { opacity: 0.9 }]}
                      >
                        <Avatar emoji={o.store.icon} name={o.store.name} size={34} shape="rounded" verified={o.store.verified} />
                        <View style={styles.storeText}>
                          <Text variant="bodySm" weight="semibold" truncate>{o.store.name}</Text>
                          <Text variant="caption" tone="muted">
                            ${o.price.toFixed(2)}
                            {o.distanceKm != null ? ` · ${o.distanceKm.toFixed(1)} km away` : ''}
                          </Text>
                        </View>
                        <Icon name="chevron-right" size={16} color={colors.textLight} />
                      </Pressable>
                    ))
                  )}
                </>
              ) : null}

              <SectionHeader
                title={searching ? 'Products' : 'All products'}
                meta={`${filtered.length} result${filtered.length === 1 ? '' : 's'}`}
              />
            </View>
          }
          ListEmptyComponent={
            <EmptyState
              emoji="🔍"
              title="Nothing found"
              message={
                searching
                  ? `No products match "${trimmed}". Try a different word, or clear the filters.`
                  : 'Try a different category or district.'
              }
              actionLabel="Clear filters"
              onAction={() => {
                setCategory('all');
                setSubCategory('all');
                setDistrict('all');
              }}
            />
          }
          renderItem={({ item }) => (
            <GridCell>
              <ProductCard
                product={item}
                isWishlisted={wishlist.includes(item.id)}
                stock={getStock(item.id)}
                onAddToCart={addToCart}
                onToggleWishlist={toggleWishlist}
                onPress={id => router.push(`/product/${id}`)}
                canClaim={canClaim}
                isClaimed={isMine(item.id)}
                claiming={claimingId === item.id}
                onClaim={claim}
                {...storePropsFor(meta, item)}
              />
            </GridCell>
          )}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchBar: {
    paddingHorizontal: layout.screenPadding,
    paddingTop: space[3],
    paddingBottom: space[1],
  },
  storeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    padding: space[3],
    marginHorizontal: layout.screenPadding,
    marginBottom: space[2],
    backgroundColor: colors.surface,
    borderRadius: radius.md,
  },
  storeText: { flex: 1, minWidth: 0 },
  noOffers: { paddingHorizontal: layout.screenPadding, paddingBottom: space[2] },
});
