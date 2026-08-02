/**
 * One product button on the till's grid.
 *
 * Deliberately a big square rather than a dense table row: the cashier is
 * looking at the customer, tapping by muscle memory, often one-handed with the
 * other hand on the goods. The photo and the price carry the recognition; the
 * name is secondary. A count badge appears the moment it is in the sale so a
 * double-tap is visible without opening the ticket.
 */

import React, { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { Text } from '@/ui';
import { getCategoryColor, hexToRgba } from '@/lib/data';
import { reliableImageSrc } from '@/lib/imageFallback';
import { colors, formatPrice, radius, shadow, space } from '@/theme';
import type { Product } from '@/lib/types';

export interface ProductTileProps {
  product: Product;
  stock: number;
  /** How many are already in the running sale. */
  inSale: number;
  onPress: (id: number) => void;
}

function ProductTileImpl({ product, stock, inSale, onPress }: ProductTileProps) {
  const [failed, setFailed] = useState(false);
  const raw = product.imageUrls?.length ? product.imageUrls[0] : product.imageUrl;
  const photo = raw ? (reliableImageSrc(raw) ?? raw) : null;
  const tint = hexToRgba(getCategoryColor(product.category), 0.12);
  const out = stock <= 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${product.name}, ${formatPrice(product.price)}, ${out ? 'out of stock' : `${stock} in stock`}`}
      accessibilityState={{ disabled: out }}
      disabled={out}
      onPress={() => onPress(product.id)}
      style={({ pressed }) => [
        styles.tile,
        inSale > 0 && styles.tileActive,
        out && styles.tileOut,
        pressed && { transform: [{ scale: 0.97 }] },
      ]}
    >
      <View style={[styles.media, { backgroundColor: tint }]}>
        {photo && !failed ? (
          <Image
            source={{ uri: photo }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={120}
            cachePolicy="memory-disk"
            onError={() => setFailed(true)}
          />
        ) : (
          <Text style={styles.placeholder}>📦</Text>
        )}
        {inSale > 0 ? (
          <View style={styles.count}>
            <Text variant="caption" weight="bold" tone="onPrimary">{inSale}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        <Text variant="caption" weight="semibold" numberOfLines={2}>{product.name}</Text>
        <Text variant="bodySm" weight="bold" tone="primary">{formatPrice(product.price)}</Text>
        <Text variant="caption" tone={out ? 'danger' : stock <= 10 ? 'warning' : 'muted'}>
          {out ? 'Out of stock' : `${stock} in stock`}
        </Text>
      </View>
    </Pressable>
  );
}

export const ProductTile = memo(ProductTileImpl);

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: 'transparent',
    overflow: 'hidden',
    ...shadow.sm,
  },
  tileActive: { borderColor: colors.primary },
  tileOut: { opacity: 0.45 },

  media: { height: 92, alignItems: 'center', justifyContent: 'center' },
  placeholder: { fontSize: 30 },
  count: {
    position: 'absolute',
    top: space[1],
    right: space[1],
    minWidth: 22,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  body: { padding: space[2], gap: 1 },
});

export default ProductTile;
