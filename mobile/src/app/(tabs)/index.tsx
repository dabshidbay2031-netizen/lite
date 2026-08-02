/**
 * Explore — the catalog feed.
 *
 * PORT OF: views/ExploreView.tsx
 *
 * Every ordering decision here is delegated to the shared modules the web app
 * uses (`personalizeMix` → `rankAndDiversify`), so the two clients put the same
 * products in the same order for the same shopper. Nothing in this file decides
 * what ranks where.
 *
 * Two deliberate departures from the web view, both because the platform is
 * different rather than because behaviour changed:
 *
 *  • The web grid pages 300 products at a time with Prev/Next controls, to keep
 *    the DOM small. FlashList recycles cells, so there is no equivalent cost —
 *    the whole filtered list is handed to the list and scrolls continuously.
 *  • The web header's search box filters in place until it is focused, at which
 *    point it hands off to /search. On a phone the keyboard covers the grid, so
 *    the entry point is a tappable bar that goes straight to the search screen.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';

import { AppHeader } from '@/components/AppHeader';
import {
  CategoryChips,
  DistrictFilter,
  SubCategoryChips,
} from '@/components/browse/FilterBar';
import {
  GRID_COLUMNS,
  GridCell,
  MiniProductCard,
  ProductGridSkeleton,
  SectionHeader,
  gridContentPadding,
} from '@/components/browse/grid';
import { useHeroBanner, type HeroBanner } from '@/components/browse/useHeroBanner';
import {
  storePropsFor,
  useAvailableDistricts,
  useStoreMeta,
} from '@/components/browse/useStoreMeta';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { personalizeMix, useAffinity, useRecordInterest } from '@/lib/affinity';
import { CATEGORIES, SUBCATEGORIES, stockedCategories } from '@/lib/data';
import { rankAndDiversify, tierFor } from '@/lib/feedRanking';
import { useClaimProduct } from '@/lib/useClaimProduct';
import { useFeedTiers } from '@/lib/useFeedTiers';
import { useShuffleSeed } from '@/lib/shuffle';
import type { Product } from '@/lib/types';
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  ProductCard,
  Screen,
  Text,
  useBottomSpacing,
} from '@/ui';
import { colors, layout, radius, shadow, space } from '@/theme';

export default function ExploreScreen() {
  const router = useRouter();
  const { state, addToCart, toggleWishlist, reloadProducts, reloadSuppliers } = useApp();
  const { accountType } = useAuth();
  const { products, suppliers, loading } = state;

  const shuffleSeed = useShuffleSeed();
  const affinity = useAffinity();
  const record = useRecordInterest();
  const hero = useHeroBanner();
  const feedTiers = useFeedTiers();
  const { canClaim, claim, isMine, claimingId } = useClaimProduct();

  const [activeCategory, setActiveCategory] = useState('all');
  const [activeSub, setActiveSub] = useState('all');
  const [activeDistrict, setActiveDistrict] = useState('all');
  const [refreshing, setRefreshing] = useState(false);

  const bottom = useBottomSpacing();
  const meta = useStoreMeta(suppliers);
  const availableDistricts = useAvailableDistricts(products, meta.recognized);

  const subCats = activeCategory !== 'all' ? (SUBCATEGORIES[activeCategory] ?? []) : [];

  /**
   * Only offer categories that actually have something to show. A chip for an
   * empty category filters the grid to nothing, which reads as a broken page
   * rather than an empty shelf.
   *
   * Measured against the *discoverable* pool: B2B-only stock a shopper can't
   * see, and anything an admin marked Hidden, must not keep a chip alive.
   */
  const availableCategories = useMemo(() => {
    const discoverable = products.filter(p =>
      (!p.isB2b || accountType === 'business' || accountType === 'supplier') &&
      tierFor(p, feedTiers) !== 'hidden');
    return stockedCategories(discoverable);
  }, [products, accountType, feedTiers]);

  // A category can empty out while it is selected (last unit sold, product
  // hidden by an admin). Its chip disappears but the selection would persist,
  // leaving an empty grid and no lit chip to explain why — fall back to All.
  useEffect(() => {
    if (activeCategory !== 'all' && !availableCategories.some(c => c.id === activeCategory)) {
      setActiveCategory('all');
      setActiveSub('all');
    }
  }, [availableCategories, activeCategory]);

  // O(1) lookups instead of Array.includes in every card render.
  const wishlistSet = useMemo(() => new Set(state.wishlist), [state.wishlist]);
  const inventoryMap = useMemo(() =>
    new Map(state.inventory.map(i => [i.id, i.stock])),
  [state.inventory]);

  const filtered = useMemo(() => {
    // The API returns the catalog ordered by id, so without this a bulk import
    // shows up as one solid block. Shuffle the base list (fresh each visit,
    // stable while scrolling) and blend ~30% toward what this shopper looks
    // for — filtering below preserves that order.
    const base = personalizeMix(products, affinity, shuffleSeed);
    let list = base.filter(p =>
      !p.isB2b || accountType === 'business' || accountType === 'supplier');
    if (activeCategory !== 'all') list = list.filter(p => p.category === activeCategory);
    if (activeSub !== 'all') list = list.filter(p => p.subCategory === activeSub);
    if (activeDistrict !== 'all') list = list.filter(p =>
      p.supplierId != null && meta.recognized.get(p.supplierId) === activeDistrict);

    // Rank LAST, over exactly what this view will show — running the pass over
    // the filtered list is what makes the "≤N cards from one store per 10"
    // invariant true under a category chip too, not just on the full grid.
    return rankAndDiversify(list, feedTiers, meta.verified, shuffleSeed);
  }, [
    products, affinity, shuffleSeed, feedTiers, meta.verified, meta.recognized,
    activeCategory, activeSub, activeDistrict, accountType,
  ]);

  // Best Sellers renders on Explore, so it is part of Explore discovery and
  // must honour Hidden too. (Only Hidden applies: Reduced/Low bias the *draw*
  // into the grid, and this rail is ranked by sales.)
  const bestSellers = useMemo(() =>
    products.filter(p => tierFor(p, feedTiers) !== 'hidden')
      .sort((a, b) => b.sold - a.sold)
      .slice(0, 8),
  [products, feedTiers]);

  const openProduct = useCallback((id: number) => router.push(`/product/${id}`), [router]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([reloadProducts(), reloadSuppliers()]);
    } finally {
      setRefreshing(false);
    }
  }, [reloadProducts, reloadSuppliers]);

  const pickCategory = useCallback((id: string) => {
    setActiveCategory(id);
    setActiveSub('all');
    if (id !== 'all') record(id, null, 'category');
  }, [record]);

  const pickSub = useCallback((id: string) => {
    setActiveSub(id);
    if (id !== 'all') record(activeCategory, id, 'category');
  }, [record, activeCategory]);

  const renderItem = useCallback(({ item }: { item: Product }) => (
    <GridCell>
      <ProductCard
        product={item}
        {...storePropsFor(meta, item)}
        isWishlisted={wishlistSet.has(item.id)}
        stock={inventoryMap.get(item.id) ?? item.stock}
        onAddToCart={addToCart}
        onToggleWishlist={toggleWishlist}
        onPress={openProduct}
        canClaim={canClaim}
        isClaimed={canClaim && isMine(item.id)}
        claiming={claimingId === item.id}
        onClaim={claim}
      />
    </GridCell>
  ), [
    meta, wishlistSet, inventoryMap, addToCart, toggleWishlist, openProduct,
    canClaim, isMine, claimingId, claim,
  ]);

  const showRails = activeCategory === 'all' && activeDistrict === 'all';

  const header = (
    <ExploreHeader
      hero={showRails ? hero : null}
      onHeroCta={() => router.push('/cart')}
      districts={availableDistricts}
      activeDistrict={activeDistrict}
      onDistrict={setActiveDistrict}
      categories={availableCategories}
      activeCategory={activeCategory}
      onCategory={pickCategory}
      subCats={subCats}
      activeSub={activeSub}
      onSub={pickSub}
      bestSellers={showRails ? bestSellers : []}
      onProduct={openProduct}
      title={activeCategory === 'all'
        ? '🛒 All Products'
        : CATEGORIES.find(c => c.id === activeCategory)?.name ?? 'Products'}
      subtitle={activeDistrict !== 'all' ? `📍 ${activeDistrict}` : undefined}
      count={`${filtered.length} item${filtered.length === 1 ? '' : 's'}`}
    />
  );

  return (
    <Screen>
      <AppHeader title="Hamar Mall" back={false} cart />

      <Pressable
        accessibilityRole="search"
        accessibilityLabel="Search products and stores"
        onPress={() => router.push('/search')}
        style={({ pressed }) => [styles.searchEntry, pressed && { opacity: 0.85 }]}
      >
        <Icon name="search" size={18} color={colors.textLight} />
        <Text variant="body" tone="light" style={styles.searchEntryText}>
          Search products, brands, stores…
        </Text>
        <Icon name="barcode" size={18} color={colors.textMuted} />
      </Pressable>

      {loading && products.length === 0 ? (
        <ScrollView contentContainerStyle={{ paddingBottom: bottom }}>
          <ProductGridSkeleton />
        </ScrollView>
      ) : (
        <FlashList
          data={filtered}
          numColumns={GRID_COLUMNS}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          // Recycled cells must repaint when the wishlist or stock changes, and
          // those live outside `data`.
          extraData={renderItem}
          ListHeaderComponent={header}
          ListEmptyComponent={
            products.length === 0
              ? (
                <ErrorState
                  title="Catalog unavailable"
                  message="We couldn't load any products. Check your connection and try again."
                  onRetry={onRefresh}
                />
              )
              : (
                <EmptyState
                  emoji="🔍"
                  title="No products found"
                  message="Try a different category or district."
                  actionLabel="Clear filters"
                  onAction={() => { setActiveCategory('all'); setActiveSub('all'); setActiveDistrict('all'); }}
                />
              )
          }
          contentContainerStyle={{ ...gridContentPadding, paddingBottom: bottom }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
        />
      )}
    </Screen>
  );
}

const keyExtractor = (p: Product) => String(p.id);

/* ── List header ──────────────────────────────────────────────────── */

interface ExploreHeaderProps {
  hero: HeroBanner | null;
  onHeroCta: () => void;
  districts: string[];
  activeDistrict: string;
  onDistrict: (v: string) => void;
  categories: { id: string; name: string; icon: string; color: string }[];
  activeCategory: string;
  onCategory: (id: string) => void;
  subCats: { id: string; name: string; icon: string }[];
  activeSub: string;
  onSub: (id: string) => void;
  bestSellers: Product[];
  onProduct: (id: number) => void;
  title: string;
  subtitle?: string;
  count: string;
}

/**
 * Everything above the grid. Kept as a top-level component (rather than an
 * inline arrow) so FlashList re-renders it in place instead of remounting the
 * whole block — a remount would restart the district sheet and lose the
 * horizontal rail's scroll position on every filter tap.
 */
const ExploreHeader = React.memo(function ExploreHeader({
  hero,
  onHeroCta,
  districts,
  activeDistrict,
  onDistrict,
  categories,
  activeCategory,
  onCategory,
  subCats,
  activeSub,
  onSub,
  bestSellers,
  onProduct,
  title,
  subtitle,
  count,
}: ExploreHeaderProps) {
  return (
    <View>
      {hero?.enabled ? (
        <View style={styles.hero}>
          {hero.imageUrl ? (
            <Image
              source={{ uri: hero.imageUrl }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={200}
              // Decorative: the copy below carries the meaning.
              accessible={false}
            />
          ) : null}
          <View style={[styles.heroBody, hero.imageUrl && styles.heroBodyOverPhoto]}>
            {hero.tag ? (
              <View style={styles.heroTag}>
                <Text variant="caption" weight="bold" tone="onPrimary">{hero.tag}</Text>
              </View>
            ) : null}
            {hero.title ? (
              <Text variant="title" tone={hero.imageUrl ? 'onPrimary' : 'default'}>{hero.title}</Text>
            ) : null}
            {hero.subtitle ? (
              <Text variant="bodySm" tone={hero.imageUrl ? 'onPrimary' : 'muted'}>{hero.subtitle}</Text>
            ) : null}
            {hero.ctaLabel ? (
              <Button
                title={hero.ctaLabel}
                variant="secondary"
                size="sm"
                onPress={onHeroCta}
                style={styles.heroCta}
              />
            ) : null}
          </View>
          {!hero.imageUrl ? <Text style={styles.heroEmoji}>🛍️</Text> : null}
        </View>
      ) : null}

      <DistrictFilter value={activeDistrict} districts={districts} onChange={onDistrict} />

      <CategoryChips categories={categories} active={activeCategory} onChange={onCategory} />
      <SubCategoryChips subs={subCats} active={activeSub} onChange={onSub} />

      {bestSellers.length > 0 ? (
        <>
          <SectionHeader title="🏆 Best Sellers" />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.rail}
          >
            {bestSellers.map(p => (
              <MiniProductCard key={p.id} product={p} onPress={onProduct} />
            ))}
          </ScrollView>
        </>
      ) : null}

      <SectionHeader title={subtitle ? `${title} · ${subtitle}` : title} meta={count} />
    </View>
  );
});

const styles = StyleSheet.create({
  searchEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    marginHorizontal: layout.screenPadding,
    marginTop: space[3],
    paddingHorizontal: space[3],
    minHeight: layout.touchTarget,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  searchEntryText: { flex: 1 },

  hero: {
    marginHorizontal: layout.screenPadding,
    marginTop: space[4],
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.primaryLight,
    minHeight: 132,
    justifyContent: 'center',
    ...shadow.sm,
  },
  heroBody: { padding: space[4], gap: space[1], alignItems: 'flex-start' },
  // A photo behind the copy needs a scrim or white-on-white text disappears.
  heroBodyOverPhoto: { backgroundColor: 'rgba(15,23,42,0.45)' },
  heroTag: {
    backgroundColor: colors.secondary,
    borderRadius: radius.pill,
    paddingHorizontal: space[2],
    paddingVertical: 3,
    marginBottom: space[1],
  },
  heroCta: { marginTop: space[2] },
  heroEmoji: { position: 'absolute', right: space[4], fontSize: 52, opacity: 0.35 },

  rail: { flexDirection: 'row', gap: space[3], paddingHorizontal: layout.screenPadding },
});
