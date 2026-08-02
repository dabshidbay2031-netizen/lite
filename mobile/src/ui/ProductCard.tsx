import React, { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Text } from './Text';
import { Icon } from './Icon';
import { colors, radius, shadow, space, formatPrice } from '@/theme';
import { getCategoryColor, hexToRgba, discountPct } from '@/lib/data';
import { reliableImageSrc } from '@/lib/imageFallback';
import type { Product } from '@/lib/types';

export interface ProductCardProps {
  product: Product;
  isWishlisted: boolean;
  stock: number;
  /** Stable reference — pass `addToCart` from useApp() directly. */
  onAddToCart: (id: number) => void;
  /** Stable reference — pass `toggleWishlist` from useApp() directly. */
  onToggleWishlist: (id: number) => void;
  onPress: (id: number) => void;
  /** A business browsing the catalog: the action becomes "Add to Store". */
  canClaim?: boolean;
  isClaimed?: boolean;
  claiming?: boolean;
  onClaim?: (id: number) => void;
  /** Human-readable store area, from the store's GPS district. */
  storeDistrict?: string | null;
  storeOnlineOnly?: boolean;
  storeName?: string | null;
  storeVerified?: boolean;
}

/**
 * A product tile in the catalog grid. Port of components/ProductCard.tsx.
 *
 * MEMOISED, and deliberately given only primitives and stable callbacks — never
 * the whole AppContext. The catalog renders hundreds of these; if a card
 * subscribed to context, one cart tap would re-render every tile and the grid
 * would visibly stutter on a mid-range Android. Keep it that way.
 *
 * The web version has a swipeable multi-photo carousel inside the card. That is
 * intentionally not reproduced: a horizontal swipe inside a vertically
 * scrolling grid fights the scroll gesture on a touchscreen. The first photo is
 * shown here and the full gallery lives on the detail screen.
 */
function ProductCardImpl({
  product,
  isWishlisted,
  stock,
  onAddToCart,
  onToggleWishlist,
  onPress,
  canClaim = false,
  isClaimed = false,
  claiming = false,
  onClaim,
  storeDistrict = null,
  storeOnlineOnly = false,
  storeName = null,
  storeVerified = false,
}: ProductCardProps) {
  const [failed, setFailed] = useState(false);

  const color = getCategoryColor(product.category);
  const pct = discountPct(product.price, product.originalPrice);
  const outOfStock = stock <= 0;

  const rawPhoto = product.imageUrls?.length ? product.imageUrls[0] : product.imageUrl;
  const photo = rawPhoto ? (reliableImageSrc(rawPhoto) ?? rawPhoto) : null;

  const primaryLabel = canClaim
    ? (isClaimed ? 'In your store' : claiming ? 'Adding…' : 'Add to Store')
    : (outOfStock ? 'Out of stock' : 'Add to Cart');

  const primaryDisabled = canClaim ? (isClaimed || claiming) : outOfStock;

  const handlePrimary = () => {
    if (primaryDisabled) return;
    if (canClaim) onClaim?.(product.id);
    else onAddToCart(product.id);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={product.name}
      onPress={() => onPress(product.id)}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      <View style={[styles.media, { backgroundColor: hexToRgba(color, 0.12) }]}>
        {photo && !failed ? (
          <Image
            source={{ uri: photo }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={150}
            // expo-image caches to disk, which matters a great deal here: the
            // catalog is re-scrolled constantly and re-downloading photos on a
            // metered connection is the app's biggest avoidable data cost.
            cachePolicy="memory-disk"
            onError={() => setFailed(true)}
          />
        ) : (
          <Text style={styles.placeholder}>📦</Text>
        )}

        {pct > 0 ? (
          <View style={styles.discount}>
            <Text variant="caption" weight="bold" tone="onPrimary">-{pct}%</Text>
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          hitSlop={8}
          onPress={() => onToggleWishlist(product.id)}
          style={styles.wishlist}
        >
          <Icon
            name={isWishlisted ? 'heart-filled' : 'heart'}
            size={18}
            color={isWishlisted ? colors.danger : colors.textMuted}
          />
        </Pressable>

        {outOfStock ? (
          <View style={styles.soldOut}>
            <Text variant="caption" weight="bold" tone="onPrimary">SOLD OUT</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        <Text variant="bodySm" weight="semibold" numberOfLines={2} style={styles.name}>
          {product.name}
        </Text>

        {storeName ? (
          <View style={styles.storeRow}>
            <Text variant="caption" tone="muted" truncate style={styles.storeName}>
              {storeName}
            </Text>
            {storeVerified ? <Icon name="check" size={11} color={colors.success} strokeWidth={3} /> : null}
          </View>
        ) : null}

        {storeOnlineOnly ? (
          <Text variant="caption" tone="light">🌐 Online store</Text>
        ) : storeDistrict ? (
          <Text variant="caption" tone="light" truncate>📍 {storeDistrict}</Text>
        ) : null}

        <View style={styles.priceRow}>
          <Text variant="price" tone="primary">{formatPrice(product.price)}</Text>
          {pct > 0 ? (
            <Text variant="caption" tone="light" style={styles.strike}>
              {formatPrice(product.originalPrice)}
            </Text>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={primaryDisabled}
          onPress={handlePrimary}
          style={({ pressed }) => [
            styles.action,
            primaryDisabled && styles.actionDisabled,
            pressed && !primaryDisabled && { opacity: 0.85 },
          ]}
        >
          <Text variant="caption" weight="bold" tone={primaryDisabled ? 'muted' : 'onPrimary'}>
            {primaryLabel}
          </Text>
        </Pressable>
      </View>
    </Pressable>
  );
}

export const ProductCard = memo(ProductCardImpl);

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: 'hidden',
    ...shadow.sm,
  },
  cardPressed: { opacity: 0.92, transform: [{ scale: 0.985 }] },

  media: { aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  placeholder: { fontSize: 40 },
  discount: {
    position: 'absolute',
    top: space[2],
    left: space[2],
    backgroundColor: colors.danger,
    borderRadius: radius.pill,
    paddingHorizontal: space[2],
    paddingVertical: 2,
  },
  wishlist: {
    position: 'absolute',
    top: space[2],
    right: space[2],
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  soldOut: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingVertical: space[1],
    backgroundColor: 'rgba(15,23,42,0.72)',
    alignItems: 'center',
  },

  body: { padding: space[3], gap: space[1] },
  name: { minHeight: 38 },
  storeRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  storeName: { flexShrink: 1 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: space[2], marginTop: 2 },
  strike: { textDecorationLine: 'line-through' },

  action: {
    marginTop: space[2],
    backgroundColor: colors.primary,
    borderRadius: radius.sm,
    paddingVertical: space[2],
    alignItems: 'center',
  },
  actionDisabled: { backgroundColor: colors.borderLight },
});

export default ProductCard;
