/**
 * Sifalo payment return.
 *
 * PORT OF: views/SifaloReturnView.tsx
 *
 * The deep-link Sifalo's hosted checkout returns to once the buyer approves
 * (or abandons) the wallet debit. On the web this was a browser redirect with
 * `sid`/`order_id` query params; here Sifalo's WebView redirect is caught by
 * the checkout flow itself (see components/checkout/CheckoutFlow.tsx), and
 * this screen exists for the cold-start case — the OS relaunching the app from
 * a deep link after it was backgrounded mid-approval.
 *
 * The order is placed ONLY after the charge verifies as successful, from the
 * stash `writePendingPayment` wrote before the charge was raised — never
 * before, and never optimistically. That ordering is what stops an abandoned
 * or failed payment from creating an order or touching stock.
 */

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';

import { PaymentResult, type PaymentPhase } from '@/components/checkout/PaymentResult';
import { pollSifalo, placeOrder } from '@/components/checkout/sifaloClient';
import { readPendingPayment, clearPendingPayment } from '@/components/checkout/pendingPayment';
import { useCartRemoval } from '@/components/checkout/useCartRemoval';
import { Button, Screen } from '@/ui';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';

export default function SifaloReturnScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ sid?: string; order_id?: string }>();
  const linkedUrl = Linking.useURL();
  const { reloadProducts, toast } = useApp();
  const { user } = useAuth();
  const removeFromCart = useCartRemoval();

  const [phase, setPhase] = useState<PaymentPhase>('pending');
  const [orderId, setOrderId] = useState('');
  const [message, setMessage] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [sid, setSid] = useState<string | null>(null);

  const ran = useRef(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    // The sid/ref may arrive as route params (pushed here directly) or in the
    // deep link the OS delivered on a cold start — both are checked.
    const linked = linkedUrl ? new URL(linkedUrl.replace(/^[a-z0-9+.-]+:\/\//i, 'https://')) : null;
    const querySid = params.sid ?? linked?.searchParams.get('sid') ?? null;
    const queryRef = params.order_id ?? linked?.searchParams.get('order_id') ?? null;

    const pending = readPendingPayment();
    const effectiveSid = querySid ?? pending?.sid ?? null;
    const effectiveRef = queryRef ?? pending?.ref ?? null;

    if (!effectiveSid || !pending || !effectiveRef) {
      setPhase('failed');
      setMessage(
        !effectiveSid
          ? 'No transaction reference was returned by Sifalo.'
          : 'Your checkout session expired.',
      );
      return;
    }

    setSid(effectiveSid);
    setAmount(pending.amount);

    (async () => {
      const result = await pollSifalo(
        { sid: effectiveSid, orderId: effectiveRef },
        undefined,
        () => alive.current,
      );
      if (!alive.current) return;

      if (result.status !== 'success') {
        setPhase(result.status === 'pending' ? 'unresolved' : 'failed');
        setMessage(
          result.status === 'pending'
            ? 'Payment is still pending. If you were charged, your order will appear shortly — check My Orders in a few minutes.'
            : result.message || 'Payment was not completed.',
        );
        return;
      }

      // Payment confirmed — place the order. The server prices it and
      // decrements stock; the idempotency key means a retry after a blip
      // can't double-charge the stock even if this request is replayed.
      try {
        const notes = [pending.deliveryNote, `Sifalo SID: ${effectiveSid}`]
          .filter(Boolean)
          .join(' | ') || null;

        const order = await placeOrder(
          {
            customerName: pending.name,
            customerPhone: pending.phone,
            userId: pending.userId ?? user?.id ?? null,
            items: pending.items,
            couponCode: pending.couponCode,
            supplierId: pending.shopId,
            notes,
          },
          pending.idempotencyKey ?? effectiveRef,
        );

        clearPendingPayment();
        removeFromCart(pending.items.map(i => i.id));
        reloadProducts().catch(() => {});
        setOrderId(order.id);
        setPhase('success');
      } catch (e) {
        // Paid but the order couldn't be recorded — this is NOT a failed
        // payment. Keep the sid on screen so support can reconcile it, and
        // never tell the buyer to pay again.
        setPhase('unresolved');
        setMessage(
          e instanceof Error
            ? `Payment succeeded but we couldn't record the order: ${e.message} Contact support with this reference.`
            : "Payment succeeded but we couldn't record the order. Contact support with this reference.",
        );
      }
    })();
  }, [params.sid, params.order_id, linkedUrl, user, reloadProducts, removeFromCart]);

  return (
    <Screen tabBarSpacing={false}>
      <View style={styles.root}>
        {phase === 'pending' ? (
          <PaymentResult phase="pending" title="Confirming your payment…" message="Verifying with Sifalo Pay" />
        ) : phase === 'success' ? (
          <PaymentResult
            phase="success"
            title="Payment successful!"
            message="Your order has been placed."
            reference={orderId}
            referenceLabel="Order"
            amount={amount}
          >
            {orderId ? (
              <Button title="Track order" variant="outline" size="lg" full onPress={() => router.replace(`/orders/${orderId}`)} />
            ) : null}
            <Button title="Continue shopping" size="lg" full onPress={() => router.replace('/')} />
          </PaymentResult>
        ) : (
          <PaymentResult
            phase={phase}
            title={phase === 'unresolved' ? "We couldn't confirm your payment" : 'Payment not completed'}
            message={message}
            reference={sid}
            referenceLabel="Sifalo reference"
          >
            <Button title="Back to checkout" size="lg" full onPress={() => router.replace('/checkout')} />
            <Button title="Continue shopping" variant="outline" size="lg" full onPress={() => router.replace('/')} />
          </PaymentResult>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
