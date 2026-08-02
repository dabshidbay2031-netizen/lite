/**
 * Cart.
 *
 * PORT OF: components/CartDrawer.tsx
 *
 * On the web this is a slide-out drawer over whatever page you were on. Here it
 * is a real screen: a drawer that covers most of a phone is just a screen with
 * extra gesture ambiguity, and a pushed route gets the back button and the
 * swipe-back gesture for free.
 *
 * Items stay GROUPED BY SHOP and each shop checks out separately — that is a
 * property of the marketplace, not of the drawer, so it carries over exactly.
 * One order belongs to one store: its payout, its delivery and its platform fee
 * all settle against that store.
 */

import React, { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Button, EmptyState, Icon, QtyStepper, Screen, Text } from '@/ui';
import { AppHeader, HeaderAction } from '@/components/AppHeader';
import { useApp } from '@/context/AppContext';
import { reliableImageSrc } from '@/lib/imageFallback';
import { getCategoryColor, hexToRgba } from '@/lib/data';
import { colors, formatPrice, layout, radius, shadow, space } from '@/theme';
import type { Product } from '@/lib/types';

/** A cart's items grouped by the shop that sells them. */
interface ShopGroup {
  shopId: number | null;
  shopName: string;
  shopIcon: string;
  verified: boolean;
  items: { id: number; qty: number }[];
  subtotal: number;
}

export default function CartScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, removeFromCart, changeQty, clearCart, getStock } = useApp();
  const { cart, products, suppliers } = state;

  const groups = useMemo<ShopGroup[]>(() => {
    const byShop = new Map<number | null, ShopGroup>();
    for (const item of cart) {
      const p = products.find(x => x.id === item.id);
      if (!p) continue;
      const shopId = p.supplierId ?? null;
      const sup = shopId != null ? suppliers.find(s => s.id === shopId) : null;
      let g = byShop.get(shopId);
      if (!g) {
        g = {
          shopId,
          shopName: sup?.name ?? 'Hamar Mall',
          shopIcon: sup?.icon ?? '🏪',
          verified: !!sup?.verified,
          items: [],
          subtotal: 0,
        };
        byShop.set(shopId, g);
      }
      g.items.push(item);
      g.subtotal += p.price * item.qty;
    }
    return Array.from(byShop.values());
  }, [cart, products, suppliers]);

  const totalCount = cart.reduce((n, i) => n + i.qty, 0);
  const grandTotal = groups.reduce((n, g) => n + g.subtotal, 0);

  const goCheckout = (shopId: number | null) => {
    // A null-shop group (catalog items with no supplier) uses the plain route.
    router.push(shopId != null ? `/checkout/${shopId}` : '/checkout');
  };

  if (cart.length === 0) {
    return (
      <Screen>
        <AppHeader title="Cart" />
        <EmptyState
          emoji="🛒"
          title="Your cart is empty"
          message="Browse the marketplace and add something you like."
          actionLabel="Start shopping"
          onAction={() => router.replace('/')}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <AppHeader
        title={`Cart (${totalCount} ${totalCount === 1 ? 'item' : 'items'})`}
        actions={<HeaderAction icon="trash" label="Clear cart" onPress={clearCart} />}
      />

      <FlatList
        data={groups}
        keyExtractor={g => String(g.shopId ?? 'none')}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + space[6] }]}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          groups.length > 1 ? (
            <View style={styles.hint}>
              <Text variant="bodySm" tone="muted">
                🛍️ Your cart has items from {groups.length} shops. Each shop is
                checked out separately.
              </Text>
            </View>
          ) : null
        }
        renderItem={({ item: g }) => (
          <View style={styles.group}>
            <Pressable
              accessibilityRole="button"
              disabled={g.shopId == null}
              onPress={() => g.shopId != null && router.push(`/store/${g.shopId}`)}
              style={styles.groupHeader}
            >
              <Avatar emoji={g.shopIcon} name={g.shopName} size={26} shape="rounded" verified={g.verified} />
              <Text variant="subheading" truncate style={styles.groupName}>{g.shopName}</Text>
              <Text variant="subheading" tone="primary">{formatPrice(g.subtotal)}</Text>
            </Pressable>

            {g.items.map(item => {
              const p = products.find(x => x.id === item.id);
              if (!p) return null;
              return (
                <CartRow
                  key={item.id}
                  product={p}
                  qty={item.qty}
                  stock={getStock(p.id)}
                  onOpen={() => router.push(`/product/${p.id}`)}
                  onChange={next => changeQty(p.id, next - item.qty)}
                  onRemove={() => removeFromCart(p.id)}
                />
              );
            })}

            <Button
              title={`Checkout · ${formatPrice(g.subtotal)}`}
              full
              onPress={() => goCheckout(g.shopId)}
              style={styles.groupCta}
            />
          </View>
        )}
        ListFooterComponent={
          groups.length > 1 ? (
            <View style={styles.grandTotal}>
              <Text variant="bodySm" tone="muted">Cart total across all shops</Text>
              <Text variant="heading" tone="primary">{formatPrice(grandTotal)}</Text>
            </View>
          ) : null
        }
      />
    </Screen>
  );
}

function CartRow({
  product,
  qty,
  stock,
  onOpen,
  onChange,
  onRemove,
}: {
  product: Product;
  qty: number;
  stock: number;
  onOpen: () => void;
  onChange: (next: number) => void;
  onRemove: () => void;
}) {
  const raw = product.imageUrls?.length ? product.imageUrls[0] : product.imageUrl;
  const photo = raw ? (reliableImageSrc(raw) ?? raw) : null;
  const tint = hexToRgba(getCategoryColor(product.category), 0.12);

  // Stock can fall below what is already in the cart — another shopper bought
  // some, or the seller adjusted it. Say so here rather than letting checkout
  // reject the order with no explanation.
  const overStock = qty > stock;

  return (
    <View style={styles.row}>
      <Pressable onPress={onOpen} style={[styles.thumb, { backgroundColor: tint }]}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.thumbImg} contentFit="cover" cachePolicy="memory-disk" />
        ) : (
          <Text style={styles.thumbEmoji}>📦</Text>
        )}
      </Pressable>

      <View style={styles.rowBody}>
        <Pressable onPress={onOpen}>
          <Text variant="bodySm" weight="semibold" numberOfLines={2}>{product.name}</Text>
        </Pressable>
        <Text variant="bodySm" weight="bold" tone="primary">
          {formatPrice(product.price * qty)}
        </Text>
        {overStock ? (
          <Text variant="caption" tone="danger">
            Only {stock} left — reduce the quantity to continue
          </Text>
        ) : null}
        <View style={styles.rowControls}>
          <QtyStepper value={qty} onChange={onChange} max={Math.max(stock, 1)} size="sm" />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${product.name}`}
            hitSlop={8}
            onPress={onRemove}
            style={styles.removeBtn}
          >
            <Icon name="trash" size={17} color={colors.textMuted} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: layout.screenPadding, gap: space[4] },

  hint: {
    backgroundColor: colors.primaryLight,
    borderRadius: radius.md,
    padding: space[3],
    marginBottom: space[1],
  },

  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space[3],
    gap: space[2],
    ...shadow.sm,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingBottom: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  groupName: { flex: 1, minWidth: 0 },
  groupCta: { marginTop: space[1] },

  row: { flexDirection: 'row', gap: space[3], paddingVertical: space[2] },
  thumb: {
    width: 62,
    height: 62,
    borderRadius: radius.sm,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImg: { width: '100%', height: '100%' },
  thumbEmoji: { fontSize: 26 },
  rowBody: { flex: 1, gap: 3, minWidth: 0 },
  rowControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: space[1],
  },
  removeBtn: {
    width: layout.touchTarget,
    height: 34,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },

  grandTotal: {
    marginTop: space[2],
    padding: space[4],
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    alignItems: 'center',
    gap: 2,
    ...shadow.sm,
  },
});
