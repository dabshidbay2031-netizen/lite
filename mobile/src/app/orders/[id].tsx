/**
 * Order tracking.
 *
 * PORT OF: views/OrderTrackingView.tsx
 *
 * Two readers, one screen. A shopper watches the timeline; the SELLING store
 * additionally gets the controls to advance the order and to issue a refund.
 * Whether the viewer is the seller is decided by whether any line item is a
 * product their store sells — owned outright or claimed from the catalog —
 * which is the same test the web view makes.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import {
  Button, Divider, EmptyState, ErrorState, Screen, Skeleton, Text,
} from '@/ui';
import { AppHeader } from '@/components/AppHeader';
import { statusStyle, payIcon } from '@/components/orders/status';
import { RouteGuard } from '@/components/RouteGuard';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { authHeaders } from '@/lib/clientAuth';
import { useRealtimePing } from '@/lib/useRealtimePing';
import { useLiveRefresh } from '@/lib/useLiveRefresh';
import { colors, formatPrice, layout, radius, space } from '@/theme';

interface OrderItem { id: number; qty: number; unitPrice?: number; price?: number }
interface Order {
  id: string;
  customerName: string;
  customerPhone: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: string;
  status: string;
  notes?: string;
  createdAt: string;
  supplierId?: number | null;
  platformFee?: number | null;
}

const TIMELINE = [
  { key: 'pending',    label: 'Order placed', icon: '📋', description: 'Your order has been received' },
  { key: 'processing', label: 'Processing',   icon: '⚙️', description: 'The store is preparing your order' },
  { key: 'shipped',    label: 'Shipped',      icon: '🚚', description: 'Your order is on the way' },
  { key: 'completed',  label: 'Delivered',    icon: '✅', description: 'Order delivered successfully' },
];

const CANCELLED_STEP = {
  key: 'cancelled', label: 'Cancelled', icon: '❌', description: 'This order has been cancelled',
};

const STATUS_ORDER: Record<string, number> = {
  pending: 0, processing: 1, shipped: 2, completed: 3, cancelled: -1,
};

const STAGE_KEYS = ['pending', 'processing', 'shipped', 'completed'];
const STAGE_LABEL: Record<string, string> = {
  processing: 'Processing', shipped: 'Shipped', completed: 'Delivered',
};

export default function OrderTrackingScreen() {
  return (
    <RouteGuard path="/" requireAuth>
      <TrackingBody />
    </RouteGuard>
  );
}

function TrackingBody() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { state, toast } = useApp();
  const { accountType, currentSupplier } = useAuth();
  const { products } = state;

  const [order, setOrder] = useState<Order | null>(null);
  const [mySoldIds, setMySoldIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!id) return;
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/orders/${id}`, { headers: await authHeaders() });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? 'Order not found');
      }
      setOrder(await res.json());
      setError('');
    } catch (e) {
      // A background refresh must never blank an order that is already on
      // screen — only a foreground load surfaces the failure.
      if (!silent) setError(e instanceof Error ? e.message : 'Order not found');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  /* Which products does the viewer's store sell? Owned rows plus rows claimed
     from the shared catalog — a claimed listing is sold by the claiming store,
     so its orders belong to them too. */
  useEffect(() => {
    if (!currentSupplier) { setMySoldIds(new Set()); return; }
    const owned = products.filter(p => p.supplierId === currentSupplier.id).map(p => p.id);
    let cancelled = false;
    fetch(`/api/business-products?supplierId=${currentSupplier.id}`)
      .then(r => r.json())
      .then(bp => {
        if (cancelled) return;
        const claimed = Array.isArray(bp)
          ? bp.map((x: { productId: number }) => x.productId)
          : [];
        setMySoldIds(new Set([...owned, ...claimed]));
      })
      .catch(() => { if (!cancelled) setMySoldIds(new Set(owned)); });
    return () => { cancelled = true; };
  }, [currentSupplier, products]);

  useRealtimePing([order ? `order:${order.id}` : null], () => load(true));
  useLiveRefresh(() => load(true), { intervalMs: 30000, enabled: !!order });

  const patchStatus = async (next: string, successMessage: string) => {
    if (!order) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error('patch failed');
      setOrder(prev => (prev ? { ...prev, status: next } : prev));
      toast(successMessage, 'success');
    } catch {
      toast("Couldn't update the order", 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Screen scroll tabBarSpacing={false} padded>
        <AppHeader title="Track order" />
        <View style={styles.skeletons}>
          <Skeleton height={70} />
          <Skeleton height={220} />
          <Skeleton height={120} />
        </View>
      </Screen>
    );
  }

  if (error || !order) {
    return (
      <Screen tabBarSpacing={false}>
        <AppHeader title="Track order" />
        {error ? (
          <ErrorState title="Couldn't load this order" message={error} onRetry={() => load()} />
        ) : (
          <EmptyState
            emoji="🔍"
            title="Order not found"
            actionLabel="Back to orders"
            onAction={() => router.replace('/orders')}
          />
        )}
      </Screen>
    );
  }

  const s = statusStyle(order.status);
  const isCancelled = order.status === 'cancelled';
  const isDeleted = order.status === 'deleted';
  const isRefunded = order.status === 'refunded';
  const isSeller = order.items.some(it => mySoldIds.has(it.id));
  const canManage =
    accountType === 'business' && isSeller && !isCancelled && !isDeleted && !isRefunded;

  const currentStep = STATUS_ORDER[order.status] ?? 0;
  const nextKey = currentStep >= 0 && currentStep < 3 ? STAGE_KEYS[currentStep + 1] : null;
  const timeline = isCancelled ? [TIMELINE[0], CANCELLED_STEP] : TIMELINE;
  const itemCount = order.items.reduce((n, i) => n + i.qty, 0);
  const estimatedDays =
    isCancelled || isDeleted ? null : currentStep >= 3 ? 0 : (3 - currentStep) * 2 + 1;

  const productName = (pid: number) => products.find(p => p.id === pid)?.name ?? `#${pid}`;

  return (
    <Screen scroll tabBarSpacing={false}>
      <AppHeader title={`Order ${order.id}`} />

      <View style={styles.body}>
        {/* ── Status header ─────────────────────────────────────────── */}
        <View style={[styles.statusCard, { backgroundColor: s.bg }]}>
          <Text variant="heading" style={{ color: s.color }}>{s.label}</Text>
          <Text variant="caption" style={{ color: s.color }}>
            {new Date(order.createdAt).toLocaleDateString(undefined, {
              weekday: 'short', month: 'long', day: 'numeric', year: 'numeric',
            })}
          </Text>
          {estimatedDays != null && estimatedDays > 0 ? (
            <Text variant="caption" style={{ color: s.color }}>
              Estimated delivery in about {estimatedDays} day{estimatedDays === 1 ? '' : 's'}
            </Text>
          ) : null}
        </View>

        {/* ── Timeline ──────────────────────────────────────────────── */}
        <View style={styles.card}>
          {timeline.map((step, i) => {
            const stepIndex = STATUS_ORDER[step.key] ?? 0;
            const done = !isCancelled && stepIndex <= currentStep;
            const active = !isCancelled && stepIndex === currentStep;
            const isLast = i === timeline.length - 1;

            return (
              <View key={step.key} style={styles.step}>
                <View style={styles.stepRail}>
                  <View
                    style={[
                      styles.stepDot,
                      done && styles.stepDotDone,
                      active && styles.stepDotActive,
                      step.key === 'cancelled' && styles.stepDotCancelled,
                    ]}
                  >
                    <Text style={styles.stepIcon}>{step.icon}</Text>
                  </View>
                  {!isLast ? (
                    <View style={[styles.stepLine, done && styles.stepLineDone]} />
                  ) : null}
                </View>

                <View style={styles.stepText}>
                  <Text
                    variant="subheading"
                    tone={done || step.key === 'cancelled' ? 'default' : 'light'}
                  >
                    {step.label}
                  </Text>
                  <Text variant="caption" tone="muted">{step.description}</Text>
                </View>
              </View>
            );
          })}
        </View>

        {/* ── Items ─────────────────────────────────────────────────── */}
        <View style={styles.card}>
          <Text variant="heading">
            {itemCount} item{itemCount === 1 ? '' : 's'}
          </Text>

          {order.items.map(it => (
            <View key={it.id} style={styles.itemRow}>
              <Text variant="bodySm" truncate style={styles.itemName}>
                {it.qty} × {productName(it.id)}
              </Text>
              {/* The price frozen on the line at sale time — today's catalog
                  price would silently re-value a past order. */}
              <Text variant="bodySm" tone="muted">
                {formatPrice((it.unitPrice ?? it.price ?? 0) * it.qty)}
              </Text>
            </View>
          ))}

          <Divider style={styles.divider} />

          <View style={styles.itemRow}>
            <Text variant="bodySm" tone="muted">Subtotal</Text>
            <Text variant="bodySm">{formatPrice(order.subtotal)}</Text>
          </View>
          {order.discount > 0 ? (
            <View style={styles.itemRow}>
              <Text variant="bodySm" tone="success">Discount</Text>
              <Text variant="bodySm" tone="success">−{formatPrice(order.discount)}</Text>
            </View>
          ) : null}
          {order.platformFee ? (
            <View style={styles.itemRow}>
              <Text variant="bodySm" tone="muted">Transaction fee</Text>
              <Text variant="bodySm">{formatPrice(order.platformFee)}</Text>
            </View>
          ) : null}
          <View style={styles.itemRow}>
            <Text variant="subheading">Total</Text>
            <Text variant="subheading" tone="primary">{formatPrice(order.total)}</Text>
          </View>

          <Text variant="caption" tone="muted">
            {payIcon(order.paymentMethod)} Paid with {order.paymentMethod}
          </Text>
        </View>

        {/* ── Delivery ──────────────────────────────────────────────── */}
        <View style={styles.card}>
          <Text variant="heading">Delivery</Text>
          <Text variant="bodySm">{order.customerName}</Text>
          {order.customerPhone ? (
            <Text variant="bodySm" tone="muted">📞 {order.customerPhone}</Text>
          ) : null}
          {order.notes ? (
            <Text variant="bodySm" tone="muted">📝 {order.notes}</Text>
          ) : null}
        </View>

        {/* ── Seller controls ───────────────────────────────────────── */}
        {canManage ? (
          <View style={styles.card}>
            <Text variant="heading">Manage this order</Text>
            {nextKey ? (
              <Button
                title={`Mark as ${STAGE_LABEL[nextKey]}`}
                full
                loading={busy}
                onPress={() => patchStatus(nextKey, `Marked as ${STAGE_LABEL[nextKey]} ✓`)}
              />
            ) : null}
            <Button
              title="Issue refund"
              variant="outline"
              full
              disabled={busy}
              onPress={() =>
                Alert.alert(
                  'Issue a refund?',
                  `Order ${order.id} will be marked as refunded and removed from your revenue. This cannot be undone here.`,
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Refund',
                      style: 'destructive',
                      onPress: () => patchStatus('refunded', 'Order marked as refunded'),
                    },
                  ],
                )
              }
            />
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  skeletons: { gap: space[3], paddingTop: space[4] },
  body: { padding: layout.screenPadding, gap: space[3] },

  statusCard: {
    borderRadius: radius.md,
    padding: space[4],
    gap: 2,
    alignItems: 'center',
  },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space[4],
    gap: space[2],
  },

  step: { flexDirection: 'row', gap: space[3] },
  stepRail: { alignItems: 'center', width: 34 },
  stepDot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotDone: { backgroundColor: colors.primaryLight },
  stepDotActive: { backgroundColor: colors.primary },
  stepDotCancelled: { backgroundColor: '#FEE2E2' },
  stepIcon: { fontSize: 15 },
  stepLine: { width: 2, flex: 1, minHeight: 26, backgroundColor: colors.border },
  stepLineDone: { backgroundColor: colors.primary },
  stepText: { flex: 1, paddingBottom: space[4], gap: 1 },

  itemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space[3] },
  itemName: { flex: 1, minWidth: 0 },
  divider: { marginVertical: space[1] },
});
