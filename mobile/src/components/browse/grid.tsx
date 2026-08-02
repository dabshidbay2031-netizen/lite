/**
 * Small building blocks the three catalog grids share: the two-column cell
 * wrapper, the loading skeleton, a section header, and the compact card used by
 * the horizontal "Best Sellers" / "Similar products" rails.
 */

import React, { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { Skeleton, Text } from '@/ui';
import { colors, formatPrice, layout, radius, shadow, space } from '@/theme';
import { getCategoryColor, hexToRgba } from '@/lib/data';
import { reliableImageSrc } from '@/lib/imageFallback';
import type { Product } from '@/lib/types';

/** Two columns everywhere. Cell padding + list padding make one even gutter. */
export const GRID_COLUMNS = 2;
export const GRID_GUTTER = space[2];

/** Wraps one grid item so `numColumns` cells get an even gutter on all sides. */
export function GridCell({ children }: { children: React.ReactNode }) {
  return <View style={styles.cell}>{children}</View>;
}

/** Padding for a FlashList rendering `GridCell`s — pairs with the cell padding. */
export const gridContentPadding = {
  paddingHorizontal: layout.screenPadding - GRID_GUTTER,
} as const;

/* ── Section header ───────────────────────────────────────────────── */

export function SectionHeader({ title, meta }: { title: string; meta?: string }) {
  return (
    <View style={styles.sectionHeader}>
      <Text variant="heading" style={styles.sectionTitle}>{title}</Text>
      {meta ? <Text variant="caption" tone="muted">{meta}</Text> : null}
    </View>
  );
}

/* ── Loading skeleton ─────────────────────────────────────────────── */

/**
 * A grid of card-shaped placeholders. Deliberately not a spinner: the shape of
 * what is coming is known, so the screen doesn't reflow when the catalog lands,
 * and on the slow connections this app's users are on the wait feels shorter.
 */
export function ProductGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <View style={styles.skeletonGrid}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={styles.skeletonCell}>
          <View style={styles.skeletonCard}>
            <Skeleton height={150} radius={0} />
            <View style={styles.skeletonBody}>
              <Skeleton height={13} />
              <Skeleton height={11} width="60%" />
              <Skeleton height={30} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

/* ── Compact card for the horizontal rails ────────────────────────── */

export interface MiniProductCardProps {
  product: Product;
  onPress: (id: number) => void;
}

function MiniProductCardImpl({ product, onPress }: MiniProductCardProps) {
  const [failed, setFailed] = useState(false);
  const raw = product.imageUrls?.length ? product.imageUrls[0] : product.imageUrl;
  const photo = raw ? (reliableImageSrc(raw) ?? raw) : null;
  const tint = hexToRgba(getCategoryColor(product.category), 0.12);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={product.name}
      onPress={() => onPress(product.id)}
      style={({ pressed }) => [styles.mini, pressed && { opacity: 0.9 }]}
    >
      <View style={[styles.miniMedia, { backgroundColor: tint }]}>
        {photo && !failed ? (
          <Image
            source={{ uri: photo }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={150}
            cachePolicy="memory-disk"
            onError={() => setFailed(true)}
          />
        ) : (
          <Text style={styles.miniPlaceholder}>📦</Text>
        )}
      </View>
      <View style={styles.miniBody}>
        <Text variant="caption" weight="semibold" numberOfLines={2}>{product.name}</Text>
        <Text variant="bodySm" weight="bold" tone="primary">{formatPrice(product.price)}</Text>
      </View>
    </Pressable>
  );
}

export const MiniProductCard = memo(MiniProductCardImpl);

const styles = StyleSheet.create({
  cell: { flex: 1, padding: GRID_GUTTER },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space[3],
    paddingHorizontal: layout.screenPadding,
    paddingTop: space[4],
    paddingBottom: space[2],
  },
  sectionTitle: { flexShrink: 1 },

  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: layout.screenPadding - GRID_GUTTER,
  },
  // `flex: 1` is what FlashList's own column layout expects; a plain wrapping
  // row needs an explicit half-width instead.
  skeletonCell: { width: '50%', padding: GRID_GUTTER },
  skeletonCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: 'hidden',
    ...shadow.sm,
  },
  skeletonBody: { padding: space[3], gap: space[2] },

  mini: {
    width: 140,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: 'hidden',
    ...shadow.sm,
  },
  miniMedia: { height: 110, alignItems: 'center', justifyContent: 'center' },
  miniPlaceholder: { fontSize: 32 },
  miniBody: { padding: space[2], gap: 2 },
});
