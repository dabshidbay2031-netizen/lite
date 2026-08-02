/**
 * Wishlist.
 *
 * PORT OF: views/WishlistView.tsx
 */

import React, { useMemo } from 'react';
import { FlatList } from 'react-native';
import { useRouter } from 'expo-router';

import { EmptyState, ProductCard, Screen, useBottomSpacing } from '@/ui';
import { AppHeader } from '@/components/AppHeader';
import { GridCell, GRID_COLUMNS, gridContentPadding } from '@/components/browse/grid';
import { useStoreMeta, storePropsFor } from '@/components/browse/useStoreMeta';
import { useApp } from '@/context/AppContext';
import { useClaimProduct } from '@/lib/useClaimProduct';

export default function WishlistScreen() {
  const router = useRouter();
  const bottom = useBottomSpacing();
  const { state, addToCart, toggleWishlist, getStock } = useApp();
  const { canClaim, claim, isMine, claimingId } = useClaimProduct();

  const meta = useStoreMeta(state.suppliers);

  // Preserve the order items were added — most recently saved first.
  const items = useMemo(() => {
    const byId = new Map(state.products.map(p => [p.id, p]));
    return [...state.wishlist]
      .reverse()
      .map(id => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => !!p);
  }, [state.wishlist, state.products]);

  return (
    <Screen>
      <AppHeader
        title="❤️ Wishlist"
        subtitle={`${items.length} ${items.length === 1 ? 'item' : 'items'}`}
        back={false}
      />

      <FlatList
        data={items}
        keyExtractor={p => String(p.id)}
        numColumns={GRID_COLUMNS}
        contentContainerStyle={{ ...gridContentPadding, paddingBottom: bottom }}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <EmptyState
            emoji="🤍"
            title="Your wishlist is empty"
            message="Tap the heart on any product to save it here."
            actionLabel="Browse products"
            onAction={() => router.replace('/')}
          />
        }
        renderItem={({ item }) => (
          <GridCell>
            <ProductCard
              product={item}
              isWishlisted
              stock={getStock(item.id)}
              onAddToCart={addToCart}
              onToggleWishlist={toggleWishlist}
              onPress={id => router.push(`/product/${id}`)}
              canClaim={canClaim}
              isClaimed={canClaim && isMine(item.id)}
              claiming={claimingId === item.id}
              onClaim={claim}
              {...storePropsFor(meta, item)}
            />
          </GridCell>
        )}
      />
    </Screen>
  );
}
