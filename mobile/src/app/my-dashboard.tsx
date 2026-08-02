/**
 * My business — the seller's dashboard.
 *
 * PORT OF: views/BusinessDashboardView.tsx
 *
 * Every figure is scoped to the SIGNED-IN store: revenue and units count only
 * the line-items this store sells, so an order split across sellers contributes
 * only this store's share. That scoping is the whole point of the screen and is
 * carried over unchanged.
 *
 * TWO DELIBERATE DEPARTURES FROM THE WEB VIEW
 *
 *  1. Revenue is shown NET of the platform fee the store absorbed
 *     (`feePaidByStore`). The web view subtracted it from profit only, so a
 *     seller read a revenue figure larger than the money their wallet would
 *     ever pay out. Profit is unchanged — (revenue − fee) − cost is the same
 *     number the web computes — but the headline now matches the wallet card
 *     directly above it. See the note on `Order` in lib/types.ts.
 *
 *  2. The download is a CSV, not a PDF. The web builds an HTML report and hands
 *     it to `window.print()`; a phone has no print dialog and no pop-up window.
 *     A spreadsheet is also the more useful artefact here — sellers keep these
 *     as their own off-platform backup. The file is composed by the shared
 *     lib/dashboardCsv.ts, so its numbers are the web's numbers.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';

import { AppHeader, HeaderAction } from '@/components/AppHeader';
import { RouteGuard } from '@/components/RouteGuard';
import {
  DashCard, KeyValue, MetricBar, Notice, OrdersBars, StatGrid, StatTile, StatusPill,
} from '@/components/seller/kit';
import { WalletCard } from '@/components/seller/WalletCard';
import { shareCsv } from '@/components/seller/shareCsv';
import { TrendChart } from '@/components/seller/TrendChart';
import { useApp } from '@/context/AppContext';
import { authHeaders } from '@/lib/clientAuth';
import { CATEGORIES } from '@/lib/data';
import {
  dashboardSummaryCsv, storeSlug, type ExportOrder,
} from '@/lib/dashboardCsv';
import {
  PERIOD_META, bucketIndexFor, buildBuckets, currentPeriodRange, shortMoney,
  type Period,
} from '@/lib/dashboardPeriod';
import { downloadWithAuth } from '@/lib/downloadFile';
import { pollFetch } from '@/lib/pollFetch';
import { isRevenueOrder, orderChannel } from '@/lib/revenue';
import {
  SUBSCRIPTION_NOTICE_DAYS, SUBSCRIPTION_TRIAL_DAYS, deriveSubscription,
} from '@/lib/subscription';
import { summarise, totals as creditTotals, outstanding, type ExportInvoice } from '@/lib/creditExport';
import { useLiveRefresh } from '@/lib/useLiveRefresh';
import { useRealtimePing } from '@/lib/useRealtimePing';
import { useStoreActor } from '@/lib/useStoreActor';
import type { CartItem, Order, Product } from '@/lib/types';
import {
  Button, Chip, EmptyState, ErrorState, Screen, Skeleton, Text,
} from '@/ui';
import { colors, formatPrice, gradients, layout, radius, shadow, space } from '@/theme';

/** One claim row from /api/business-products. */
interface BpRow {
  isActive?: boolean;
  product?: Product | null;
  customPrice?: number;
  stockQty?: number;
  moq?: number;
}

type Channel = 'all' | 'online' | 'pos';

export default function BusinessDashboardScreen() {
  return (
    <RouteGuard path="/my-dashboard">
      <BusinessDashboard />
    </RouteGuard>
  );
}

function BusinessDashboard() {
  const router = useRouter();
  // Owner OR a staff cashier holding the 'dashboard' privilege.
  const actor = useStoreActor();
  const currentSupplier = actor.store;
  const supplierId = actor.storeId;
  const { state, toast } = useApp();

  const sub = useMemo(() => deriveSubscription(currentSupplier), [currentSupplier]);

  const [claimedProducts, setClaimedProducts] = useState<Product[]>([]);
  const [realOrders, setRealOrders] = useState<Order[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [channel, setChannel] = useState<Channel>('all');
  const [period, setPeriod] = useState<Period>('month');
  const [exporting, setExporting] = useState(false);
  const [downloadingCredit, setDownloadingCredit] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (supplierId == null) return;
    if (!silent) setLoaded(false);
    try {
      // Conditional polling: an unchanged dashboard costs a 304 with no body
      // and — crucially — no setState, so the KPIs and chart don't re-render
      // (and the chart's tapped point isn't lost) every 30 seconds.
      const hdrs = await authHeaders();
      const [bpRes, oRes] = await Promise.all([
        pollFetch<BpRow[]>(`/api/business-products?supplierId=${supplierId}`, { headers: hdrs }, { force: !silent }),
        pollFetch<Order[]>(`/api/orders?supplierId=${supplierId}`, { headers: hdrs }, { force: !silent }),
      ]);
      if (!bpRes.ok || !oRes.ok) throw new Error('request failed');
      if (!bpRes.changed && !oRes.changed) { setError(false); if (!silent) setLoaded(true); return; }

      setError(false);
      if (Array.isArray(bpRes.data)) {
        const claimed = bpRes.data
          .filter((row): row is BpRow & { product: Product } => Boolean(row.isActive && row.product))
          .map(row => ({
            ...row.product,
            price: Number(row.customPrice ?? row.product.price),
            // This store's cost is what it pays the wholesaler — the catalog's
            // own price, not the wholesaler's input cost.
            cost: Number(row.product.price),
            stock: Number(row.stockQty ?? 0),
            moq: row.moq ?? 1,
          }) as Product);
        setClaimedProducts(claimed);
      }
      if (Array.isArray(oRes.data)) setRealOrders(oRes.data);
    } catch {
      // Keep the last good data on a silent refresh; only show the error screen
      // when the FIRST load fails and there is nothing to display.
      if (!silent) setError(true);
    } finally {
      if (!silent) setLoaded(true);
    }
  }, [supplierId]);

  useEffect(() => { load(); }, [load]);
  useRealtimePing([supplierId != null ? `store:${supplierId}` : null], () => load(true));
  useLiveRefresh(() => load(true), { enabled: supplierId != null, intervalMs: 30000 });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try { await load(); } finally { setRefreshing(false); }
  }, [load]);

  /* Everything this store sells: catalog rows it OWNS + rows it CLAIMS.
     Without the owned rows a store selling its own products showed $0. */
  const products = useMemo(() => {
    const byId = new Map<number, Product>();
    for (const p of state.products) if (p.supplierId === supplierId) byId.set(p.id, p);
    for (const p of claimedProducts) byId.set(p.id, p);   // the claim wins
    return Array.from(byId.values());
  }, [state.products, supplierId, claimedProducts]);

  const prodById = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const myProductIds = useMemo(() => new Set(products.map(p => p.id)), [products]);

  /**
   * The price this line ACTUALLY sold for. The order snapshots a tier-adjusted
   * unit price at sale time; reading today's catalog price instead means
   * raising a price retroactively inflates last week's revenue.
   */
  const soldUnitPrice = useCallback((it: CartItem) => {
    const snap = it.unitPrice ?? it.price;
    return Number.isFinite(Number(snap)) ? Number(snap) : (prodById.get(it.id)?.price ?? 0);
  }, [prodById]);

  /** The slice of the platform fee this store chose to absorb ("fee on us"). */
  const orderStoreFee = useCallback(
    (o: Order) => (Number.isFinite(Number(o.feePaidByStore)) ? Number(o.feePaidByStore) : 0),
    [],
  );

  /** This store's line-item share, NET of any fee it absorbed — see the header. */
  const orderRevenue = useCallback((o: Order) => {
    const gross = (o.items ?? []).reduce(
      (s, it) => (myProductIds.has(it.id) ? s + soldUnitPrice(it) * (Number(it.qty) || 0) : s), 0);
    return gross > 0 ? gross - orderStoreFee(o) : 0;
  }, [myProductIds, soldUnitPrice, orderStoreFee]);

  /** Gross share, before the fee — the basis for "did this order involve us". */
  const orderGross = useCallback((o: Order) =>
    (o.items ?? []).reduce(
      (s, it) => (myProductIds.has(it.id) ? s + soldUnitPrice(it) * (Number(it.qty) || 0) : s), 0),
  [myProductIds, soldUnitPrice]);

  const orderCost = useCallback((o: Order) =>
    (o.items ?? []).reduce((s, it) => {
      if (!myProductIds.has(it.id)) return s;
      const p = prodById.get(it.id);
      return p ? s + (p.cost ?? 0) * (Number(it.qty) || 0) : s;
    }, 0),
  [myProductIds, prodById]);

  const orderUnits = useCallback((o: Order) =>
    (o.items ?? []).reduce((s, it) => (myProductIds.has(it.id) ? s + (Number(it.qty) || 0) : s), 0),
  [myProductIds]);

  /* Orders that actually contain something this store sells (revenue only). */
  const allMyOrders = useMemo(
    () => realOrders.filter(o => isRevenueOrder(o) && orderGross(o) > 0),
    [realOrders, orderGross],
  );

  const channelCounts = useMemo(() => {
    let online = 0, pos = 0;
    for (const o of allMyOrders) (orderChannel(o) === 'pos' ? pos++ : online++);
    return { all: allMyOrders.length, online, pos };
  }, [allMyOrders]);

  const myOrders = useMemo(
    () => (channel === 'all' ? allMyOrders : allMyOrders.filter(o => orderChannel(o) === channel)),
    [allMyOrders, channel],
  );

  const buckets = useMemo(() => buildBuckets(period), [period]);

  const periodOrders = useMemo(() => {
    const from = buckets[0]?.start.getTime() ?? 0;
    return myOrders.filter(o => new Date(o.createdAt).getTime() >= from);
  }, [myOrders, buckets]);

  const series = useMemo(() => {
    const rows = buckets.map(b => ({
      key: b.key, label: b.label, revenue: 0, cost: 0, profit: 0, orders: 0, units: 0,
    }));
    for (const o of periodOrders) {
      const i = bucketIndexFor(new Date(o.createdAt), buckets);
      if (i < 0) continue;
      const rev = orderRevenue(o);
      const cost = orderCost(o);
      rows[i].revenue += rev;
      rows[i].cost += cost;
      rows[i].profit += rev - cost;
      rows[i].orders += 1;
      rows[i].units += orderUnits(o);
    }
    return rows;
  }, [periodOrders, buckets, orderRevenue, orderCost, orderUnits]);

  /** This bucket vs the previous one — the comparison an owner expects. */
  const growthPct = useMemo(() => {
    if (series.length < 2) return 0;
    const curr = series[series.length - 1].revenue;
    const prev = series[series.length - 2].revenue;
    if (prev <= 0) return curr > 0 ? 100 : 0;
    return Math.round(((curr - prev) / prev) * 100);
  }, [series]);

  const totals = useMemo(() => series.reduce((t, s) => ({
    revenue: t.revenue + s.revenue,
    cost: t.cost + s.cost,
    profit: t.profit + s.profit,
    orders: t.orders + s.orders,
    units: t.units + s.units,
  }), { revenue: 0, cost: 0, profit: 0, orders: 0, units: 0 }), [series]);

  const marginPct = totals.revenue > 0 ? Math.round((totals.profit / totals.revenue) * 100) : 0;
  const avgOrder = totals.orders > 0 ? totals.revenue / totals.orders : 0;

  const catRevenue = useMemo(() => {
    const map: Record<string, number> = {};
    for (const o of periodOrders) {
      for (const it of o.items ?? []) {
        const p = prodById.get(it.id);
        if (!p) continue;
        map[p.category] = (map[p.category] ?? 0) + p.price * (Number(it.qty) || 0);
      }
    }
    return CATEGORIES.map(c => ({ ...c, revenue: map[c.id] ?? 0 }))
      .filter(c => c.revenue > 0)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);
  }, [periodOrders, prodById]);
  const maxCatRev = catRevenue[0]?.revenue || 1;

  /* Best sellers by units ACTUALLY SOLD in the period — not the product's
     all-time `sold` counter, which ignores the filter entirely. */
  const topProducts = useMemo(() => {
    const tally = new Map<number, { id: number; name: string; units: number; revenue: number }>();
    for (const o of periodOrders) {
      for (const it of o.items ?? []) {
        if (!myProductIds.has(it.id)) continue;
        const p = prodById.get(it.id);
        if (!p) continue;
        const row = tally.get(it.id) ?? { id: it.id, name: p.name, units: 0, revenue: 0 };
        row.units += Number(it.qty) || 0;
        row.revenue += (p.price ?? 0) * (Number(it.qty) || 0);
        tally.set(it.id, row);
      }
    }
    return Array.from(tally.values()).sort((a, b) => b.units - a.units).slice(0, 5);
  }, [periodOrders, prodById, myProductIds]);
  const maxTopUnits = topProducts[0]?.units || 1;

  /* ── Credit book ("deyn") ──────────────────────────────────────────
     Takings can look healthy while most of the money went out on credit and
     never came back, so this is kept separate from revenue rather than folded
     into it. */
  const [invoices, setInvoices] = useState<ExportInvoice[]>([]);

  useEffect(() => {
    if (supplierId == null) { setInvoices([]); return; }
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/invoices?supplierId=${supplierId}`, { headers: await authHeaders() });
        if (!r.ok) return;                    // ledger not deployed — panel stays hidden
        const rows = await r.json();
        if (!cancelled && Array.isArray(rows)) setInvoices(rows as ExportInvoice[]);
      } catch { /* a dashboard must still render without the ledger */ }
    })();
    return () => { cancelled = true; };
  }, [supplierId]);

  const periodCredit = useMemo(() => {
    const from = buckets[0]?.start.getTime() ?? 0;
    return summarise(invoices.filter(i => new Date(i.createdAt).getTime() >= from));
  }, [invoices, buckets]);
  const periodOwed = useMemo(() => creditTotals(periodCredit), [periodCredit]);

  /** Everything still unpaid, whenever it was rung up — the number a shop
   *  actually chases. Old debt is exactly what a period window hides. */
  const allTimeOwed = useMemo(
    () => invoices.reduce((s, i) => s + outstanding(i), 0),
    [invoices],
  );

  const recentOrders = useMemo(
    () => [...myOrders].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 8),
    [myOrders],
  );

  /* ── Export ───────────────────────────────────────────────────────
     The chart shows a trend; the file is about ONE period. So the export
     re-filters from scratch rather than reusing the on-screen series. */
  const downloadReport = useCallback(async () => {
    setExporting(true);
    try {
      const now = new Date();
      const range = currentPeriodRange(period, now);
      const storeName = currentSupplier?.name ?? 'My store';

      const inRange = myOrders.filter(o => {
        const t = new Date(o.createdAt).getTime();
        return t >= range.start.getTime() && t < range.end.getTime();
      });

      // Reshaped to THIS STORE'S share before it reaches the CSV builder: the
      // raw order total belongs to whoever else was in the basket too.
      const rows: ExportOrder[] = inRange.map(o => ({
        id: o.id,
        createdAt: o.createdAt,
        status: o.status,
        total: orderRevenue(o),
        customerName: o.customerName,
        paymentMethod: o.paymentMethod,
        sessionId: o.sessionId,
        cashierName: o.cashierName,
        items: (o.items ?? [])
          .filter(it => myProductIds.has(it.id))
          .map(it => {
            const p = prodById.get(it.id);
            return {
              name: p?.name ?? `#${it.id}`,
              qty: Number(it.qty) || 0,
              price: soldUnitPrice(it),
              cost: p?.cost ?? 0,
              category: p?.category ?? null,
            };
          }),
      }));

      const csv = dashboardSummaryCsv({
        storeName,
        rangeLabel: `${PERIOD_META[period].label} · ${range.label}`
          + (channel === 'online' ? ' · Online sales'
            : channel === 'pos' ? ' · In-store sales' : ''),
        generatedAt: now,
        orders: rows,
        owed: invoices.length
          ? { customers: periodOwed.customers, outstanding: allTimeOwed }
          : undefined,
      });

      const slug = storeSlug(storeName, supplierId ?? 0);
      await shareCsv(
        `dashboard-${PERIOD_META[period].label.toLowerCase()}-${slug}-${now.toISOString().slice(0, 10)}.csv`,
        csv,
      );
    } catch {
      toast('Could not build the report', 'error');
    } finally {
      setExporting(false);
    }
  }, [period, channel, myOrders, orderRevenue, myProductIds, prodById, soldUnitPrice,
      currentSupplier, supplierId, invoices, periodOwed, allTimeOwed, toast]);

  const downloadCredits = useCallback(async () => {
    if (supplierId == null) return;
    setDownloadingCredit(true);
    try {
      await downloadWithAuth(
        `/api/invoices/export?supplierId=${supplierId}&period=${period}&shape=summary`,
        `credits-${period}.csv`,
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Download failed', 'error');
    } finally {
      setDownloadingCredit(false);
    }
  }, [supplierId, period, toast]);

  /* ── Gates ────────────────────────────────────────────────────────── */

  if (!actor.loading && supplierId == null) {
    return (
      <Screen>
        <AppHeader title="My business" />
        <EmptyState
          emoji="🏪"
          title="No business account"
          message="Sign in with a business account to see your dashboard."
          actionLabel="Go to Explore"
          onAction={() => router.replace('/')}
        />
      </Screen>
    );
  }

  if (loaded && error && products.length === 0) {
    return (
      <Screen>
        <AppHeader title="My business" />
        <ErrorState
          title="Couldn't load your dashboard"
          message="Check your connection and try again."
          onRetry={() => load()}
        />
      </Screen>
    );
  }

  if (!loaded && realOrders.length === 0) {
    return (
      <Screen>
        <AppHeader title="My business" />
        <View style={styles.skeletons}>
          <Skeleton height={112} radius={radius.lg} />
          <Skeleton height={78} />
          <Skeleton height={78} />
          <Skeleton height={220} />
        </View>
      </Screen>
    );
  }

  const periodLabel = PERIOD_META[period].sub.toLowerCase();

  return (
    <Screen scroll onRefresh={onRefresh} refreshing={refreshing} contentContainerStyle={styles.page}>
      <AppHeader
        title={currentSupplier?.name ?? 'My business'}
        subtitle={`● Live · ${PERIOD_META[period].label.toLowerCase()} view`}
        actions={<HeaderAction icon="wallet" label="Billing" onPress={() => router.push('/billing')} />}
        style={styles.header}
      />

      <View style={styles.body}>
        {/* ── Sales channel ─────────────────────────────────────── */}
        <View style={styles.chipRow}>
          {([
            { key: 'all', label: `📊 All · ${channelCounts.all}` },
            { key: 'online', label: `🌐 Online · ${channelCounts.online}` },
            { key: 'pos', label: `🏬 In-store · ${channelCounts.pos}` },
          ] as const).map(t => (
            <Chip
              key={t.key}
              label={t.label}
              active={channel === t.key}
              onPress={() => setChannel(t.key)}
            />
          ))}
        </View>

        {/* ── Subscription notices ──────────────────────────────── */}
        {sub.refundable ? (
          <Notice tone="primary">
            <Text variant="bodySm">
              ✅ Subscription active — {sub.daysLeftToRefund} day
              {sub.daysLeftToRefund === 1 ? '' : 's'} left in your{' '}
              {SUBSCRIPTION_TRIAL_DAYS}-day money-back guarantee.
            </Text>
          </Notice>
        ) : null}

        {sub.onTrial && !sub.paidAt ? (
          <Pressable onPress={() => router.push('/billing')}>
            <Notice tone="warning">
              <Text variant="bodySm">
                🎁 Free trial — {sub.daysLeftInTrial} day{sub.daysLeftInTrial === 1 ? '' : 's'} left.
                Your dashboard locks when it ends. Pay now to keep it open; your paid
                month starts when the trial finishes, so you lose none of it.
              </Text>
            </Notice>
          </Pressable>
        ) : null}

        {!sub.locked && sub.daysLeftInPeriod > 0 && sub.daysLeftInPeriod <= SUBSCRIPTION_NOTICE_DAYS ? (
          <Pressable onPress={() => router.push('/billing')}>
            <Notice tone="danger">
              <Text variant="bodySm">
                ⏳ Your monthly subscription ends in {sub.daysLeftInPeriod} day
                {sub.daysLeftInPeriod === 1 ? '' : 's'}. Renew to keep your dashboard open.
              </Text>
            </Notice>
          </Pressable>
        ) : null}

        {/* ── Hero: revenue for the selected period ─────────────── */}
        <LinearGradient
          colors={gradients.primary}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Text variant="caption" tone="onPrimary" style={styles.heroLabel}>
            REVENUE · {PERIOD_META[period].sub.toUpperCase()}
          </Text>
          <Text variant="title" tone="onPrimary" style={styles.heroValue}>
            {formatPrice(totals.revenue)}
          </Text>
          <View style={styles.heroFoot}>
            <View style={styles.heroPill}>
              <Text variant="caption" weight="bold" tone="onPrimary">
                {totals.orders === 0
                  ? 'No sales in this period'
                  : `${growthPct >= 0 ? '▲' : '▼'} ${Math.abs(growthPct)}% vs previous`}
              </Text>
            </View>
            {totals.orders > 0 ? (
              <Text variant="caption" tone="onPrimary">
                {formatPrice(avgOrder)} average order
              </Text>
            ) : null}
          </View>
        </LinearGradient>

        {/* ── Stat tiles, two per row ───────────────────────────── */}
        <StatGrid>
          <StatTile
            emoji="💵"
            value={shortMoney(totals.profit)}
            label="Profit"
            foot={totals.orders > 0 ? `${marginPct}% margin` : '—'}
            footTone={totals.profit >= 0 ? 'success' : 'danger'}
          />
          <StatTile
            emoji="🧾"
            value={shortMoney(totals.cost)}
            label="Cost of goods"
            foot={totals.revenue > 0 ? `${Math.round((totals.cost / totals.revenue) * 100)}% of revenue` : '—'}
          />
          <StatTile
            emoji="🛍️"
            value={totals.orders.toLocaleString()}
            label="Orders"
            foot={totals.orders > 0 ? `${shortMoney(avgOrder)} avg` : '—'}
          />
          <StatTile
            emoji="📦"
            value={totals.units.toLocaleString()}
            label="Units sold"
            foot={`${products.length} product${products.length === 1 ? '' : 's'} listed`}
          />
        </StatGrid>

        {/* ── Period filter + export ────────────────────────────── */}
        <View style={styles.chipRow}>
          {(['day', 'week', 'month', 'year'] as const).map(p => (
            <Chip
              key={p}
              label={PERIOD_META[p].label}
              active={period === p}
              onPress={() => setPeriod(p)}
            />
          ))}
        </View>
        <Button
          title={exporting ? 'Preparing…' : `⬇ Download ${currentPeriodRange(period).label}`}
          variant="outline"
          size="sm"
          full
          loading={exporting}
          onPress={downloadReport}
        />

        {/* ── Trend ─────────────────────────────────────────────── */}
        <DashCard
          title="📈 Revenue & Profit"
          sub={PERIOD_META[period].sub}
          right={totals.orders > 0 && growthPct !== 0 ? (
            <View style={styles.growthPill}>
              <Text variant="caption" weight="bold" tone={growthPct > 0 ? 'success' : 'danger'}>
                {growthPct > 0 ? '🚀 +' : '📉 '}{growthPct}%
              </Text>
            </View>
          ) : null}
        >
          {totals.orders > 0 ? (
            <TrendChart
              points={series.map(s => ({
                label: s.label, revenue: s.revenue, profit: s.profit, orders: s.orders,
              }))}
            />
          ) : (
            <EmptyState
              emoji="📈"
              title="No sales in this period"
              message="Try a wider period — your trend appears here once orders come in."
              style={styles.innerEmpty}
            />
          )}
        </DashCard>

        {/* ── Orders per bucket ─────────────────────────────────── */}
        <DashCard title="🗓️ Orders" sub={`${totals.orders} in the ${periodLabel}`}>
          <OrdersBars points={series.map(s => ({ key: s.key, label: s.label, orders: s.orders }))} />
        </DashCard>

        {/* ── Top products ──────────────────────────────────────── */}
        <DashCard title="🏆 Top products" sub={PERIOD_META[period].sub}>
          {topProducts.length === 0 ? (
            <Text variant="bodySm" tone="muted">No sales in this period.</Text>
          ) : (
            topProducts.map((p, i) => (
              <MetricBar
                key={p.id}
                rank={i + 1}
                icon="📦"
                name={p.name}
                value={p.units.toLocaleString()}
                fraction={p.units / maxTopUnits}
              />
            ))
          )}
        </DashCard>

        {/* ── By category ───────────────────────────────────────── */}
        <DashCard title="🗂️ By category" sub={PERIOD_META[period].sub}>
          {catRevenue.length === 0 ? (
            <Text variant="bodySm" tone="muted">No category sales yet.</Text>
          ) : (
            catRevenue.map(c => (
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

        {/* ── Customer credit ───────────────────────────────────
            Only shown once a store actually keeps a credit book — a cash-only
            shop should not be shown an empty debt panel. */}
        {invoices.length > 0 ? (
          <DashCard title="🧾 Owed by customers" sub={PERIOD_META[period].sub}>
            <View style={styles.creditTiles}>
              <View style={styles.creditTile}>
                <Text variant="caption" tone="muted">
                  Given on credit · {PERIOD_META[period].label}
                </Text>
                <Text variant="price">{formatPrice(periodOwed.billed)}</Text>
                <Text variant="caption" tone="muted">
                  {periodOwed.invoices} invoice{periodOwed.invoices === 1 ? '' : 's'} ·{' '}
                  {formatPrice(periodOwed.paid)} repaid
                </Text>
              </View>
              <View style={styles.creditTile}>
                <Text variant="caption" tone="muted">Still owed · all time</Text>
                <Text variant="price" tone={allTimeOwed > 0 ? 'danger' : 'default'}>
                  {formatPrice(allTimeOwed)}
                </Text>
                <Text variant="caption" tone="muted">across every unpaid invoice</Text>
              </View>
            </View>

            {periodCredit.length === 0 ? (
              <Text variant="bodySm" tone="muted">No credit given in the {periodLabel}.</Text>
            ) : (
              periodCredit.slice(0, 8).map(c => (
                <KeyValue
                  key={c.customerId}
                  label={`${c.customerName} · ${formatPrice(c.paid)} paid`}
                  value={formatPrice(c.outstanding)}
                  tone={c.outstanding > 0 ? 'danger' : 'muted'}
                  strong
                />
              ))
            )}

            <Button
              title={downloadingCredit ? 'Preparing…' : '⬇️ Download this list (CSV)'}
              variant="outline"
              size="sm"
              full
              loading={downloadingCredit}
              onPress={downloadCredits}
            />
          </DashCard>
        ) : null}

        {/* ── Wallet ────────────────────────────────────────────── */}
        {supplierId != null ? <WalletCard supplierId={supplierId} /> : null}

        {/* ── Recent orders ─────────────────────────────────────── */}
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
                <Text variant="bodySm" weight="bold">{formatPrice(orderRevenue(o))}</Text>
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
  body: { paddingHorizontal: layout.screenPadding, gap: space[4] },
  skeletons: { padding: layout.screenPadding, gap: space[3] },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },

  hero: {
    borderRadius: radius.lg,
    padding: space[5],
    gap: space[1],
    ...shadow.primary,
  },
  heroLabel: { color: colors.onPrimary, opacity: 0.85, letterSpacing: 0.6 },
  heroValue: { fontSize: 34, lineHeight: 40 },
  heroFoot: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space[2], marginTop: space[1] },
  heroPill: {
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: 3,
  },

  growthPill: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: 4,
  },

  innerEmpty: { paddingVertical: space[6] },

  creditTiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  creditTile: {
    flexBasis: '46%',
    flexGrow: 1,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    padding: space[3],
    gap: 2,
  },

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
