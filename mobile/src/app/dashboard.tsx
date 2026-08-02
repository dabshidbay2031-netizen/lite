/**
 * Global dashboard — every business, platform-wide.
 *
 * PORT OF: views/DashboardView.tsx
 *
 * Restricted to platform admins (`useIsAdmin`), not by `RouteGuard` — a
 * non-admin business account still passes the `/dashboard` role check (it is
 * a "business tools" route) but must see the "admin only" gate here instead
 * of another store's revenue. Everyone else gets their own scoped numbers on
 * `/my-dashboard`.
 *
 * The web view hand-rolls its own inline SVG line. Reusing `TrendChart` here
 * instead — one hand-rolled chart in the app is enough, and it already does
 * everything this screen needs (tap-to-inspect, real-pixel layout). Its
 * `profit` field is unused (this screen has no cost data), which just turns
 * off the dashed profit line — `TrendChart` already handles an all-zero
 * profit series that way.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { AppHeader } from '@/components/AppHeader';
import { RouteGuard } from '@/components/RouteGuard';
import { DashCard, MetricBar, OrdersBars, StatGrid, StatTile, StatusPill } from '@/components/seller/kit';
import { TrendChart } from '@/components/seller/TrendChart';
import { useApp } from '@/context/AppContext';
import { useRouter } from 'expo-router';
import { authHeaders } from '@/lib/clientAuth';
import { CATEGORIES } from '@/lib/data';
import { shortMoney } from '@/lib/dashboardPeriod';
import { isRevenueOrder, sumRevenue } from '@/lib/revenue';
import { useIsAdmin } from '@/lib/useIsAdmin';
import { useLiveRefresh } from '@/lib/useLiveRefresh';
import { useRealtimePing } from '@/lib/useRealtimePing';
import type { Order } from '@/lib/types';
import { EmptyState, ErrorState, Screen, Skeleton, Text } from '@/ui';
import { colors, formatPrice, radius, space } from '@/theme';
import { Pressable, StyleSheet, View } from 'react-native';

export default function DashboardScreen() {
  return (
    <RouteGuard path="/dashboard">
      <GlobalDashboard />
    </RouteGuard>
  );
}

function GlobalDashboard() {
  const router = useRouter();
  const { state } = useApp();
  const products = state.products;
  const { isAdmin, loading: adminLoading } = useIsAdmin();

  const [realOrders, setRealOrders] = useState<Order[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadOrders = useCallback(async (silent = false) => {
    try {
      const res = await fetch('/api/orders', { headers: await authHeaders() });
      if (!res.ok) throw new Error('request failed');
      const d = await res.json();
      if (Array.isArray(d)) setRealOrders(d);
      setError(false);
    } catch {
      if (!silent) setError(true);
    } finally {
      if (!silent) setLoaded(true);
    }
  }, []);

  useEffect(() => { loadOrders(); }, [loadOrders]);
  useRealtimePing([isAdmin ? 'orders' : null], () => loadOrders(true));
  useLiveRefresh(() => loadOrders(true), { enabled: isAdmin, intervalMs: 30000 });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try { await loadOrders(); } finally { setRefreshing(false); }
  }, [loadOrders]);

  const hasOrders = realOrders.length > 0;

  /* Fixed 6-month trend — same window the web view plots. */
  const monthly = useMemo(() => {
    const now = new Date();
    const buckets = Array.from({ length: 6 }, (_, k) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - k), 1);
      return { key: `${d.getFullYear()}-${d.getMonth()}`, month: d.toLocaleString('en-US', { month: 'short' }), revenue: 0, orders: 0 };
    });
    const idx = new Map(buckets.map((b, i) => [b.key, i]));
    for (const o of realOrders) {
      if (!isRevenueOrder(o)) continue;
      const d = new Date(o.createdAt);
      const i = idx.get(`${d.getFullYear()}-${d.getMonth()}`);
      if (i != null) { buckets[i].revenue += Number(o.total) || 0; buckets[i].orders += 1; }
    }
    return buckets;
  }, [realOrders]);

  const lastMonthOrd = monthly[monthly.length - 1].orders;
  const growthPct = useMemo(() => {
    const firstRev = monthly.find(m => m.revenue > 0)?.revenue ?? 0;
    const lastRev = monthly[monthly.length - 1].revenue;
    return firstRev > 0 ? Math.round(((lastRev - firstRev) / firstRev) * 100) : 0;
  }, [monthly]);

  const now = new Date();
  const todayKey = now.toDateString();
  const monthKey = `${now.getFullYear()}-${now.getMonth()}`;
  const kpi = useMemo(() => {
    let today = 0, month = 0, monthOrders = 0, unitsFromOrders = 0;
    for (const o of realOrders) {
      if (!isRevenueOrder(o)) continue;
      const d = new Date(o.createdAt);
      const units = (o.items ?? []).reduce((n, i) => n + (Number(i.qty) || 0), 0);
      unitsFromOrders += units;
      if (d.toDateString() === todayKey) today += Number(o.total) || 0;
      if (`${d.getFullYear()}-${d.getMonth()}` === monthKey) { month += Number(o.total) || 0; monthOrders += 1; }
    }
    return { today, month, monthOrders, unitsFromOrders };
  }, [realOrders, todayKey, monthKey]);

  const totalRevenue = hasOrders
    ? sumRevenue(realOrders)
    : products.reduce((s, p) => s + p.price * p.sold, 0);
  const unitsSold = kpi.unitsFromOrders > 0
    ? kpi.unitsFromOrders
    : products.reduce((s, p) => s + p.sold, 0);

  const topProducts = useMemo(() => [...products].sort((a, b) => b.sold - a.sold).slice(0, 5), [products]);
  const maxTopSold = topProducts[0]?.sold || 1;

  const catRevenue = useMemo(() => {
    const map: Record<string, number> = {};
    let any = false;
    for (const o of realOrders) {
      if (!isRevenueOrder(o)) continue;
      for (const it of o.items ?? []) {
        const p = products.find(x => x.id === it.id);
        if (!p) continue;
        map[p.category] = (map[p.category] ?? 0) + p.price * (Number(it.qty) || 0);
        any = true;
      }
    }
    if (!any) products.forEach(p => { map[p.category] = (map[p.category] ?? 0) + p.price * p.sold; });
    return CATEGORIES.map(c => ({ ...c, revenue: map[c.id] ?? 0 })).sort((a, b) => b.revenue - a.revenue);
  }, [realOrders, products]);
  const maxCatRev = catRevenue[0]?.revenue || 1;
  const catShown = catRevenue.filter(c => c.revenue > 0).slice(0, 6);

  const verifiedSuppliers = state.suppliers.filter(s => s.verified).length;
  const supplierCount = state.suppliers.length;

  const recentOrders = useMemo(
    () => [...realOrders].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 8),
    [realOrders],
  );

  /* ── Gates ────────────────────────────────────────────────────────── */

  if (adminLoading) {
    return (
      <Screen>
        <AppHeader title="Dashboard" />
        <Skeleton height={100} radius={radius.lg} style={{ margin: space[4] }} />
      </Screen>
    );
  }

  if (!isAdmin) {
    return (
      <Screen>
        <AppHeader title="Dashboard" />
        <EmptyState
          emoji="🔒"
          title="Admin only"
          message="The all-businesses dashboard is restricted to platform admins. View your own store's performance instead."
          actionLabel="My business"
          onAction={() => router.replace('/my-dashboard')}
        />
      </Screen>
    );
  }

  if (loaded && error && realOrders.length === 0) {
    return (
      <Screen>
        <AppHeader title="Dashboard" />
        <ErrorState title="Couldn't load the dashboard" onRetry={() => loadOrders()} />
      </Screen>
    );
  }

  if (!loaded && realOrders.length === 0) {
    return (
      <Screen>
        <AppHeader title="Dashboard" />
        <View style={styles.skeletons}>
          <Skeleton height={220} />
          <Skeleton height={78} />
          <Skeleton height={78} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll onRefresh={onRefresh} refreshing={refreshing} contentContainerStyle={styles.page}>
      <AppHeader title="📊 Global dashboard" subtitle="● Live · all businesses" style={styles.header} />

      <View style={styles.body}>
        <StatGrid>
          <StatTile
            emoji="💰"
            value={shortMoney(totalRevenue)}
            label="Total revenue"
            foot={hasOrders ? `+${formatPrice(kpi.today)} today` : 'No orders yet'}
            footTone="success"
          />
          <StatTile
            emoji="🛍️"
            value={kpi.monthOrders.toLocaleString()}
            label="Orders / month"
            foot={`${formatPrice(kpi.month)} this month`}
          />
          <StatTile
            emoji="📦"
            value={unitsSold.toLocaleString()}
            label="Units sold"
            foot={hasOrders ? 'from orders' : 'lifetime'}
          />
          <StatTile
            emoji="🚚"
            value={supplierCount.toLocaleString()}
            label="Suppliers"
            foot={`${verifiedSuppliers} verified`}
          />
        </StatGrid>

        <DashCard
          title="📈 Revenue trend"
          sub="Last 6 months"
          right={growthPct !== 0 ? (
            <View style={styles.growthPill}>
              <Text variant="caption" weight="bold" tone={growthPct > 0 ? 'success' : 'danger'}>
                {growthPct > 0 ? '🚀 +' : '📉 '}{growthPct}%
              </Text>
            </View>
          ) : null}
        >
          {hasOrders ? (
            <TrendChart
              points={monthly.map(m => ({ label: m.month, revenue: m.revenue, profit: 0, orders: m.orders }))}
            />
          ) : (
            <EmptyState
              emoji="📈"
              title="No sales yet"
              message="Your revenue trend appears here once orders come in."
              style={styles.innerEmpty}
            />
          )}
        </DashCard>

        <DashCard title="🏆 Top products">
          {topProducts.length === 0 ? (
            <Text variant="bodySm" tone="muted">No products yet.</Text>
          ) : (
            topProducts.map((p, i) => (
              <MetricBar
                key={p.id}
                rank={i + 1}
                icon="📦"
                name={p.name}
                value={p.sold.toLocaleString()}
                fraction={p.sold / maxTopSold}
              />
            ))
          )}
        </DashCard>

        <DashCard title="🗂️ By category">
          {catShown.length === 0 ? (
            <Text variant="bodySm" tone="muted">No category sales yet.</Text>
          ) : (
            catShown.map(c => (
              <MetricBar
                key={c.id}
                icon={c.icon}
                name={c.name}
                value={shortMoney(c.revenue)}
                fraction={c.revenue / maxCatRev}
                color={c.color}
              />
            ))
          )}
        </DashCard>

        <DashCard title="🗓️ Monthly orders" sub={`${lastMonthOrd} this month`}>
          <OrdersBars points={monthly.map(m => ({ key: m.key, label: m.month, orders: m.orders }))} />
        </DashCard>

        <DashCard
          title="🕐 Recent orders"
          right={(
            <Pressable accessibilityRole="link" hitSlop={8} onPress={() => router.push('/orders')}>
              <Text variant="caption" weight="bold" tone="primary">View all →</Text>
            </Pressable>
          )}
        >
          {recentOrders.length === 0 ? (
            <Text variant="bodySm" tone="muted">No orders yet.</Text>
          ) : (
            recentOrders.map(o => (
              <Pressable
                key={o.id}
                accessibilityRole="button"
                accessibilityLabel={`Order ${o.id}, ${o.customerName}`}
                onPress={() => router.push(`/orders/${o.id}`)}
                style={styles.orderRow}
              >
                <View style={styles.orderText}>
                  <Text variant="bodySm" weight="semibold" truncate>{o.customerName}</Text>
                  <Text variant="caption" tone="light" truncate>{o.id}</Text>
                </View>
                <Text variant="bodySm" weight="bold">{formatPrice(Number(o.total) || 0)}</Text>
                <StatusPill status={o.status} />
              </Pressable>
            ))
          )}
        </DashCard>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 0 },
  header: { marginBottom: space[3] },
  body: { paddingHorizontal: space[4], gap: space[4] },
  skeletons: { padding: space[4], gap: space[3] },

  growthPill: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: 4,
  },

  innerEmpty: { paddingVertical: space[6] },

  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingVertical: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderLight,
  },
  orderText: { flex: 1, minWidth: 0 },
});
