/**
 * Checkout — scoped to one store.
 *
 * PORT OF: views/CheckoutView.tsx
 *
 * This is where /cart sends every shop group: one order belongs to one store,
 * so only that store's cart items are priced, charged and cleared here. The
 * implementation is shared with /checkout — see CheckoutFlow.
 */

import React from 'react';
import { useLocalSearchParams } from 'expo-router';

import { CheckoutFlow } from '@/components/checkout/CheckoutFlow';

export default function ShopCheckoutScreen() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>();

  // A junk path segment must not silently become "the whole cart" — that would
  // charge the shopper for other stores' items too. Fall back to null, which
  // makes CheckoutFlow infer the shop only when the cart is unambiguous.
  const parsed = parseInt(shopId ?? '', 10);

  return <CheckoutFlow routeShopId={Number.isFinite(parsed) ? parsed : null} />;
}
