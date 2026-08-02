/**
 * Checkout — no shop in the path.
 *
 * PORT OF: views/CheckoutView.tsx
 *
 * Reached by "Buy Now" on a product, and by the cart when a group has no
 * supplier attached. The whole screen lives in CheckoutFlow so this route and
 * /checkout/[shopId] are the same code with a different scope; see the notes
 * there for how the shop is inferred when the path does not name one.
 */

import React from 'react';
import { CheckoutFlow } from '@/components/checkout/CheckoutFlow';

export default function CheckoutScreen() {
  return <CheckoutFlow routeShopId={null} />;
}
