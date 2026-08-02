/**
 * Checkout — the whole screen, shared by `/checkout` and `/checkout/[shopId]`.
 *
 * PORT OF: views/CheckoutView.tsx
 *
 * ONE ORDER BELONGS TO ONE STORE. The cart groups by shop and checks out one
 * shop at a time, because the payout, the delivery and the platform fee all
 * settle against that store. `routeShopId` is what /cart pushes; the plain
 * /checkout route (Buy Now) infers the shop when every item happens to come
 * from the same one, so the order is still attributed correctly.
 *
 * MONEY IS NOT COMPUTED HERE. Tier (wholesale) unit prices come from
 * lib/tierPricing and the 3% platform fee from lib/fees — the same two modules
 * /api/orders prices the sale with. Anything hand-rolled would drift from what
 * the server actually charges, which is the one bug class this screen cannot
 * afford.
 *
 * PAYMENT IS ALWAYS VISIBLE. Four outcomes, four screens: pending, success,
 * failed, and unresolved. The last one — charge neither confirmed nor refused
 * before we ran out of attempts — is the common case on a flaky connection and
 * the one a shopper panics about, so it gets the transaction reference on
 * screen, a "Check again" button, and wording that never claims the money
 * stayed put when we do not know that.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';

import { AppHeader } from '@/components/AppHeader';
import { DistrictField, DistrictSheet } from '@/components/checkout/DistrictSheet';
import { PaymentResult } from '@/components/checkout/PaymentResult';
import { clearPendingPayment, writePendingPayment } from '@/components/checkout/pendingPayment';
import { useCartRemoval } from '@/components/checkout/useCartRemoval';
import {
  initiateSifalo, placeOrder, pollSifalo, type PlacedOrder,
} from '@/components/checkout/sifaloClient';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { authHeaders } from '@/lib/clientAuth';
import { getCategoryColor, hexToRgba } from '@/lib/data';
import { computePlatformFee, PLATFORM_FEE_LABEL } from '@/lib/fees';
import { reliableImageSrc } from '@/lib/imageFallback';
import { lineTotalFor, unitPriceFor } from '@/lib/tierPricing';
import type { Product, SifaloGateway } from '@/lib/types';
import { Avatar, Button, EmptyState, Icon, Input, Screen, Text } from '@/ui';
import { colors, formatPrice, layout, radius, shadow, space } from '@/theme';

/** Sifalo wallet options → the gateway id /api/payments/sifalo/initiate takes. */
const SIFALO_WALLETS: { id: SifaloGateway; label: string; hint: string }[] = [
  { id: 'waafi',    label: 'EVC Plus / ZAAD / SAHAL', hint: 'Waafi wallets' },
  { id: 'edahab',   label: 'eDahab',                  hint: 'Somtel' },
  { id: 'pbwallet', label: 'Premier Wallet',          hint: 'USD only' },
];

/**
 * Cash is deliberately NOT offered online. It skips the platform fee and cannot
 * be verified before the goods leave the store; cash stays available in person,
 * through the POS till. This matches the web checkout exactly.
 */
const PAY_METHOD = 'sifalo';

/** VAT on items a seller listed ex-VAT (`taxMode: 'excluded'`). */
const VAT_RATE = 0.05;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** One priced cart line. `unit` is tier-adjusted, so `total` is what is charged. */
interface Line {
  product: Product;
  qty: number;
  unit: number;
  total: number;
}

type Phase = 'form' | 'pending' | 'success' | 'failed' | 'unresolved';

export interface CheckoutFlowProps {
  /** The store from the route. Null on the plain /checkout route. */
  routeShopId: number | null;
}

export function CheckoutFlow({ routeShopId }: CheckoutFlowProps) {
  const router = useRouter();
  const { state, setPaymentMethod, setPaymentState, reloadProducts, toast } = useApp();
  const { user } = useAuth();
  const removeItems = useCartRemoval();
  const { cart, products, suppliers } = state;

  /**
   * Stable for the life of this screen. A double-tapped Pay button, or a retry
   * after a network blip, replays the SAME key — the server then returns the
   * order it already created instead of placing a second one. Disabling the
   * button never covered the blip-and-retry case.
   */
  const checkoutKey = useRef(`ck-${Date.now()}-${Math.random().toString(16).slice(2)}`).current;

  /** Polling must stop touching state once the screen is gone. */
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  /* ── Which shop are we checking out ─────────────────────────────── */

  // Buy Now lands on the plain route with no shop in the path. When every item
  // in the cart belongs to one store, that IS the store — so the order still
  // reaches the right seller's dashboard.
  const shopId = useMemo<number | null>(() => {
    if (routeShopId != null) return routeShopId;
    const ids = new Set<number | null>();
    for (const item of cart) {
      const p = products.find(x => x.id === item.id);
      ids.add(p?.supplierId ?? null);
    }
    if (ids.size === 1) return ids.values().next().value ?? null;
    return null;
  }, [routeShopId, cart, products]);

  const shop = shopId != null ? suppliers.find(s => s.id === shopId) : undefined;
  const shopName = shop?.name ?? 'Hamar Mall';
  // An internet-only store has no shopfront, so pickup is not an option.
  const onlineOnly = !!shop?.onlineOnly;

  const shopCart = useMemo(() => {
    if (shopId == null) return cart;
    return cart.filter(item => {
      const p = products.find(x => x.id === item.id);
      return (p?.supplierId ?? null) === shopId;
    });
  }, [cart, products, shopId]);

  /* ── Form state ─────────────────────────────────────────────────── */

  const [name, setName] = useState('');
  const [fulfillment, setFulfillment] = useState<'delivery' | 'pickup'>('delivery');
  const [district, setDistrict] = useState('');
  const [districtOpen, setDistrictOpen] = useState(false);
  const [addressNotes, setAddressNotes] = useState('');

  const [gateway, setGateway] = useState<SifaloGateway>('waafi');
  const [account, setAccount] = useState('');

  const [couponCode, setCouponCode] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [couponMessage, setCouponMessage] = useState('');
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string } | null>(null);

  /** Field-level errors, raised on a failed Pay attempt. */
  const [errors, setErrors] = useState<{ name?: string; district?: string; account?: string }>({});

  /* ── Payment state ──────────────────────────────────────────────── */

  const [phase, setPhase] = useState<Phase>('form');
  const [resultMessage, setResultMessage] = useState('');
  const [charge, setCharge] = useState<{ ref: string; sid: string | null } | null>(null);
  const [order, setOrder] = useState<PlacedOrder | null>(null);
  const [rechecking, setRechecking] = useState(false);

  // Pre-fill from the profile. The wallet number is stored E.164; the field
  // holds the local part because the +252 prefix is fixed and shown beside it.
  useEffect(() => {
    if (user?.displayName) setName(n => n || user.displayName!);
    if (user?.phoneNumber) {
      setAccount(a => a || user.phoneNumber!.replace(/\D/g, '').replace(/^252/, ''));
    }
  }, [user]);

  // The receipt and the order row both read the global method.
  useEffect(() => { setPaymentMethod(PAY_METHOD); }, [setPaymentMethod]);

  // Leaving mid-flow must not strand a stale 'pending' badge on other screens.
  useEffect(() => () => { setPaymentState('idle'); }, [setPaymentState]);

  /* ── Money ──────────────────────────────────────────────────────── */

  const lines = useMemo<Line[]>(() => shopCart.flatMap(item => {
    const p = products.find(x => x.id === item.id);
    if (!p) return [];
    return [{
      product: p,
      qty: item.qty,
      // Wholesale tiers: the unit price depends on how many are bought, and the
      // server prices the sale the same way.
      unit: unitPriceFor(p.price, p.priceTiers, item.qty),
      total: lineTotalFor(p.price, p.priceTiers, item.qty),
    }];
  }), [shopCart, products]);

  const subtotal = round2(lines.reduce((n, l) => n + l.total, 0));
  const vatAmount = round2(lines.reduce(
    (n, l) => (l.product.taxMode === 'excluded' ? n + l.total * VAT_RATE : n), 0));

  // 3% platform fee — online payments only, skipped per-product when the store
  // opted to absorb it. /api/orders recomputes this and is authoritative; this
  // is what the buyer sees before confirming, and it must be the same number.
  const fee = computePlatformFee(
    lines.map(l => ({ price: l.unit, qty: l.qty, feeAbsorbedByStore: l.product.feeAbsorbedByStore })),
    PAY_METHOD,
  );
  const total = Math.max(0, round2(subtotal + vatAmount + fee.buyerFee - couponDiscount));

  /* ── Coupon ─────────────────────────────────────────────────────── */

  const applyCoupon = async () => {
    const code = couponCode.trim();
    if (!code) return;
    setCouponBusy(true);
    setCouponError('');
    setCouponMessage('');
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ code, orderTotal: subtotal }),
      });
      const data = await res.json() as {
        valid?: boolean; discountAmount?: number; message?: string; coupon?: { code: string };
      };
      if (data.valid) {
        setCouponDiscount(Number(data.discountAmount) || 0);
        setAppliedCoupon({ code: data.coupon?.code ?? code });
        setCouponMessage(data.message ?? 'Coupon applied');
      } else {
        setCouponError(data.message ?? 'That coupon is not valid');
        setCouponDiscount(0);
        setAppliedCoupon(null);
      }
    } catch {
      setCouponError('Could not check that coupon — try again');
    } finally {
      setCouponBusy(false);
    }
  };

  const removeCoupon = () => {
    setCouponCode('');
    setCouponDiscount(0);
    setAppliedCoupon(null);
    setCouponError('');
    setCouponMessage('');
  };

  /* ── Placing the order ──────────────────────────────────────────── */

  /** What gets written on the order so the seller knows where it goes. */
  const deliveryNote = useCallback((): string => {
    if (!onlineOnly && fulfillment === 'pickup') return `Pickup at ${shopName}`;
    const parts = [`Delivery to ${district}`];
    if (addressNotes.trim()) parts.push(addressNotes.trim());
    return parts.join(' — ');
  }, [onlineOnly, fulfillment, shopName, district, addressNotes]);

  /**
   * Runs ONLY after a confirmed charge. If it fails the money has already
   * moved, so the outcome is "unresolved with a reference", never "failed" —
   * telling a shopper their payment failed when it did not is how they end up
   * paying twice.
   */
  const finalizeOrder = useCallback(async (sid: string | null) => {
    const notes = [deliveryNote(), sid ? `Sifalo SID: ${sid}` : null]
      .filter(Boolean).join(' | ') || null;
    const items = shopCart.map(i => ({ id: i.id, qty: i.qty }));

    try {
      const placed = await placeOrder({
        customerName: name.trim(),
        customerPhone: `+252${account}`,
        userId: user?.id ?? null,
        items,
        couponCode: appliedCoupon?.code ?? null,
        supplierId: shopId,
        notes,
      }, checkoutKey);

      if (!alive.current) return;
      clearPendingPayment();
      setOrder(placed);
      // Only THIS shop's items leave the cart — anything from another store is
      // still waiting to be checked out separately.
      removeItems(items.map(i => i.id));
      reloadProducts().catch(() => {});
      setPhase('success');
      setPaymentState('success');
      toast('Payment successful ✓', 'success');
    } catch (e) {
      if (!alive.current) return;
      setPhase('unresolved');
      setPaymentState('error');
      setResultMessage(
        `Your payment went through, but we could not record the order (${
          e instanceof Error ? e.message : 'unknown error'
        }). Nothing has been lost — send this reference to support and they will finish it for you.`,
      );
      toast('Paid, but the order was not recorded', 'error');
    }
  }, [
    deliveryNote, shopCart, name, account, user?.id, appliedCoupon, shopId,
    checkoutKey, removeItems, reloadProducts, setPaymentState, toast,
  ]);

  /* ── Paying ─────────────────────────────────────────────────────── */

  const validate = (): boolean => {
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'We need a name for the delivery';
    if ((onlineOnly || fulfillment === 'delivery') && !district) next.district = 'Choose your district';
    if (account.replace(/\D/g, '').length < 7) next.account = 'Enter your full wallet number';
    setErrors(next);
    if (Object.keys(next).length) {
      toast(Object.values(next)[0]!, 'error');
      return false;
    }
    return true;
  };

  const pay = async () => {
    if (!validate()) return;
    if (!lines.length) { toast('There is nothing to pay for', 'error'); return; }

    const ref = `MG-${Date.now()}`;
    setCharge({ ref, sid: null });
    setPhase('pending');
    setPaymentState('pending');

    // Stashed BEFORE the charge: if the app is killed while the shopper is
    // approving the USSD prompt, /payment/sifalo-return can still finish this.
    const stash = {
      ref,
      sid: null as string | null,
      shopId,
      name: name.trim(),
      phone: `+252${account}`,
      items: shopCart.map(i => ({ id: i.id, qty: i.qty })),
      couponCode: appliedCoupon?.code ?? null,
      deliveryNote: deliveryNote(),
      userId: user?.id ?? null,
      amount: total,
      idempotencyKey: checkoutKey,
      createdAt: Date.now(),
    };
    writePendingPayment(stash);

    let result = await initiateSifalo({
      account: `252${account}`,
      gateway,
      amount: total,
      orderId: ref,
    });
    if (!alive.current) return;

    if (result.sid) {
      setCharge({ ref, sid: result.sid });
      writePendingPayment({ ...stash, sid: result.sid });
    }

    if (result.status === 'pending') {
      result = await pollSifalo({ sid: result.sid, orderId: ref }, undefined, () => alive.current);
      if (!alive.current) return;
      if (result.sid) setCharge({ ref, sid: result.sid });
    }

    if (result.status === 'success') { await finalizeOrder(result.sid); return; }

    if (result.status === 'pending') {
      // Timed out. We genuinely do not know whether the wallet was debited.
      setPhase('unresolved');
      setPaymentState('error');
      setResultMessage(
        'We could not confirm the payment in time. If you approved it, do NOT pay again — '
        + 'tap Check again in a moment, or send this reference to support.',
      );
      return;
    }

    clearPendingPayment();
    setPhase('failed');
    setPaymentState('error');
    setResultMessage(result.message || 'The payment was not approved. Please try again.');
  };

  /** Ask the gateway once more about an unresolved charge. */
  const recheck = async () => {
    if (!charge) return;
    setRechecking(true);
    const result = await pollSifalo({ sid: charge.sid, orderId: charge.ref }, 2, () => alive.current);
    if (!alive.current) return;
    setRechecking(false);
    if (result.sid) setCharge({ ref: charge.ref, sid: result.sid });

    if (result.status === 'success') { await finalizeOrder(result.sid); return; }
    if (result.status === 'failed') {
      clearPendingPayment();
      setPhase('failed');
      setResultMessage(result.message || 'The payment was not approved.');
      return;
    }
    setResultMessage('Still not confirmed. Give it a minute, then check again — do not pay twice.');
  };

  const retry = () => {
    setPhase('form');
    setPaymentState('idle');
    setCharge(null);
    setResultMessage('');
  };

  const leave = (to: '/' | 'order') => {
    setPaymentState('idle');
    if (to === 'order' && order) router.replace(`/orders/${order.id}`);
    else router.replace('/');
  };

  /* ── Payment outcome screens ────────────────────────────────────── */

  if (phase !== 'form') {
    const reference = phase === 'success' ? order?.id ?? null : charge?.sid ?? charge?.ref ?? null;

    return (
      <Screen tabBarSpacing={false}>
        {/* No back button while money is in flight — leaving would hide the
            only place the reference is shown. */}
        <AppHeader title="Payment" back={phase === 'failed'} />

        {phase === 'pending' ? (
          <PaymentResult
            phase="pending"
            title="Confirming your payment…"
            message={`Approve the ${formatPrice(total)} request on your phone. Keep this screen open — it can take up to a minute.`}
            reference={charge?.sid ?? charge?.ref ?? null}
            referenceLabel="Transaction"
            amount={total}
            amountLabel="Amount"
          />
        ) : phase === 'success' ? (
          <PaymentResult
            phase="success"
            title="Payment successful"
            message={`Your order from ${shopName} has been placed.`}
            reference={reference}
            referenceLabel="Order"
            amount={order?.total ?? total}
          >
            {user ? (
              <Button title="Track order" variant="outline" full onPress={() => leave('order')} />
            ) : null}
            <Button title="Continue shopping" full onPress={() => leave('/')} />
          </PaymentResult>
        ) : phase === 'unresolved' ? (
          <PaymentResult
            phase="unresolved"
            title="We could not confirm your payment"
            message={resultMessage}
            reference={reference}
            referenceLabel="Transaction"
            amount={total}
            amountLabel="Amount"
          >
            <Button title="Check again" full loading={rechecking} onPress={recheck} />
            {user ? (
              <Button title="View my orders" variant="outline" full onPress={() => { setPaymentState('idle'); router.replace('/orders'); }} />
            ) : null}
            <Button title="Continue shopping" variant="ghost" full onPress={() => leave('/')} />
          </PaymentResult>
        ) : (
          <PaymentResult
            phase="failed"
            title="Payment not completed"
            message={resultMessage}
            reference={reference}
            referenceLabel="Transaction"
          >
            <Button title="Try again" full onPress={retry} />
            <Button title="Continue shopping" variant="outline" full onPress={() => leave('/')} />
          </PaymentResult>
        )}
      </Screen>
    );
  }

  /* ── Nothing to buy ─────────────────────────────────────────────── */

  if (lines.length === 0) {
    return (
      <Screen tabBarSpacing={false}>
        <AppHeader title="Checkout" />
        <EmptyState
          emoji="🛒"
          title="Nothing to check out"
          message={shopId != null ? 'This shop has no items in your cart.' : 'Your cart is empty.'}
          actionLabel="Browse products"
          onAction={() => router.replace('/')}
        />
      </Screen>
    );
  }

  /* ── The form ───────────────────────────────────────────────────── */

  const showAddress = onlineOnly || fulfillment === 'delivery';

  return (
    <Screen scroll tabBarSpacing={false} contentContainerStyle={styles.content}>
      <AppHeader title="Checkout" subtitle={shopName} cart={false} />

      <View style={styles.body}>
        <View style={styles.shopBanner}>
          <Avatar emoji={shop?.icon ?? '🏪'} name={shopName} size={26} shape="rounded" verified={!!shop?.verified} />
          <Text variant="bodySm" weight="bold" truncate style={styles.shopBannerName}>{shopName}</Text>
          <Text variant="caption" tone="muted">
            {lines.length} {lines.length === 1 ? 'item' : 'items'}
          </Text>
        </View>

        {/* ── Order summary ─────────────────────────────────────────── */}
        <Section title="Order summary">
          {lines.map(l => (
            <ItemRow key={l.product.id} line={l} onPress={() => router.push(`/product/${l.product.id}`)} />
          ))}
        </Section>

        {/* ── Delivery ──────────────────────────────────────────────── */}
        <Section title="🚚 Delivery">
          {onlineOnly ? (
            <View style={styles.noticeBox}>
              <Text variant="bodySm" weight="semibold" tone="primary">
                🌐 Online store — delivered to your address (no pickup)
              </Text>
            </View>
          ) : (
            <View style={styles.toggle}>
              <ToggleOption
                label="🛵 Delivery"
                active={fulfillment === 'delivery'}
                onPress={() => setFulfillment('delivery')}
              />
              <ToggleOption
                label="🏬 Pickup"
                active={fulfillment === 'pickup'}
                onPress={() => setFulfillment('pickup')}
              />
            </View>
          )}

          {showAddress ? (
            <>
              <DistrictField
                value={district}
                error={errors.district}
                onPress={() => setDistrictOpen(true)}
              />
              <Input
                label="Address notes (optional)"
                placeholder="e.g. Near KM4, blue gate"
                value={addressNotes}
                onChangeText={setAddressNotes}
              />
            </>
          ) : (
            <View style={styles.noticeBox}>
              <Text variant="bodySm" tone="muted">
                📍 Pick your order up at <Text variant="bodySm" weight="bold">{shopName}</Text>.
              </Text>
            </View>
          )}
        </Section>

        {/* ── Coupon ────────────────────────────────────────────────── */}
        <Section title="🎟️ Coupon code">
          {appliedCoupon ? (
            <View style={styles.couponApplied}>
              <View style={styles.couponAppliedText}>
                <Text variant="bodySm" weight="bold" tone="success">✓ {appliedCoupon.code}</Text>
                <Text variant="caption" tone="muted">
                  {couponMessage} — saved {formatPrice(couponDiscount)}
                </Text>
              </View>
              <Button title="Remove" variant="ghost" size="sm" onPress={removeCoupon} />
            </View>
          ) : (
            <View style={styles.couponRow}>
              <Input
                containerStyle={styles.couponInput}
                placeholder="Enter coupon code…"
                value={couponCode}
                autoCapitalize="characters"
                error={couponError || null}
                onChangeText={t => { setCouponCode(t.toUpperCase()); setCouponError(''); }}
                onSubmitEditing={applyCoupon}
                returnKeyType="done"
              />
              <Button
                title="Apply"
                variant="secondary"
                loading={couponBusy}
                disabled={!couponCode.trim()}
                onPress={applyCoupon}
                style={styles.couponBtn}
              />
            </View>
          )}
        </Section>

        {/* ── Totals ────────────────────────────────────────────────── */}
        <Section title="Total">
          <SummaryRow label="Subtotal" value={formatPrice(subtotal)} />
          {vatAmount > 0 ? <SummaryRow label="VAT (5%)" value={`+${formatPrice(vatAmount)}`} /> : null}
          {fee.buyerFee > 0 ? (
            <SummaryRow label={PLATFORM_FEE_LABEL} value={`+${formatPrice(fee.buyerFee)}`} />
          ) : fee.storeFee > 0 ? (
            <SummaryRow label={PLATFORM_FEE_LABEL} value="Paid by the store" tone="success" />
          ) : null}
          {couponDiscount > 0 ? (
            <SummaryRow
              label={`Coupon (${appliedCoupon?.code ?? ''})`}
              value={`-${formatPrice(couponDiscount)}`}
              tone="success"
            />
          ) : null}
          <View style={styles.totalRow}>
            <Text variant="heading">Total</Text>
            <Text variant="title" tone="primary">{formatPrice(total)}</Text>
          </View>
        </Section>

        {/* ── Customer ──────────────────────────────────────────────── */}
        <Section title="Customer info">
          <Input
            label="Full name"
            placeholder="Enter your name"
            value={name}
            error={errors.name}
            onChangeText={t => { setName(t); setErrors(e => ({ ...e, name: undefined })); }}
          />
        </Section>

        {/* ── Payment ───────────────────────────────────────────────── */}
        <Section title="Payment">
          <View style={styles.sifaloBox}>
            <View style={styles.sifaloHead}>
              <Text variant="subheading" tone="primary">SifaloPay</Text>
              <Text variant="price" tone="primary">{formatPrice(total)}</Text>
            </View>
            <Text variant="caption" tone="muted">
              Dooro wallet-kaaga, geli lambarka, kana ogolow codsiga taleefankaaga.
            </Text>

            <View style={styles.wallets}>
              {SIFALO_WALLETS.map(w => {
                const active = gateway === w.id;
                return (
                  <Pressable
                    key={w.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setGateway(w.id)}
                    style={({ pressed }) => [
                      styles.wallet,
                      active && styles.walletActive,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <View style={styles.walletText}>
                      <Text variant="bodySm" weight="bold" tone={active ? 'primary' : 'default'}>
                        {w.label}
                      </Text>
                      <Text variant="caption" tone="muted">{w.hint}</Text>
                    </View>
                    {active ? <Icon name="check" size={18} color={colors.primary} strokeWidth={3} /> : null}
                  </Pressable>
                );
              })}
            </View>

            <Input
              label="Wallet number"
              placeholder="61 XXX XXXX"
              value={account}
              error={errors.account}
              keyboardType="number-pad"
              maxLength={9}
              left={<Text variant="body" tone="muted">+252</Text>}
              onChangeText={t => {
                setAccount(t.replace(/\D/g, ''));
                setErrors(e => ({ ...e, account: undefined }));
              }}
            />

            <Button
              title={`🇸🇴 Pay ${formatPrice(total)}`}
              size="lg"
              full
              onPress={pay}
              style={styles.payBtn}
            />
            <Text variant="caption" tone="light" align="center">
              You will get a request on your phone. Approve it to finish.
            </Text>
          </View>
        </Section>
      </View>

      <DistrictSheet
        visible={districtOpen}
        onClose={() => setDistrictOpen(false)}
        value={district}
        onSelect={d => { setDistrict(d); setErrors(e => ({ ...e, district: undefined })); }}
      />
    </Screen>
  );
}

/* ── Pieces ───────────────────────────────────────────────────────── */

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="subheading">{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function ItemRow({ line, onPress }: { line: Line; onPress: () => void }) {
  const { product, qty, unit, total } = line;
  const raw = product.imageUrls?.length ? product.imageUrls[0] : product.imageUrl;
  const photo = raw ? (reliableImageSrc(raw) ?? raw) : null;
  const tint = hexToRgba(getCategoryColor(product.category), 0.12);
  const tiered = unit < product.price;

  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.item}>
      <View style={[styles.thumb, { backgroundColor: tint }]}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.thumbImg} contentFit="cover" cachePolicy="memory-disk" />
        ) : (
          <Text style={styles.thumbEmoji}>📦</Text>
        )}
      </View>
      <View style={styles.itemBody}>
        <Text variant="bodySm" weight="semibold" numberOfLines={2}>{product.name}</Text>
        <Text variant="caption" tone="muted">
          Qty: {qty} × {formatPrice(unit)}
          {tiered ? ` · bulk price` : ''}
        </Text>
      </View>
      <Text variant="bodySm" weight="bold">{formatPrice(total)}</Text>
    </Pressable>
  );
}

function SummaryRow({
  label, value, tone = 'muted',
}: { label: string; value: string; tone?: 'muted' | 'success' }) {
  return (
    <View style={styles.summaryRow}>
      <Text variant="bodySm" tone={tone}>{label}</Text>
      <Text variant="bodySm" weight="semibold" tone={tone === 'success' ? 'success' : 'default'}>
        {value}
      </Text>
    </View>
  );
}

function ToggleOption({
  label, active, onPress,
}: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.toggleOpt, active && styles.toggleOptActive, pressed && { opacity: 0.85 }]}
    >
      <Text variant="bodySm" weight="bold" tone={active ? 'onPrimary' : 'muted'}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: space[10] },
  body: { padding: layout.screenPadding, gap: space[4] },

  shopBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    padding: space[3],
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
  },
  shopBannerName: { flex: 1, minWidth: 0 },

  section: { gap: space[2] },
  sectionBody: {
    gap: space[3],
    padding: space[3],
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    ...shadow.sm,
  },

  item: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImg: { width: '100%', height: '100%' },
  thumbEmoji: { fontSize: 20 },
  itemBody: { flex: 1, minWidth: 0, gap: 2 },

  noticeBox: {
    padding: space[3],
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },

  toggle: { flexDirection: 'row', gap: space[2] },
  toggleOpt: {
    flex: 1,
    minHeight: layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  toggleOptActive: { backgroundColor: colors.primary, borderColor: colors.primary },

  couponRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  couponInput: { flex: 1 },
  couponBtn: { minWidth: 92 },
  couponApplied: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  couponAppliedText: { flex: 1, minWidth: 0, gap: 2 },

  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    paddingTop: space[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },

  sifaloBox: { gap: space[3] },
  sifaloHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] },
  wallets: { gap: space[2] },
  wallet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: layout.touchTarget,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  walletActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  walletText: { flex: 1, minWidth: 0, gap: 1 },

  payBtn: { marginTop: space[1] },
});

export default CheckoutFlow;
