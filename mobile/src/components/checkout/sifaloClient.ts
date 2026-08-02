/**
 * Client for the payment + order routes, shared by the checkout screen and the
 * Sifalo deep-link return screen so the two can never disagree about what a
 * given gateway reply means.
 *
 * Sifalo itself is NEVER called from the app — the credentials are server-side
 * only (see lib/payments/sifalo.ts). Everything here goes through
 * /api/payments/sifalo/* and /api/orders.
 *
 * THE ONE RULE ENCODED HERE: "we could not ask" is not "it failed".
 * A rate-limited verify, a dropped socket or an expired 20s budget tells us
 * nothing about whether the buyer's wallet was debited. Those all resolve to
 * `pending`, which the UI surfaces as an unresolved payment with its reference
 * on screen — never as a failure a shopper might pay twice to "fix".
 */

import { authHeaders } from '@/lib/clientAuth';

export type SifaloStatus = 'success' | 'pending' | 'failed';

export interface SifaloResponse {
  status: SifaloStatus;
  /** Sifalo's transaction id — the reference support reconciles against. */
  sid: string | null;
  message: string;
}

/** How long to leave between verify polls. The buyer is approving a USSD prompt. */
export const POLL_DELAY_MS = 2500;
/** Poll budget for a fresh charge, matching the web checkout. */
export const POLL_ATTEMPTS = 5;

export const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

function normalize(body: unknown, fallback: string): SifaloResponse {
  const b = (body ?? {}) as Record<string, unknown>;
  const status = b.status === 'success' ? 'success' : b.status === 'pending' ? 'pending' : 'failed';
  return {
    status,
    sid: b.sid != null ? String(b.sid) : null,
    message: typeof b.message === 'string' && b.message ? b.message : fallback,
  };
}

/**
 * Start a wallet debit. `account` is the full MSISDN (252…), `amount` is what
 * the buyer confirmed on screen.
 *
 * A transport failure here does NOT mean nothing was charged — the request may
 * well have reached the gateway. It resolves to `pending` so the caller polls
 * verify by `orderId` instead of telling the buyer their payment failed.
 */
export async function initiateSifalo(input: {
  account: string;
  gateway: string;
  amount: number;
  orderId: string;
}): Promise<SifaloResponse> {
  try {
    const res = await fetch('/api/payments/sifalo/initiate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify({
        account: input.account,
        gateway: input.gateway,
        amount: Number(input.amount.toFixed(2)),
        orderId: input.orderId,
      }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      // A rejected REQUEST (bad input, rate limit) means no charge was ever
      // raised — this one really is a failure, and saying so lets the buyer
      // fix the number and retry immediately.
      const err = (body as { error?: string } | null)?.error;
      return { status: 'failed', sid: null, message: err ?? 'Payment could not be started.' };
    }
    return normalize(body, 'Waiting for you to approve the request on your phone.');
  } catch {
    return { status: 'pending', sid: null, message: 'The request was sent but we lost the connection.' };
  }
}

/** Check a charge. Unknown outcomes stay `pending` — see the note at the top. */
export async function verifySifalo(input: { sid?: string | null; orderId?: string | null }): Promise<SifaloResponse> {
  try {
    const res = await fetch('/api/payments/sifalo/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify({ sid: input.sid ?? undefined, orderId: input.orderId ?? undefined }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        status: 'pending',
        sid: input.sid ?? null,
        message: 'We could not reach the payment gateway.',
      };
    }
    const r = normalize(body, '');
    return { ...r, sid: r.sid ?? input.sid ?? null };
  } catch {
    return { status: 'pending', sid: input.sid ?? null, message: 'We could not reach the payment gateway.' };
  }
}

/**
 * Poll verify until the charge settles or the attempt budget runs out.
 * A still-`pending` result at the end is the "timeout" case the UI must show
 * as unresolved.
 */
export async function pollSifalo(
  input: { sid: string | null; orderId: string },
  attempts = POLL_ATTEMPTS,
  isAlive: () => boolean = () => true,
): Promise<SifaloResponse> {
  let last: SifaloResponse = { status: 'pending', sid: input.sid, message: '' };
  for (let i = 0; i < attempts; i++) {
    await wait(POLL_DELAY_MS);
    if (!isAlive()) return last;
    last = await verifySifalo({ sid: last.sid ?? input.sid, orderId: input.orderId });
    if (last.status !== 'pending') return last;
  }
  return last;
}

/* ── Orders ───────────────────────────────────────────────────────── */

export interface PlacedOrder {
  id: string;
  subtotal: number;
  discount: number;
  total: number;
}

export interface OrderPayload {
  customerName: string;
  customerPhone: string;
  userId: string | null;
  items: { id: number; qty: number }[];
  couponCode: string | null;
  supplierId: number | null;
  notes: string | null;
}

/**
 * Create the order. The SERVER prices it from the database, validates and
 * consumes the coupon, generates the id and decrements stock atomically — we
 * only describe what is being bought.
 *
 * `idempotencyKey` is stable for the whole checkout attempt: a double tap, or a
 * retry after a blip, replays the same key and the server hands back the order
 * it already created rather than charging the shopper's stock twice.
 *
 * Throws with a human-readable message; the caller is responsible for treating
 * a failure AFTER a confirmed charge as unresolved rather than as "not paid".
 */
export async function placeOrder(payload: OrderPayload, idempotencyKey: string): Promise<PlacedOrder> {
  const res = await fetch('/api/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      ...(await authHeaders()),
    },
    body: JSON.stringify({ ...payload, paymentMethod: 'sifalo' }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body as { error?: string } | null)?.error ?? 'Your order could not be recorded.');
  }
  return (await res.json()) as PlacedOrder;
}
