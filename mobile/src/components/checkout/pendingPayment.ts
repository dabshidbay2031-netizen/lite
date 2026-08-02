/**
 * The checkout payload stashed on disk while a Sifalo charge is in flight.
 *
 * WHY IT IS WRITTEN BEFORE THE CHARGE, NOT AFTER
 * The order is only created once the wallet debit is CONFIRMED, so the window
 * between "money left the buyer's wallet" and "we recorded an order" is the one
 * moment where a dropped connection — or Android killing a backgrounded app
 * while the shopper is approving the USSD prompt — loses the sale silently.
 * With this stash, `/payment/sifalo-return` can finish the job from a cold
 * start: verify the sid, place the order, clear the right items.
 *
 * The key and the base fields match the web app's `mg_sifalo_pending`, so a
 * stash written by either client is readable by the other. `localStorage` here
 * is the synchronous shim in lib/compat/storage.ts.
 */

export interface PendingPayment {
  /** Our own reference sent to Sifalo as `order_id` — verify accepts it too. */
  ref: string;
  /** Sifalo's transaction id, once the charge has been initiated. */
  sid: string | null;
  /** Which store this checkout belongs to — only its items get cleared. */
  shopId: number | null;
  name: string;
  phone: string;
  items: { id: number; qty: number }[];
  couponCode: string | null;
  deliveryNote: string | null;
  userId: string | null;
  /** What the buyer was charged, for the confirmation screen. */
  amount: number | null;
  /** Replayed on the order POST so a resumed checkout can't create a 2nd order. */
  idempotencyKey: string | null;
  createdAt: number;
}

const PENDING_KEY = 'mg_sifalo_pending';

/**
 * Older than this and we refuse to act on it. A stash left behind by an
 * abandoned checkout must never turn into a surprise order days later — by then
 * prices, stock and the shopper's intent have all moved on.
 */
const MAX_AGE_MS = 2 * 60 * 60 * 1000;

export function writePendingPayment(p: PendingPayment): void {
  try { localStorage.setItem(PENDING_KEY, JSON.stringify(p)); } catch { /* storage full */ }
}

export function clearPendingPayment(): void {
  try { localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
}

/** The stash, or null when there isn't one, it is unusable, or it is stale. */
export function readPendingPayment(): PendingPayment | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;

    const p = JSON.parse(raw) as Partial<PendingPayment>;
    if (!p || !Array.isArray(p.items) || p.items.length === 0) return null;

    const createdAt = typeof p.createdAt === 'number' ? p.createdAt : 0;
    if (createdAt && Date.now() - createdAt > MAX_AGE_MS) {
      clearPendingPayment();
      return null;
    }

    return {
      ref:            String(p.ref ?? ''),
      sid:            p.sid ? String(p.sid) : null,
      shopId:         typeof p.shopId === 'number' ? p.shopId : null,
      name:           String(p.name ?? ''),
      phone:          String(p.phone ?? ''),
      items:          p.items.map(i => ({ id: Number(i.id), qty: Number(i.qty) })),
      couponCode:     p.couponCode ? String(p.couponCode) : null,
      deliveryNote:   p.deliveryNote ? String(p.deliveryNote) : null,
      userId:         p.userId ? String(p.userId) : null,
      amount:         typeof p.amount === 'number' ? p.amount : null,
      idempotencyKey: p.idempotencyKey ? String(p.idempotencyKey) : null,
      createdAt:      createdAt || Date.now(),
    };
  } catch {
    return null;
  }
}
