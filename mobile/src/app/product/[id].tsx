/**
 * Product detail.
 *
 * PORT OF: views/ProductDetailView.tsx
 *
 * The photo gallery lives HERE rather than on the card — a horizontal swipe
 * inside a vertically scrolling grid fights the scroll gesture, but on a
 * dedicated screen it is the natural interaction.
 *
 * The buy bar is pinned to the bottom of the window instead of sitting at the
 * end of the page. On a phone the description and reviews push it hundreds of
 * pixels below the fold, and a shopper should never have to scroll to find
 * "Add to Cart".
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Avatar, Button, Chip, Divider, EmptyState, Icon, Input,
  QtyStepper, Screen, Skeleton, Text,
} from '@/ui';
import { MiniProductCard } from '@/components/browse/grid';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { authHeaders } from '@/lib/clientAuth';
import { CATEGORIES, SUBCATEGORIES, getCategoryColor, hexToRgba, discountPct } from '@/lib/data';
import { reliableImageSrc } from '@/lib/imageFallback';
import { useClaimProduct } from '@/lib/useClaimProduct';
import { similarProducts } from '@/lib/similarity';
import {
  normalizeTiers, tierForQty, unitPriceFor, tierSavingPerUnit, tierRangeLabel,
} from '@/lib/tierPricing';
import { recordInterest } from '@/lib/affinity';
import { colors, formatPrice, layout, radius, shadow, space } from '@/theme';

interface Review {
  id: number;
  userId: string;
  rating: number;
  comment: string | null;
  userName: string;
  userAvatar: string;
  createdAt: string;
}

export default function ProductDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const { state, addToCart, toggleWishlist, getStock, reloadProducts, toast } = useApp();
  const { user, currentSupplier } = useAuth();
  const { canClaim, claim, isMine, claimingId } = useClaimProduct();
  const { products, suppliers } = state;

  const productId = parseInt(id ?? '', 10);
  const product = products.find(p => p.id === productId);

  const [qty, setQty] = useState(1);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  // A 404 or timed-out photo URL would otherwise render as a blank slide.
  // Track failures by URL and drop them from the gallery everywhere at once.
  const [failedPhotos, setFailedPhotos] = useState<Set<string>>(new Set());

  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewsLoaded, setReviewsLoaded] = useState(false);
  const [myRating, setMyRating] = useState(0);
  const [myComment, setMyComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [visibleReviews, setVisibleReviews] = useState(2);

  const galleryRef = useRef<FlatList<string>>(null);

  /* Viewing a product is a softer interest signal than searching for one, but
     it still steers what Explore surfaces later. Stored on-device only. */
  useEffect(() => {
    if (product?.category) recordInterest(product.category, product.subCategory, 'view');
  }, [product?.id, product?.category, product?.subCategory]);

  useEffect(() => {
    if (!productId) return;
    let cancelled = false;
    fetch(`/api/reviews?productId=${productId}`)
      .then(r => r.json())
      .then(data => {
        if (cancelled) return;
        if (Array.isArray(data)) setReviews(data);
        setReviewsLoaded(true);
      })
      .catch(() => { if (!cancelled) setReviewsLoaded(true); });
    return () => { cancelled = true; };
  }, [productId]);

  const photos = useMemo(() => {
    if (!product) return [];
    const raw = product.imageUrls?.length
      ? product.imageUrls
      : product.imageUrl ? [product.imageUrl] : [];
    return raw.map(u => reliableImageSrc(u) ?? u).filter(url => !failedPhotos.has(url));
  }, [product, failedPhotos]);

  const markFailed = useCallback((url: string) => {
    setFailedPhotos(s => new Set(s).add(url));
  }, []);

  const submitReview = async () => {
    if (!user || !myRating || !product) return;
    setReviewBusy(true);
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          productId,
          userId: user.id,
          rating: myRating,
          comment: myComment.trim() || null,
          userName: user.displayName ?? (user.email?.split('@')[0] ?? 'User'),
          userAvatar: '👤',
          supplierId: product.supplierId ?? null,
        }),
      });
      if (!res.ok) throw new Error('Review failed');
      const saved: Review = await res.json();
      setReviews(prev => [saved, ...prev.filter(r => r.userId !== user.id)]);
      setMyRating(0);
      setMyComment('');
      toast('Thanks for your review ✓', 'success');
      // The server just recalculated this product's average — refresh now
      // rather than waiting for the next live poll, so the stars above update.
      reloadProducts().catch(() => {});
    } catch {
      toast("Couldn't save your review. Try again.", 'error');
    } finally {
      setReviewBusy(false);
    }
  };

  /* ── Loading ─────────────────────────────────────────────────────── */
  if (state.loading && !product) {
    return (
      <Screen scroll tabBarSpacing={false}>
        <Skeleton height={320} radius={0} />
        <View style={styles.body}>
          <Skeleton height={12} width="30%" />
          <Skeleton height={24} width="80%" />
          <Skeleton height={14} width="50%" />
          <Skeleton height={80} />
        </View>
      </Screen>
    );
  }

  if (!product) {
    return (
      <Screen tabBarSpacing={false}>
        <EmptyState
          emoji="🔍"
          title="Product not found"
          message="It may have been removed, or the link is out of date."
          actionLabel="Go to Explore"
          onAction={() => router.replace('/')}
        />
      </Screen>
    );
  }

  const stock = getStock(product.id);
  const isOwnProduct = currentSupplier != null && product.supplierId === currentSupplier.id;
  const isWishlisted = state.wishlist.includes(product.id);
  const supplier = suppliers.find(s => s.id === product.supplierId);

  /* Wholesale bulk pricing — the unit price depends on the quantity chosen, so
     these recompute as the buyer changes it. The server re-derives the same
     number at checkout; this is what the buyer is shown beforehand. */
  const tiers = normalizeTiers(product.priceTiers);
  const activeTier = tierForQty(tiers, qty);
  const tierUnitPrice = unitPriceFor(product.price, tiers, qty);
  const tierSaving = tierSavingPerUnit(product.price, tiers, qty);

  const similar = similarProducts(product, products, 20);
  const pct = discountPct(product.price, product.originalPrice);
  const tint = hexToRgba(getCategoryColor(product.category), 0.12);
  const cat = CATEGORIES.find(c => c.id === product.category);
  const subCat = product.subCategory
    ? SUBCATEGORIES[product.category]?.find(s => s.id === product.subCategory)
    : null;

  const claiming = claimingId === product.id;
  const claimed = isMine(product.id);
  const myReview = reviews.find(r => r.userId === user?.id);

  const buyNow = () => {
    addToCart(product.id, qty);
    router.push('/checkout');
  };

  return (
    <View style={styles.root}>
      <Screen scroll tabBarSpacing={false} contentContainerStyle={styles.scrollPad}>
        {/* ── Gallery ───────────────────────────────────────────────── */}
        <View style={[styles.gallery, { backgroundColor: tint }]}>
          {photos.length ? (
            <FlatList
              ref={galleryRef}
              data={photos}
              keyExtractor={u => u}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={e => {
                setPhotoIdx(Math.round(e.nativeEvent.contentOffset.x / width));
              }}
              renderItem={({ item }) => (
                <Pressable onPress={() => setLightbox(true)} style={{ width }}>
                  <Image
                    source={{ uri: item }}
                    style={styles.photo}
                    contentFit="cover"
                    transition={150}
                    cachePolicy="memory-disk"
                    onError={() => markFailed(item)}
                  />
                </Pressable>
              )}
            />
          ) : (
            <View style={styles.photoFallback}>
              <Text style={styles.fallbackEmoji}>📦</Text>
            </View>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={[styles.floatBtn, { top: insets.top + space[2], left: space[4] }]}
          >
            <Icon name="arrow-left" size={20} color={colors.text} strokeWidth={2.5} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
            hitSlop={8}
            onPress={() => toggleWishlist(product.id)}
            style={[styles.floatBtn, { top: insets.top + space[2], right: space[4] }]}
          >
            <Icon
              name={isWishlisted ? 'heart-filled' : 'heart'}
              size={20}
              color={isWishlisted ? colors.danger : colors.text}
            />
          </Pressable>

          {pct > 0 ? (
            <View style={styles.discountFloat}>
              <Text variant="caption" weight="bold" tone="onPrimary">-{pct}% OFF</Text>
            </View>
          ) : null}

          {photos.length > 1 ? (
            <View style={styles.dots}>
              {photos.map((u, i) => (
                <View key={u} style={[styles.dot, i === photoIdx && styles.dotActive]} />
              ))}
            </View>
          ) : null}
        </View>

        {/* ── Info ──────────────────────────────────────────────────── */}
        <View style={styles.body}>
          <Text variant="caption" tone="muted">
            {cat?.icon} {cat?.name ?? product.category}
            {subCat ? ` › ${subCat.icon} ${subCat.name}` : ''}
          </Text>

          <Text variant="title">{product.name}</Text>

          {product.brand ? (
            <Text variant="bodySm" tone="muted">by {product.brand}</Text>
          ) : null}

          <View style={styles.ratingRow}>
            <Stars value={product.rating} />
            <Text variant="caption" tone="muted">
              {product.rating} ({product.reviews} reviews · {product.sold} sold)
            </Text>
          </View>

          <View style={styles.priceRow}>
            <Text variant="title" tone="primary">{formatPrice(tierUnitPrice)}</Text>
            {tierUnitPrice < product.price ? (
              <Text variant="bodySm" tone="light" style={styles.strike}>
                {formatPrice(product.price)}
              </Text>
            ) : product.originalPrice > product.price ? (
              <Text variant="bodySm" tone="light" style={styles.strike}>
                {formatPrice(product.originalPrice)}
              </Text>
            ) : null}
            {product.taxMode === 'included' ? (
              <Chip label="VAT incl." />
            ) : product.taxMode === 'excluded' ? (
              <Chip label="+5% VAT at checkout" />
            ) : null}
          </View>

          {/* Bulk pricing — buy more, pay less per unit */}
          {tiers.length > 0 ? (
            <View style={styles.tiers}>
              <View style={styles.tierHead}>
                <Text variant="bodySm" weight="bold">📦 Bulk pricing</Text>
              </View>
              {tiers.map(t => {
                const active =
                  activeTier != null && t.minQty === activeTier.minQty && t.price === activeTier.price;
                return (
                  <View key={`${t.minQty}-${t.price}`} style={[styles.tierRow, active && styles.tierRowActive]}>
                    <Text variant="bodySm" weight={active ? 'bold' : 'regular'} tone={active ? 'primary' : 'default'}>
                      {tierRangeLabel(t)} pcs
                    </Text>
                    <Text variant="bodySm" weight={active ? 'bold' : 'regular'} tone={active ? 'primary' : 'default'}>
                      {formatPrice(t.price)} each{active ? '  ← your price' : ''}
                    </Text>
                  </View>
                );
              })}
              {tierSaving > 0 ? (
                <View style={styles.tierRow}>
                  <Text variant="caption" weight="bold" tone="success">
                    You save {formatPrice(tierSaving * qty)} on {qty} pcs
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          <Text variant="body" tone="muted">{product.description}</Text>

          {product.tags?.length ? (
            <View style={styles.tags}>
              {product.tags.map(t => <Chip key={t} label={t} />)}
            </View>
          ) : null}

          {product.barcode ? (
            <Text variant="caption" tone="muted">🔢 {product.barcode}</Text>
          ) : null}

          <View style={styles.metaRow}>
            <Chip label={`SKU: ${product.sku}`} />
            <Chip
              label={
                stock === 0 ? '❌ Out of stock'
                : stock <= 10 ? `⚠️ Only ${stock} left`
                : `✓ ${stock} in stock`
              }
            />
          </View>

          {supplier ? (
            <Pressable
              onPress={() => router.push(`/store/${supplier.id}`)}
              style={styles.storeRow}
              accessibilityRole="button"
            >
              <Avatar
                name={supplier.name}
                emoji={supplier.icon}
                size={40}
                shape="rounded"
                verified={supplier.verified}
              />
              <View style={styles.storeText}>
                <Text variant="subheading" truncate>{supplier.name}</Text>
                <Text variant="caption" tone="muted" truncate>
                  {supplier.onlineOnly ? '🌐 Online store' : supplier.location}
                </Text>
              </View>
              <Icon name="chevron-right" size={18} color={colors.textLight} />
            </Pressable>
          ) : null}

          {stock > 0 && !isOwnProduct ? (
            <View style={styles.qtyRow}>
              <Text variant="label">Quantity</Text>
              <QtyStepper value={qty} onChange={setQty} max={stock} />
            </View>
          ) : null}

          {/* A business browsing the shared catalog can copy this listing into
              its own store instead of buying it. */}
          {canClaim && !isOwnProduct ? (
            <Button
              title={claimed ? 'Already in your store' : claiming ? 'Adding…' : 'Add to my store'}
              variant="outline"
              full
              disabled={claimed}
              loading={claiming}
              onPress={() => claim(product.id)}
            />
          ) : null}

          <Divider style={styles.divider} />

          {/* ── Reviews ─────────────────────────────────────────────── */}
          <Text variant="heading">Reviews</Text>

          {!reviewsLoaded ? (
            <View style={styles.reviewSkeletons}>
              <Skeleton height={54} />
              <Skeleton height={54} />
            </View>
          ) : reviews.length === 0 ? (
            <Text variant="bodySm" tone="muted">No reviews yet — be the first!</Text>
          ) : (
            <>
              {reviews.slice(0, visibleReviews).map(r => (
                <View key={r.id} style={styles.review}>
                  <Avatar emoji={r.userAvatar} name={r.userName} size={34} />
                  <View style={styles.reviewBody}>
                    <Text variant="bodySm" weight="semibold">{r.userName}</Text>
                    <Stars value={r.rating} size={12} />
                    {r.comment ? <Text variant="bodySm" tone="muted">{r.comment}</Text> : null}
                  </View>
                </View>
              ))}
              {visibleReviews < reviews.length ? (
                <Button
                  title={`Show more (${reviews.length - visibleReviews})`}
                  variant="ghost"
                  size="sm"
                  onPress={() => setVisibleReviews(n => n + 3)}
                />
              ) : null}
            </>
          )}

          {user && !myReview ? (
            <View style={styles.writeReview}>
              <Text variant="subheading">Write a review</Text>
              <StarPicker value={myRating} onChange={setMyRating} />
              <Input
                placeholder="What did you think? (optional)"
                value={myComment}
                onChangeText={setMyComment}
                multiline
              />
              <Button
                title="Submit review"
                size="sm"
                disabled={!myRating}
                loading={reviewBusy}
                onPress={submitReview}
              />
            </View>
          ) : null}

          {/* ── Similar ─────────────────────────────────────────────── */}
          {similar.length > 0 ? (
            <>
              <Divider style={styles.divider} />
              <Text variant="heading">You may also like</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.rail}
              >
                {similar.map(p => (
                  <MiniProductCard
                    key={p.id}
                    product={p}
                    onPress={pid => router.push(`/product/${pid}`)}
                  />
                ))}
              </ScrollView>
            </>
          ) : null}
        </View>
      </Screen>

      {/* ── Pinned buy bar ─────────────────────────────────────────── */}
      {!isOwnProduct ? (
        <View style={[styles.buyBar, { paddingBottom: insets.bottom + space[3] }]}>
          <Button
            title="Add to Cart"
            variant="outline"
            style={styles.buyBtn}
            disabled={stock === 0}
            onPress={() => addToCart(product.id, qty)}
          />
          <Button
            title={stock === 0 ? 'Out of stock' : 'Buy Now'}
            style={styles.buyBtn}
            disabled={stock === 0}
            onPress={buyNow}
          />
        </View>
      ) : null}

      {/* ── Lightbox ───────────────────────────────────────────────── */}
      <Modal visible={lightbox} transparent animationType="fade" onRequestClose={() => setLightbox(false)}>
        <View style={styles.lightbox}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={() => setLightbox(false)}
            style={[styles.lightboxClose, { top: insets.top + space[3] }]}
          >
            <Icon name="close" size={26} color={colors.onPrimary} />
          </Pressable>
          <FlatList
            data={photos}
            keyExtractor={u => `lb-${u}`}
            horizontal
            pagingEnabled
            initialScrollIndex={photoIdx}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            showsHorizontalScrollIndicator={false}
            renderItem={({ item }) => (
              <Image source={{ uri: item }} style={{ width, flex: 1 }} contentFit="contain" />
            )}
          />
        </View>
      </Modal>
    </View>
  );
}

/* ── Small pieces ─────────────────────────────────────────────────── */

function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <View style={styles.stars}>
      {Array.from({ length: 5 }, (_, i) => (
        <Icon
          key={i}
          name={i < Math.round(value) ? 'star-filled' : 'star'}
          size={size}
          color={i < Math.round(value) ? colors.warning : colors.textLight}
        />
      ))}
    </View>
  );
}

function StarPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <View style={styles.stars}>
      {Array.from({ length: 5 }, (_, i) => (
        <Pressable
          key={i}
          accessibilityRole="button"
          accessibilityLabel={`${i + 1} star${i ? 's' : ''}`}
          hitSlop={6}
          onPress={() => onChange(i + 1)}
        >
          <Icon
            name={i < value ? 'star-filled' : 'star'}
            size={28}
            color={i < value ? colors.warning : colors.textLight}
          />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scrollPad: { paddingBottom: 120 },

  gallery: { height: 340 },
  photo: { flex: 1 },
  photoFallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  fallbackEmoji: { fontSize: 72, opacity: 0.35 },
  floatBtn: {
    position: 'absolute',
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.sm,
  },
  discountFloat: {
    position: 'absolute',
    bottom: space[4],
    left: space[4],
    backgroundColor: colors.danger,
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: 3,
  },
  dots: {
    position: 'absolute',
    bottom: space[3],
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.55)' },
  dotActive: { backgroundColor: colors.onPrimary, width: 16 },

  body: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    marginTop: -radius.lg,
    padding: layout.screenPadding,
    gap: space[2],
  },

  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  stars: { flexDirection: 'row', gap: 2 },

  priceRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space[2] },
  strike: { textDecorationLine: 'line-through' },

  tiers: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    overflow: 'hidden',
    marginVertical: space[1],
  },
  tierHead: { padding: space[3], backgroundColor: colors.surfaceAlt },
  tierRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  tierRowActive: { backgroundColor: colors.primaryLight },

  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },

  storeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    padding: space[3],
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
  },
  storeText: { flex: 1, minWidth: 0 },

  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space[2],
  },

  divider: { marginVertical: space[3] },

  reviewSkeletons: { gap: space[2] },
  review: { flexDirection: 'row', gap: space[3], paddingVertical: space[2] },
  reviewBody: { flex: 1, gap: 2 },

  writeReview: {
    gap: space[2],
    marginTop: space[3],
    padding: space[3],
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
  },

  rail: { gap: space[3], paddingVertical: space[2] },

  buyBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: space[3],
    paddingHorizontal: layout.screenPadding,
    paddingTop: space[3],
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    ...shadow.lg,
  },
  buyBtn: { flex: 1 },

  lightbox: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)' },
  lightboxClose: { position: 'absolute', right: space[4], zIndex: 10, padding: space[2] },
});
