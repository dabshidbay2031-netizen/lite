/** Shared shapes for the till's sub-components. */

import type { CartItem, PaymentMethod, Product } from '@/lib/types';

/**
 * One line of the running sale, already priced.
 *
 * `unit` is computed ONCE in the till screen with `unitPriceFor()` from
 * lib/tierPricing — the same function /api/orders prices with — and passed down.
 * No child re-derives money, so the ticket, the payment sheet and the receipt
 * can never disagree with each other or with the server.
 */
export interface PosLine {
  item: CartItem;
  product: Product | undefined;
  /** Unit price at this quantity, tier-adjusted. */
  unit: number;
  /** unit × qty, rounded to cents. */
  lineTotal: number;
}

/** A cart set aside mid-sale so the next customer can be served. */
export interface ParkedCart {
  id: string;
  label: string;
  savedAt: string;
  items: CartItem[];
}

/** One leg of a split payment. Amount stays a string while being typed. */
export interface Split {
  method: PaymentMethod;
  amount: string;
}

/** Register behaviour configured in Settings → Point of Sale. */
export interface PosSettings {
  defaultPayment: PaymentMethod;
  requireCustomerName: boolean;
  autoPrint: boolean;
}
