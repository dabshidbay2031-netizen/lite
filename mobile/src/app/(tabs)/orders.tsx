/**
 * Orders.
 *
 * PORT OF: views/OrdersView.tsx
 *
 * Serves both audiences from one screen, exactly as the web view does:
 *   • a shopper sees the orders they placed ("My orders");
 *   • a seller additionally sees what their store received ("My store");
 *   • a STAFF cashier granted the `orders` privilege sees only the store tab,
 *     because a cashier has no personal purchase history.
 *
 * Paging, the forward-only status machine and soft delete are carried over
 * unchanged — all three are enforced server-side as well, and diverging here
 * would only produce writes the API rejects.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import {
  Button, Chip, EmptyState, ErrorState, Icon, Screen, Sheet, Skeleton, Text, useBottomSpacing,
} from '@/ui';
import { AppHeader } from '@/components/AppHeader';
import { statusStyle, statusChoices, payIcon } from '@/components/orders/status';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { authHeaders } from '@/lib/clientAuth';
import { pollFetch, invalidatePoll } from '@/lib/pollFetch';
import { useStoreActor } from '@/lib/useStoreActor';
import { useLiveRefresh } from '@/lib/useLiveRefresh';
import { useRealtimePing } from '@/lib/useRealtimePing';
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
  userId?: string;
  supplierId?: number | null;
}

type Tab = 'mine' | 'store';

const PAGE_SIZE = 100;

export default function OrdersScreen() {
  const router = useRouter();
  const bottom = useBottomSpacing();
  const { user, accountType, currentSupplier } = useAuth();
  const { state, toast } = useApp();
  const { products } = state;

  const actor = useStoreActor();
  const staffOrders = actor.isStaff && actor.can('orders') && actor.storeId != null;
  const storeId = actor.storeId ?? currentSupplier?.id ?? null;
  const isSeller =
    staffOrders || ((accountType === 'business' || accountType === 'supplier') && !!currentSupplier);

  const [orders, setOrders] = useState<Order[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState<Tab>('mine');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [statusFor, setStatusFor] = useState<Order | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Non-sellers can never be on the store tab. Staff have ONLY the store tab.
  const activeTab: Tab = actor.isStaff ? 'store' : isSeller ? tab : 'mine';

  /**
   * Load one page. `pollFetch` is conditional: a background poll that finds
   * nothing new returns "unchanged" and we leave the list alone, so the screen
   * doesn't re-render or lose its scroll position every 30 seconds.
   */
  const fetchPage = useCallback(
    async (offset: number, force = false) => {
      const base =
        activeTab === 'store' && storeId != null
          ? `/api/orders?supplierId=${storeId}`
          : user ? `/api/orders?userId=${user.id}` : null;
      if (!base) return null;

      // Orders carry customer PII — the API requires the caller's JWT.
      const res = await pollFetch<Order[]>(
        `${base}&limit=${PAGE_SIZE}&offset=${offset}`,
        { headers: await authHeaders() },
        { force },
      );
      if (!res.ok) throw new Error('request failed');
      if (!res.changed) return null;
      return {
        rows: Array.isArray(res.data) ? res.data : [],
        hasMore: res.headers?.get('X-Has-More') === '1',
      };
    },
    [user, activeTab, storeId],
  );

  const loadOrders = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const page = await fetchPage(0, !silent);
        if (page === null) {
          setError(false);
          if (!silent) setLoading(false);
          return;
        }
        setOrders(page.rows);
        setHasMore(page.hasMore);
        setError(false);
      } catch {
        // Never wipe good data on a background refresh; only a failed
        // foreground load shows Retry, so the user isn't told "no orders"
        // when the truth is "we couldn't ask".
        if (!silent) setError(true);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [fetchPage],
  );

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchPage(orders.length, true);
      if (page) {
        // De-dupe: an order arriving mid-scroll shifts the window and would
        // otherwise repeat a row across pages.
        setOrders(prev => {
          const seen = new Set(prev.map(o => o.id));
          return [...prev, ...page.rows.filter(o => !seen.has(o.id))];
        });
        setHasMore(page.hasMore);
      }
    } catch {
      /* keep what we have; the button stays available */
    } finally {
      setLoadingMore(false);
    }
  }, [fetchPage, orders.length, hasMore, loadingMore]);

  useEffect(() => { loadOrders(); }, [loadOrders]);

  useRealtimePing(
    [user ? `user:${user.id}` : null, storeId != null ? `store:${storeId}` : null],
    () => loadOrders(true),
  );
  useLiveRefresh(() => loadOrders(true), { intervalMs: 30000 });

  const onRefresh = async () => {
    setRefreshing(true);
    await loadOrders(true);
    setRefreshing(false);
  };

  const changeStatus = async (order: Order, next: string) => {
    setStatusFor(null);
    setBusyId(order.id);
    // Our own write changes the payload, so drop the validator rather than
    // making the next poll do a pointless "not modified" round trip first.
    invalidatePoll('/api/orders');
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error('patch failed');
      setOrders(prev => prev.map(o => (o.id === order.id ? { ...o, status: next } : o)));
      toast('Status updated ✓', 'success');
    } catch {
      toast("Couldn't update the status", 'error');
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = (order: Order) => {
    // Orders are never physically removed — "delete" labels the order and stops
    // it counting toward revenue. Say that plainly, so a seller doesn't think
    // they are erasing a record.
    Alert.alert(
      `Delete order ${order.id}?`,
      'It stays in the history labelled "Deleted" and stops counting toward revenue.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => softDelete(order) },
      ],
    );
  };

  const softDelete = async (order: Order) => {
    setBusyId(order.id);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      if (!res.ok) throw new Error('delete failed');
      setOrders(prev => prev.map(o => (o.id === order.id ? { ...o, status: 'deleted' } : o)));
      toast('Order marked as deleted', 'default');
    } catch {
      toast("Couldn't delete that order", 'error');
    } finally {
      setBusyId(null);
    }
  };

  const productName = useMemo(() => {
    const map = new Map(products.map(p => [p.id, p.name]));
    return (id: number) => map.get(id) ?? `#${id}`;
  }, [products]);

  /* ── Staff without the orders privilege ─────────────────────────── */
  if (actor.isStaff && !actor.can('orders')) {
    return (
      <Screen>
        <AppHeader title="Orders" back={false} />
        <EmptyState
          emoji="🔒"
          title="Not available"
          message="Your cashier account doesn't have access to orders."
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <AppHeader title="Orders" back={false} />

      {isSeller && !actor.isStaff ? (
        <View style={styles.tabs}>
          <Chip label="My orders" active={activeTab === 'mine'} onPress={() => setTab('mine')} />
          <Chip label="My store" active={activeTab === 'store'} onPress={() => setTab('store')} />
        </View>
      ) : null}

      {loading ? (
        <View style={styles.skeletons}>
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} height={92} />)}
        </View>
      ) : error ? (
        <ErrorState
          title="Couldn't load your orders"
          message="Check your connection and try again."
          onRetry={() => loadOrders()}
        />
      ) : (
        <FlatList
          data={orders}
          keyExtractor={o => o.id}
          contentContainerStyle={[styles.list, { paddingBottom: bottom }]}
          showsVerticalScrollIndicator={false}
          refreshing={refreshing}
          onRefresh={onRefresh}
          onEndReachedThreshold={0.4}
          onEndReached={loadMore}
          ListEmptyComponent={
            <EmptyState
              emoji="📦"
              title={activeTab === 'store' ? 'No orders yet' : "You haven't ordered yet"}
              message={
                activeTab === 'store'
                  ? 'Orders your store receives will appear here.'
                  : 'When you place an order it will show up here.'
              }
              actionLabel={activeTab === 'store' ? undefined : 'Start shopping'}
              onAction={activeTab === 'store' ? undefined : () => router.replace('/')}
            />
          }
          ListFooterComponent={
            hasMore ? (
              <Button
                title={loadingMore ? 'Loading…' : 'Load older orders'}
                variant="ghost"
                loading={loadingMore}
                onPress={loadMore}
                style={styles.loadMore}
              />
            ) : null
          }
          renderItem={({ item: order }) => {
            const s = statusStyle(order.status);
            const open = expanded === order.id;
            const canManage = activeTab === 'store' && order.status !== 'deleted';

            return (
              <View style={styles.card}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setExpanded(open ? null : order.id)}
                  style={styles.cardHead}
                >
                  <View style={styles.cardHeadText}>
                    <Text variant="subheading" truncate>
                      {payIcon(order.paymentMethod)} {order.id}
                    </Text>
                    <Text variant="caption" tone="muted" truncate>
                      {order.customerName} · {new Date(order.createdAt).toLocaleDateString()}
                    </Text>
                  </View>

                  <View style={styles.cardHeadRight}>
                    <Text variant="subheading" tone="primary">{formatPrice(order.total)}</Text>
                    <View style={[styles.badge, { backgroundColor: s.bg }]}>
                      <Text variant="caption" weight="bold" style={{ color: s.color }}>
                        {s.label}
                      </Text>
                    </View>
                  </View>

                  <Icon
                    name={open ? 'chevron-down' : 'chevron-right'}
                    size={18}
                    color={colors.textLight}
                  />
                </Pressable>

                {open ? (
                  <View style={styles.detail}>
                    {order.items.map(it => (
                      <View key={it.id} style={styles.itemRow}>
                        <Text variant="bodySm" truncate style={styles.itemName}>
                          {it.qty} × {productName(it.id)}
                        </Text>
                        {/* Prefer the price FROZEN on the line at sale time —
                            today's catalog price would silently re-value past
                            sales. See the note on CartItem in lib/types.ts. */}
                        <Text variant="bodySm" tone="muted">
                          {formatPrice((it.unitPrice ?? it.price ?? 0) * it.qty)}
                        </Text>
                      </View>
                    ))}

                    {order.discount > 0 ? (
                      <View style={styles.itemRow}>
                        <Text variant="bodySm" tone="success">Discount</Text>
                        <Text variant="bodySm" tone="success">−{formatPrice(order.discount)}</Text>
                      </View>
                    ) : null}

                    {order.customerPhone ? (
                      <Text variant="caption" tone="muted">📞 {order.customerPhone}</Text>
                    ) : null}
                    {order.notes ? (
                      <Text variant="caption" tone="muted">📝 {order.notes}</Text>
                    ) : null}

                    <View style={styles.actions}>
                      <Button
                        title="Track"
                        variant="outline"
                        size="sm"
                        onPress={() => router.push(`/orders/${order.id}`)}
                      />
                      {canManage ? (
                        <>
                          <Button
                            title="Change status"
                            variant="ghost"
                            size="sm"
                            loading={busyId === order.id}
                            onPress={() => setStatusFor(order)}
                          />
                          <Button
                            title="Delete"
                            variant="ghost"
                            size="sm"
                            onPress={() => confirmDelete(order)}
                          />
                        </>
                      ) : null}
                    </View>
                  </View>
                ) : null}
              </View>
            );
          }}
        />
      )}

      <Sheet
        visible={statusFor != null}
        onClose={() => setStatusFor(null)}
        title={`Order ${statusFor?.id ?? ''}`}
      >
        <Text variant="bodySm" tone="muted">
          An order only moves forward. Pick the stage it has reached.
        </Text>
        {statusFor
          ? statusChoices(statusFor.status).map(choice => {
              const cs = statusStyle(choice);
              return (
                <Pressable
                  key={choice}
                  accessibilityRole="button"
                  onPress={() => changeStatus(statusFor, choice)}
                  style={({ pressed }) => [styles.choice, pressed && { opacity: 0.85 }]}
                >
                  <View style={[styles.badge, { backgroundColor: cs.bg }]}>
                    <Text variant="caption" weight="bold" style={{ color: cs.color }}>
                      {cs.label}
                    </Text>
                  </View>
                  {choice === statusFor.status ? (
                    <Text variant="caption" tone="light">current</Text>
                  ) : null}
                </Pressable>
              );
            })
          : null}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    gap: space[2],
    paddingHorizontal: layout.screenPadding,
    paddingVertical: space[3],
  },
  skeletons: { padding: layout.screenPadding, gap: space[3] },
  list: { padding: layout.screenPadding, gap: space[3] },

  card: { backgroundColor: colors.surface, borderRadius: radius.md, overflow: 'hidden' },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    padding: space[3],
  },
  cardHeadText: { flex: 1, minWidth: 0, gap: 2 },
  cardHeadRight: { alignItems: 'flex-end', gap: space[1] },
  badge: {
    borderRadius: radius.pill,
    paddingHorizontal: space[2],
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },

  detail: {
    padding: space[3],
    gap: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space[3] },
  itemName: { flex: 1, minWidth: 0 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[1] },

  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },

  loadMore: { marginTop: space[4] },
});
