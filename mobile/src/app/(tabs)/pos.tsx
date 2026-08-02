/**
 * Point of Sale — the till.
 *
 * PORT OF: views/PosView.tsx
 *
 * The web view splits into a two-column desktop layout and a phone overlay;
 * this screen only ever needs the phone case, so the product grid gets the
 * whole screen and the running sale lives in `SaleSheet`, reached through a
 * permanent total bar pinned above the tab bar — the direct replacement for
 * the web's `pos-sale-toggle` title-bar button.
 *
 * ASSEMBLY, not a rewrite: every piece below (ProductTile, BarcodeScannerSheet,
 * SaleSheet, CheckoutSheet, Receipt) already exists in src/components/pos/.
 * This file owns session lifecycle, the cart, money derivation (subtotal,
 * discount, tier pricing, the platform fee) and wiring the pieces together —
 * no money math is duplicated inside any child.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { FlashList } from '@shopify/flash-list';

import { RouteGuard } from '@/components/RouteGuard';
import { AppHeader, HeaderAction } from '@/components/AppHeader';
import { GridCell, gridContentPadding } from '@/components/browse/grid';
import { BarcodeScannerSheet } from '@/components/pos/BarcodeScannerSheet';
import { CheckoutSheet } from '@/components/pos/CheckoutSheet';
import { ProductTile } from '@/components/pos/ProductTile';
import { Receipt } from '@/components/pos/Receipt';
import { SaleSheet } from '@/components/pos/SaleSheet';
import type { ParkedCart, PosLine, PosSettings, Split } from '@/components/pos/types';

import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { useCashier } from '@/context/CashierContext';

import { authHeaders } from '@/lib/clientAuth';
import { isOnline } from '@/lib/compat/net';
import { stockedCategories } from '@/lib/data';
import { computePlatformFee, type FeeLine } from '@/lib/fees';
import { enqueueOrder, flushQueue, onQueueChange, queueCount } from '@/lib/offlineQueue';
import { readReceiptSettings, type ReceiptSettings } from '@/lib/receiptSettings';
import { unitPriceFor } from '@/lib/tierPricing';
import type { CartItem, Customer, PaymentMethod, PosSession, Product } from '@/lib/types';
import { useMyProductIds } from '@/lib/useMyProductIds';

import { Button, Chip, EmptyState, Icon, Input, Screen, Sheet, Skeleton, Spinner, Text } from '@/ui';
import { colors, formatPrice, layout, radius, shadow, space } from '@/theme';

/** Three compact tiles fit a phone's width comfortably; ProductTile is small
 *  and photo-led by design (see its own doc comment), unlike the 2-column
 *  ProductCard grid on Explore. */
const POS_COLUMNS = 3;

const PARK_KEY = 'mg_parked_carts';
function readParked(): ParkedCart[] {
  try { return JSON.parse(localStorage.getItem(PARK_KEY) ?? '[]'); } catch { return []; }
}
function writeParked(carts: ParkedCart[]) {
  try { localStorage.setItem(PARK_KEY, JSON.stringify(carts)); } catch { /* storage full */ }
}

/** Settings → Point of Sale, in the same `mogarenta_settings` blob src/app/settings.tsx
 *  already reads and writes — kept view-local exactly like the web PosView does. */
const SETTINGS_KEY = 'mogarenta_settings';
function readPosSettings(): PosSettings {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    return {
      defaultPayment: (['cash', 'waafi', 'card'].includes(s.defaultPayment) ? s.defaultPayment : 'cash') as PaymentMethod,
      requireCustomerName: !!s.requireCustomerName,
      autoPrint: !!s.autoPrint,
    };
  } catch {
    return { defaultPayment: 'cash', requireCustomerName: false, autoPrint: false };
  }
}

interface ReceiptData {
  items: CartItem[];
  name: string;
  subtotal: number;
  discount: number;
  /** Platform fee actually charged on this sale (waafi only — see lib/fees). */
  fee: number;
  total: number;
  method: string;
}

/** Live connectivity, sourced from the one place the app is told to read it
 *  (`isOnline()` — see HANDOFF §9). NetInfo only triggers a re-check here; the
 *  boolean itself always comes from the same function the offline queue uses,
 *  so the UI badge and the "queue vs. send" decision can never disagree. */
function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(isOnline());
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(() => setOnline(isOnline()));
    return unsubscribe;
  }, []);
  return online;
}

export default function PosScreen() {
  return (
    <RouteGuard path="/pos">
      <PosBody />
    </RouteGuard>
  );
}

function PosBody() {
  const { state, toast, reloadProducts, getStock } = useApp();
  const { user } = useAuth();
  const { cashier } = useCashier();
  const { products, suppliers, loading } = state;
  const online = useOnlineStatus();

  /* ── Session ─────────────────────────────────────────────────── */
  const [session, setSession] = useState<PosSession | null | 'loading'>('loading');
  const [showOpenSheet, setShowOpenSheet] = useState(false);
  const [cashierNameInput, setCashierNameInput] = useState('');
  const [openingFloatInput, setOpeningFloatInput] = useState('0');
  const [openingBusy, setOpeningBusy] = useState(false);

  const [showCloseSheet, setShowCloseSheet] = useState(false);
  const [closingCountedInput, setClosingCountedInput] = useState('');
  const [closeNotesInput, setCloseNotesInput] = useState('');
  const [closingBusy, setClosingBusy] = useState(false);
  const [sessionReport, setSessionReport] = useState<{
    totalOrders: number; totalRevenue: number; cashRevenue: number; expectedCash: number;
  } | null>(null);

  /* ── Cart / park / sale sheet ───────────────────────────────── */
  const [posCart, setPosCart] = useState<CartItem[]>([]);
  const [parkedCarts, setParkedCarts] = useState<ParkedCart[]>([]);
  const [showParked, setShowParked] = useState(false);
  const [saleSheetOpen, setSaleSheetOpen] = useState(false);

  /* ── Checkout ───────────────────────────────────────────────── */
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutName, setCheckoutName] = useState('Walk-in Customer');
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [splits, setSplits] = useState<Split[]>([{ method: 'cash', amount: '' }]);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [lastOrderId, setLastOrderId] = useState('');
  const [showReceipt, setShowReceipt] = useState(false);
  /** True when the receipt on screen is a plain counter print, not a sale. */
  const [printOnly, setPrintOnly] = useState(false);
  const [receiptData, setReceiptData] = useState<ReceiptData | null>(null);

  /* ── Settings (Settings → Point of Sale) ───────────────────────── */
  const [posSettings, setPosSettings] = useState<PosSettings>({
    defaultPayment: 'cash', requireCustomerName: false, autoPrint: false,
  });
  const [receiptCfg, setReceiptCfg] = useState<ReceiptSettings>(() => ({
    receiptQr: true, merchantNumber: '', receiptHeader1: '', receiptHeader2: '', receiptHeader3: '',
  }));

  /* ── Invoice a credit customer (pay later) ─────────────────────── */
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoiceCustomerId, setInvoiceCustomerId] = useState('');
  const [invoicing, setInvoicing] = useState(false);

  /* ── Product filter / scan ─────────────────────────────────────── */
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');
  const [scanOpen, setScanOpen] = useState(false);

  /* ── Offline queue badge ────────────────────────────────────────── */
  const [pendingSync, setPendingSync] = useState(0);

  /* ── Session timer ──────────────────────────────────────────────── */
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  /* ── Load session + parked carts on mount ──────────────────────── */
  useEffect(() => {
    fetch('/api/pos-sessions?current=1')
      .then(r => r.json())
      .then((d: PosSession | null) => setSession(d ?? null))
      .catch(() => setSession(null));
    setParkedCarts(readParked());
  }, []);

  useEffect(() => {
    if (cashier?.name) setCashierNameInput(cashier.name);
    else if (user?.displayName) setCashierNameInput(user.displayName);
  }, [cashier, user]);

  /* Settings live in localStorage and are edited on the Settings screen —
     re-read whenever the app regains focus so a change lands without a reload. */
  useEffect(() => {
    setPosSettings(readPosSettings());
    setReceiptCfg(readReceiptSettings());
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') {
        setPosSettings(readPosSettings());
        setReceiptCfg(readReceiptSettings());
      }
    });
    return () => sub.remove();
  }, []);

  /* ── Offline queue: badge + best-effort flush ───────────────────────
     The web app's global <SyncManager/> (app/layout.tsx) uploads queued sales
     app-wide, on ANY screen. src/app/_layout.tsx is off-limits here (HANDOFF
     §3), so the till — the only screen that ever queues a sale — flushes its
     own queue: on mount, whenever a sale is queued, and the instant
     connectivity returns. A store that never opens another screen between
     sales still syncs correctly; a true app-wide flush is a follow-up outside
     this screen's file. */
  useEffect(() => {
    const refreshCount = () => setPendingSync(queueCount());
    refreshCount();
    const off = onQueueChange(refreshCount);
    return off;
  }, []);

  useEffect(() => {
    let busy = false;
    const run = async () => {
      if (busy || queueCount() === 0) return;
      busy = true;
      try {
        const { synced } = await flushQueue();
        if (synced > 0) {
          toast(`Synced ${synced} offline sale${synced === 1 ? '' : 's'} ✓`, 'success');
          try { await reloadProducts(); } catch { /* best-effort */ }
        }
      } finally {
        busy = false;
      }
    };
    run();
    const offQueue = onQueueChange(run);
    const offNet = NetInfo.addEventListener(s => {
      if (s.isConnected !== false && s.isInternetReachable !== false) run();
    });
    return () => { offQueue(); offNet(); };
  }, [reloadProducts, toast]);

  /* ── Derived: store scope ────────────────────────────────────────── */
  const currentSupplier = useMemo(
    () => suppliers.find(s =>
      s.authUserId === user?.id ||
      (cashier ? s.authUserId === cashier.businessId : false)
    ) ?? null,
    [suppliers, user, cashier],
  );

  const { ids: myIds, scoped: myScoped } = useMyProductIds();

  // A register only ever shows its OWN store's products — matches PosView.tsx
  // exactly (unlike Inventory, POS does not price claimed listings at their
  // custom price; that gap exists in the web spec too).
  const myProducts = useMemo(
    () => (myScoped ? products.filter(p => myIds.has(p.id)) : products),
    [products, myIds, myScoped],
  );

  const availableCategories = useMemo(() => stockedCategories(myProducts), [myProducts]);

  useEffect(() => {
    if (myProducts.length === 0 || activeCategory === 'all') return;
    if (!availableCategories.some(c => c.id === activeCategory)) setActiveCategory('all');
  }, [myProducts, availableCategories, activeCategory]);

  const filtered = useMemo(() => {
    let list = myProducts;
    if (activeCategory !== 'all') list = list.filter(p => p.category === activeCategory);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode ?? '').toLowerCase().includes(q));
    }
    return list;
  }, [myProducts, activeCategory, search]);

  /* ── Derived: money ──────────────────────────────────────────────── */
  const lines: PosLine[] = useMemo(() => posCart.map(item => {
    const product = products.find(p => p.id === item.id);
    const unit = product ? unitPriceFor(product.price, product.priceTiers, item.qty) : 0;
    return { item, product, unit, lineTotal: Math.round(unit * item.qty * 100) / 100 };
  }), [posCart, products]);

  const subtotal = useMemo(
    () => Math.round(lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100,
    [lines],
  );
  const itemCount = posCart.reduce((n, i) => n + i.qty, 0);

  /* No dedicated "discount" privilege exists in lib/cashierPrivileges.ts (the
     web app never gated this either — it just relies on the server dropping a
     staff discount unless the caller holds an owner JWT, see app/api/orders
     POST). The owner running their own till (no cashier session) can always
     discount; a staff cashier needs 'settings' — the closest existing
     high-trust privilege — so a plain cashier can't quietly shave a sale. */
  const canDiscount = !cashier || cashier.privileges.includes('settings');

  const discountNum = useMemo(() => {
    if (!canDiscount) return 0;
    const d = Math.round((parseFloat(discountInput) || 0) * 100) / 100;
    return Math.min(Math.max(d, 0), subtotal);
  }, [canDiscount, discountInput, subtotal]);

  const payMethodString = useMemo(
    () => (splits.length === 1 ? splits[0].method : splits.map(s => s.method).join('+')),
    [splits],
  );
  const feeLines = useMemo<FeeLine[]>(
    () => lines.map(l => ({ price: l.unit, qty: l.item.qty, feeAbsorbedByStore: l.product?.feeAbsorbedByStore })),
    [lines],
  );
  const fee = useMemo(() => computePlatformFee(feeLines, payMethodString), [feeLines, payMethodString]);
  const net = useMemo(
    () => Math.max(0, Math.round((subtotal - discountNum + fee.buyerFee) * 100) / 100),
    [subtotal, discountNum, fee],
  );

  const sessionAge = useMemo(() => {
    if (!session || session === 'loading') return '';
    const ms = now - new Date(session.openedAt).getTime();
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }, [session, now]);

  /* ── Session handlers ───────────────────────────────────────────── */
  // A device-local register keeps the till usable OFFLINE. Its sales still
  // attribute to the store (supplier + cashier name); the server drops the
  // missing session_id on sync.
  function makeLocalSession(): PosSession {
    return {
      id: `LOCAL-SESSION-${Date.now().toString(36).toUpperCase()}`,
      openedBy: user?.id ?? cashier?.id ?? 'offline',
      cashierName: cashierNameInput.trim(),
      openedAt: new Date().toISOString(),
      closedAt: null,
      openingFloat: parseFloat(openingFloatInput) || 0,
      closingCounted: null, expectedCash: null, discrepancy: null,
      status: 'open', notes: null, local: true,
    };
  }

  async function handleOpenSession() {
    if (!cashierNameInput.trim()) { toast('Enter cashier name', 'error'); return; }
    setOpeningBusy(true);
    if (!online) {
      setSession(makeLocalSession());
      setShowOpenSheet(false);
      toast('Register opened offline — sales sync when you reconnect', 'warning');
      setOpeningBusy(false);
      return;
    }
    try {
      const res = await fetch('/api/pos-sessions', {
        method: 'POST', headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          openedBy: user?.id ?? 'anonymous',
          cashierName: cashierNameInput.trim(),
          openingFloat: parseFloat(openingFloatInput) || 0,
        }),
      });
      if (res.ok) {
        setSession(await res.json());
        setShowOpenSheet(false);
        toast('Register opened', 'success');
      } else {
        toast('Failed to open session', 'error');
      }
    } catch {
      setSession(makeLocalSession());
      setShowOpenSheet(false);
      toast('Register opened offline — sales sync when you reconnect', 'warning');
    }
    setOpeningBusy(false);
  }

  async function openCloseSheet() {
    if (!session || session === 'loading') return;
    setClosingCountedInput('');
    setCloseNotesInput('');
    setSessionReport(null);
    setShowCloseSheet(true);
    if (session.local) return; // no server report for an offline register
    try {
      const res = await fetch(`/api/pos-sessions/${session.id}`);
      if (res.ok) {
        const d = await res.json();
        setSessionReport({
          totalOrders: d.totalOrders, totalRevenue: d.totalRevenue,
          cashRevenue: d.cashRevenue, expectedCash: d.expectedCash,
        });
      }
    } catch { /* show the sheet anyway */ }
  }

  async function handleCloseSession() {
    if (!session || session === 'loading') return;
    setClosingBusy(true);
    if (session.local) {
      setSession(null);
      setShowCloseSheet(false);
      setPosCart([]);
      toast('Register closed', 'success');
      setClosingBusy(false);
      return;
    }
    try {
      const res = await fetch(`/api/pos-sessions/${session.id}`, {
        method: 'PATCH', headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ closingCounted: parseFloat(closingCountedInput) || 0, notes: closeNotesInput }),
      });
      if (res.ok) {
        setSession(null);
        setShowCloseSheet(false);
        setPosCart([]);
        toast('Register closed', 'success');
      } else {
        toast('Failed to close session', 'error');
      }
    } catch {
      toast('Network error', 'error');
    }
    setClosingBusy(false);
  }

  /* ── Cart handlers ──────────────────────────────────────────────── */
  const addToPos = useCallback((productId: number) => {
    const stock = getStock(productId);
    setPosCart(prev => {
      const existing = prev.find(i => i.id === productId);
      if (existing) {
        if (existing.qty >= stock) { toast(`Only ${stock} in stock`, 'warning'); return prev; }
        return prev.map(i => i.id === productId ? { ...i, qty: i.qty + 1 } : i);
      }
      if (stock <= 0) { toast('Out of stock', 'warning'); return prev; }
      return [...prev, { id: productId, qty: 1 }];
    });
  }, [getStock, toast]);

  function setLineQty(productId: number, qty: number) {
    setPosCart(prev => {
      if (qty <= 0) return prev.filter(i => i.id !== productId);
      if (prev.some(i => i.id === productId)) return prev.map(i => i.id === productId ? { ...i, qty } : i);
      return [...prev, { id: productId, qty }];
    });
  }

  // Scan a barcode → if the product is registered to THIS store, drop it
  // straight into the sale. Matches barcode first, then SKU as a fallback.
  function handleScan(code: string) {
    const bc = code.trim();
    if (!bc) return;
    const storeProducts = myScoped ? products.filter(p => myIds.has(p.id)) : products;
    const match = storeProducts.find(p => (p.barcode ?? '') === bc || p.sku === bc);
    if (match) { addToPos(match.id); toast(`Added ${match.name}`, 'success'); return; }
    const elsewhere = products.find(p => (p.barcode ?? '') === bc);
    if (elsewhere) { toast(`${elsewhere.name} isn't in your store yet`, 'warning'); return; }
    toast('No product matches that barcode', 'error');
  }

  /* ── Park / hold handlers ───────────────────────────────────────── */
  function parkCart() {
    if (!posCart.length) return;
    const id = Date.now().toString(36);
    const label = `Sale #${parkedCarts.length + 1} (${itemCount} item${itemCount !== 1 ? 's' : ''})`;
    const next = [...parkedCarts, { id, label, savedAt: new Date().toISOString(), items: posCart }];
    setParkedCarts(next);
    writeParked(next);
    setPosCart([]);
    setSaleSheetOpen(false);
    toast(`Cart parked — "${label}"`, 'default');
  }

  /** Print the current list WITHOUT selling anything — a quote, or a picking
   *  slip. No order id, no QR: a number that resolves to nothing is worse
   *  than none. Stock and the cart are untouched. */
  function printCart() {
    if (!posCart.length) return;
    setLastOrderId('');
    setPrintOnly(true);
    setReceiptData({
      items: [...posCart], name: checkoutName.trim(),
      subtotal, discount: 0, fee: 0, total: subtotal, method: '—',
    });
    setSaleSheetOpen(false);
    setShowReceipt(true);
  }

  function recallCart(parkedId: string) {
    const parked = parkedCarts.find(c => c.id === parkedId);
    if (!parked) return;
    setPosCart(parked.items);
    const next = parkedCarts.filter(c => c.id !== parkedId);
    setParkedCarts(next);
    writeParked(next);
    setShowParked(false);
    toast('Cart recalled', 'success');
  }

  function deleteParked(parkedId: string) {
    const next = parkedCarts.filter(c => c.id !== parkedId);
    setParkedCarts(next);
    writeParked(next);
  }

  /* ── Checkout handlers ──────────────────────────────────────────── */
  function openCheckout() {
    if (!posCart.length) return;
    setDiscountInput('');
    setSplits([{ method: posSettings.defaultPayment, amount: subtotal.toFixed(2) }]);
    setCheckoutName(posSettings.requireCustomerName ? '' : 'Walk-in Customer');
    setCheckoutPhone('');
    setInvoiceCustomerId('');
    setSaleSheetOpen(false);
    setCheckoutOpen(true);
    if (currentSupplier && customers.length === 0) {
      (async () => {
        try {
          const res = await fetch(`/api/customers?supplierId=${currentSupplier.id}`, { headers: await authHeaders() });
          const d = await res.json();
          if (Array.isArray(d)) setCustomers(d);
        } catch { /* invoicing simply stays hidden */ }
      })();
    }
  }

  function closeReceipt() {
    setShowReceipt(false);
    setReceiptData(null);
    setPrintOnly(false);
  }

  async function handlePlaceOrder() {
    if (!session || session === 'loading' || placingOrder) return;
    if (posSettings.requireCustomerName && !checkoutName.trim()) {
      toast('Customer name is required (Settings → Point of Sale)', 'error');
      return;
    }
    const tendered = splits.reduce((s, sp) => s + (parseFloat(sp.amount) || 0), 0);
    if (tendered < net - 0.01) {
      toast(`Still owed ${formatPrice(net - tendered)} — add more payment`, 'error');
      return;
    }

    const notesParts: string[] = [];
    if (discountNum > 0) notesParts.push(`Discount: ${formatPrice(discountNum)}`);
    if (splits.length > 1) notesParts.push(`Split: ${splits.map(s => `${s.method} $${s.amount}`).join(', ')}`);
    const change = Math.max(0, Math.round((tendered - net) * 100) / 100);
    if (change > 0.01) notesParts.push(`Change: ${formatPrice(change)}`);

    const orderPayload: Record<string, unknown> = {
      customerName: checkoutName.trim() || 'Walk-in Customer',
      customerPhone: checkoutPhone.trim() || '',
      userId: user?.id ?? null,
      items: posCart.map(i => ({ id: i.id, qty: i.qty })),
      paymentMethod: payMethodString,
      discount: discountNum,
      // A LOCAL (offline) register has no DB session row.
      sessionId: !session.local ? session.id : null,
      cashierName: session.cashierName,
      supplierId: currentSupplier?.id ?? null,
      notes: notesParts.length ? notesParts.join(' | ') : null,
      // An over-the-counter sale is done the instant it's paid.
      status: 'completed',
      silent: true, // nobody needs alerting about a sale rung up in front of them
    };

    setPlacingOrder(true);
    let order: { id: string; total: number } | null = null;
    let queued = false;

    // Checked up front rather than waited-out: a slow doomed request would
    // hold the cashier at "Processing…" for the full network timeout before
    // falling back. Confirmed offline → queue immediately.
    if (!online) {
      order = { id: enqueueOrder(orderPayload), total: net };
      queued = true;
    } else {
      try {
        const res = await fetch('/api/orders', {
          method: 'POST', headers: await authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(orderPayload),
        });
        if (res.ok) {
          order = await res.json();
        } else {
          const err = await res.json().catch(() => null);
          toast(err?.error ?? 'Order failed', 'error');
        }
      } catch {
        order = { id: enqueueOrder(orderPayload), total: net };
        queued = true;
      }
    }
    setPlacingOrder(false);

    if (order) {
      if (queued) toast(`Offline — sale queued (${order.id.slice(0, 12)})`, 'warning');
      const snapshot = [...posCart];
      setLastOrderId(order.id);
      setReceiptData({
        items: snapshot, name: checkoutName.trim() || 'Walk-in Customer',
        subtotal, discount: discountNum, fee: fee.buyerFee, total: order.total, method: payMethodString,
      });
      setPosCart([]);
      setCheckoutOpen(false);
      setShowReceipt(true);
      reloadProducts();
    }
  }

  /* ── Invoice the sale to a credit customer (pay later) ─────────────
     Places the order (stock moves, sale is recorded) with payment method
     'invoice', then opens a receivable on the customer's ledger. Requires a
     live connection — invoicing touches two records and needs the owner's
     store, so unlike a cash/card sale it is not queued offline. */
  async function handleInvoiceSale() {
    if (invoicing || !posCart.length) return;
    const customer = customers.find(c => c.id === invoiceCustomerId);
    if (!customer) { toast('Choose a customer to invoice', 'error'); return; }
    if (!currentSupplier) { toast('Invoicing needs the store owner account', 'error'); return; }

    setInvoicing(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST', headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          customerName: customer.name,
          customerPhone: customer.phone,
          userId: user?.id ?? null,
          items: posCart.map(i => ({ id: i.id, qty: i.qty })),
          paymentMethod: 'invoice',
          status: 'completed',
          sessionId: session && session !== 'loading' && !session.local ? session.id : null,
          cashierName: session && session !== 'loading' ? session.cashierName : null,
          supplierId: currentSupplier.id,
          notes: `Invoiced to ${customer.name} — pay later`,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        toast(err?.error ?? 'Could not place the order', 'error');
        setInvoicing(false);
        return;
      }
      const order = await res.json() as { id: string; total: number };

      const invRes = await fetch('/api/invoices', {
        method: 'POST', headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          supplierId: currentSupplier.id,
          customerId: customer.id,
          customerName: customer.name,
          items: posCart.map(i => {
            const p = products.find(x => x.id === i.id);
            return { id: i.id, name: p?.name ?? `#${i.id}`, price: p?.price ?? 0, qty: i.qty };
          }),
          discount: 0,
          orderId: order.id,
          notes: 'POS credit sale',
        }),
      });
      if (!invRes.ok) {
        const err = await invRes.json().catch(() => null);
        toast(err?.error ?? 'Order placed but the invoice was not recorded', 'warning');
      } else {
        toast(`Invoiced to ${customer.name} ✓`, 'success');
      }

      const snapshot = [...posCart];
      setLastOrderId(order.id);
      setReceiptData({
        items: snapshot, name: customer.name,
        subtotal, discount: 0, fee: 0, total: order.total, method: 'invoice',
      });
      setPosCart([]);
      setCheckoutOpen(false);
      setShowReceipt(true);
      reloadProducts();
    } catch {
      toast('Network error — nothing was recorded', 'error');
    }
    setInvoicing(false);
  }

  const renderItem = useCallback(({ item }: { item: Product }) => (
    <GridCell>
      <ProductTile
        product={item}
        stock={getStock(item.id)}
        inSale={posCart.find(i => i.id === item.id)?.qty ?? 0}
        onPress={addToPos}
      />
    </GridCell>
  ), [getStock, posCart, addToPos]);

  /* ── Render: booting ─────────────────────────────────────────────── */
  if (session === 'loading') {
    return (
      <Screen>
        <AppHeader title="Point of Sale" back={false} />
        <Spinner />
      </Screen>
    );
  }

  /* ── Render: register closed ────────────────────────────────────── */
  if (session === null) {
    return (
      <Screen>
        <AppHeader title="Point of Sale" back={false} />
        <EmptyState
          emoji="🖥️"
          title="Register is closed"
          message="Open the register to start selling."
          actionLabel="Open Register"
          onAction={() => setShowOpenSheet(true)}
        />
        {pendingSync > 0 ? (
          <View style={styles.centerNote}>
            <Text variant="caption" tone="warning">⏳ {pendingSync} sale{pendingSync === 1 ? '' : 's'} still syncing</Text>
          </View>
        ) : null}

        <Sheet
          visible={showOpenSheet}
          onClose={() => setShowOpenSheet(false)}
          title="🖥️ Open Register"
          footer={
            <View style={styles.sheetFooterRow}>
              <Button title="Cancel" variant="outline" style={styles.sheetFooterBtn} onPress={() => setShowOpenSheet(false)} />
              <Button
                title={openingBusy ? 'Opening…' : 'Open Register'}
                style={styles.sheetFooterBtn}
                loading={openingBusy}
                onPress={handleOpenSession}
              />
            </View>
          }
        >
          <Input label="Cashier name" placeholder="Your name" value={cashierNameInput} onChangeText={setCashierNameInput} autoCapitalize="words" />
          <Input
            label="Opening cash float ($)"
            placeholder="0.00"
            keyboardType="decimal-pad"
            value={openingFloatInput}
            onChangeText={setOpeningFloatInput}
          />
        </Sheet>
      </Screen>
    );
  }

  /* ── Render: main till ──────────────────────────────────────────── */
  const showSkeleton = loading && myProducts.length === 0;

  return (
    <>
      <Screen>
        <AppHeader
          title="Point of Sale"
          back={false}
          subtitle={`${session.cashierName} · ${sessionAge} open`}
          actions={<HeaderAction icon="lock" label="Close register" onPress={openCloseSheet} />}
        />

        {!online || pendingSync > 0 ? (
          <View style={[styles.syncBar, !online && styles.syncBarOffline]}>
            <Text variant="caption" weight="semibold" tone={online ? 'muted' : 'warning'}>
              {!online
                ? '📴 Offline — sales complete locally and sync when you reconnect'
                : `⏳ Syncing ${pendingSync} queued sale${pendingSync === 1 ? '' : 's'}…`}
            </Text>
          </View>
        ) : null}

        <View style={styles.toolbar}>
          <Input
            placeholder="Search by name, SKU or barcode…"
            value={search}
            onChangeText={setSearch}
            left={<Icon name="search" size={18} color={colors.textMuted} />}
            containerStyle={styles.searchField}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan a barcode to add to the sale"
            onPress={() => setScanOpen(true)}
            style={styles.scanBtn}
          >
            <Icon name="barcode" size={22} color={colors.onPrimary} />
          </Pressable>
        </View>

        {parkedCarts.length > 0 ? (
          <View style={styles.heldRow}>
            <Chip label={`⏸ Held (${parkedCarts.length})`} onPress={() => setShowParked(true)} />
          </View>
        ) : null}

        {availableCategories.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            <Chip label="All" active={activeCategory === 'all'} onPress={() => setActiveCategory('all')} />
            {availableCategories.map(cat => (
              <Chip
                key={cat.id}
                label={`${cat.icon} ${cat.name}`}
                active={activeCategory === cat.id}
                onPress={() => setActiveCategory(cat.id)}
              />
            ))}
          </ScrollView>
        ) : null}

        {showSkeleton ? (
          <View style={[styles.skeletonRow, gridContentPadding]}>
            {Array.from({ length: 9 }).map((_, i) => (
              <View key={i} style={styles.skeletonCell}>
                <Skeleton height={92} radius={radius.md} />
                <View style={styles.skeletonBody}>
                  <Skeleton height={11} width="85%" />
                  <Skeleton height={11} width="50%" />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <FlashList
            data={filtered}
            numColumns={POS_COLUMNS}
            keyExtractor={p => String(p.id)}
            renderItem={renderItem}
            extraData={renderItem}
            style={styles.grid}
            contentContainerStyle={{ ...gridContentPadding, paddingTop: space[2], paddingBottom: space[4] }}
            ListEmptyComponent={
              myProducts.length === 0 ? (
                <EmptyState
                  emoji="🏪"
                  title="No products in your store yet"
                  message="Add products in Inventory, then come back to start selling."
                />
              ) : (
                <EmptyState emoji="🔍" title="No products found" message="Try a different search or category." />
              )
            }
          />
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Current sale, ${itemCount} items, ${formatPrice(subtotal)}`}
          onPress={() => setSaleSheetOpen(true)}
          style={styles.saleBar}
        >
          <View style={styles.saleBarLeft}>
            <Text variant="label" tone="onPrimary">🧾 Sale</Text>
            {itemCount > 0 ? (
              <View style={styles.saleBarCount}>
                <Text variant="caption" weight="bold" tone="onPrimary">{itemCount}</Text>
              </View>
            ) : null}
          </View>
          <Text variant="subheading" tone="onPrimary">{formatPrice(subtotal)}</Text>
        </Pressable>
      </Screen>

      <SaleSheet
        visible={saleSheetOpen}
        onClose={() => setSaleSheetOpen(false)}
        lines={lines}
        subtotal={subtotal}
        stockOf={getStock}
        onSetQty={setLineQty}
        onPark={parkCart}
        onPrint={printCart}
        onPay={openCheckout}
      />

      <CheckoutSheet
        visible={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        lines={lines}
        subtotal={subtotal}
        discount={discountNum}
        fee={fee.buyerFee}
        net={net}
        customerName={checkoutName}
        onCustomerName={setCheckoutName}
        customerPhone={checkoutPhone}
        onCustomerPhone={setCheckoutPhone}
        requireCustomerName={posSettings.requireCustomerName}
        canDiscount={canDiscount}
        discountInput={discountInput}
        onDiscountInput={setDiscountInput}
        splits={splits}
        onSplits={setSplits}
        offline={!online}
        placing={placingOrder}
        onCharge={handlePlaceOrder}
        customers={customers}
        invoiceCustomerId={invoiceCustomerId}
        onInvoiceCustomer={setInvoiceCustomerId}
        invoicing={invoicing}
        onInvoice={handleInvoiceSale}
      />

      <Receipt
        visible={showReceipt}
        orderId={printOnly ? undefined : lastOrderId}
        businessName={currentSupplier?.name}
        businessIcon={currentSupplier?.icon}
        customerName={receiptData?.name ?? ''}
        paymentMethod={receiptData?.method ?? ''}
        items={receiptData?.items ?? []}
        products={products}
        subtotal={receiptData?.subtotal ?? 0}
        discount={receiptData?.discount ?? 0}
        fee={receiptData?.fee ?? 0}
        total={receiptData?.total ?? 0}
        autoPrint={printOnly ? true : posSettings.autoPrint}
        showQr={receiptCfg.receiptQr}
        merchantNumber={receiptCfg.merchantNumber}
        headerLines={[receiptCfg.receiptHeader1, receiptCfg.receiptHeader2, receiptCfg.receiptHeader3]
          .map(l => l.trim()).filter(Boolean)}
        onClose={closeReceipt}
        primaryLabel={printOnly ? '← Back to the sale' : '✚ New Sale'}
        onPrimary={closeReceipt}
        onError={msg => toast(msg, 'error')}
      />

      <BarcodeScannerSheet
        visible={scanOpen}
        onClose={() => setScanOpen(false)}
        onDetected={handleScan}
        title="Scan to add to sale"
        continuous
      />

      <Sheet visible={showParked} onClose={() => setShowParked(false)} title="⏸ Held Sales">
        {parkedCarts.length === 0 ? (
          <EmptyState emoji="⏸" title="No held sales" />
        ) : (
          parkedCarts.map(c => (
            <View key={c.id} style={styles.parkedRow}>
              <View style={styles.parkedInfo}>
                <Text variant="subheading">{c.label}</Text>
                <Text variant="caption" tone="muted">{new Date(c.savedAt).toLocaleTimeString()}</Text>
              </View>
              <View style={styles.parkedActions}>
                <Button title="Recall" size="sm" onPress={() => recallCart(c.id)} />
                <Button title="✕" size="sm" variant="outline" onPress={() => deleteParked(c.id)} />
              </View>
            </View>
          ))
        )}
      </Sheet>

      <Sheet
        visible={showCloseSheet}
        onClose={() => setShowCloseSheet(false)}
        title="🏦 Close Register"
        footer={
          <View style={styles.sheetFooterRow}>
            <Button title="Cancel" variant="outline" style={styles.sheetFooterBtn} onPress={() => setShowCloseSheet(false)} />
            <Button
              title={closingBusy ? 'Closing…' : 'Close Register'}
              style={styles.sheetFooterBtn}
              loading={closingBusy}
              onPress={handleCloseSession}
            />
          </View>
        }
      >
        {sessionReport ? (
          <View style={styles.zreport}>
            <ZRow label="Orders this session" value={String(sessionReport.totalOrders)} />
            <ZRow label="Total revenue" value={formatPrice(sessionReport.totalRevenue)} />
            <ZRow label="Cash sales" value={formatPrice(sessionReport.cashRevenue)} />
            <ZRow label="Opening float" value={formatPrice(session.openingFloat)} />
            <ZRow label="Expected in drawer" value={formatPrice(sessionReport.expectedCash)} bold />
          </View>
        ) : session.local ? null : (
          <Skeleton height={130} radius={radius.md} />
        )}

        <Input
          label="Count your cash drawer ($)"
          placeholder="0.00"
          keyboardType="decimal-pad"
          value={closingCountedInput}
          onChangeText={setClosingCountedInput}
        />

        {sessionReport && closingCountedInput !== '' ? (() => {
          const counted = parseFloat(closingCountedInput) || 0;
          const diff = counted - sessionReport.expectedCash;
          const isOver = diff >= 0;
          const diffAbs = Math.abs(diff);
          return diffAbs > 0.01 ? (
            <Text variant="bodySm" weight="bold" tone={isOver ? 'success' : 'danger'}>
              {isOver ? `+${formatPrice(diffAbs)} over` : `-${formatPrice(diffAbs)} short`}
            </Text>
          ) : (
            <Text variant="bodySm" weight="bold" tone="success">✓ Cash matches exactly</Text>
          );
        })() : null}

        <Input
          label="Notes (optional)"
          placeholder="e.g. Smooth shift"
          value={closeNotesInput}
          onChangeText={setCloseNotesInput}
        />
      </Sheet>
    </>
  );
}

function ZRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.zrow}>
      <Text variant="bodySm" tone="muted">{label}</Text>
      <Text variant={bold ? 'subheading' : 'bodySm'} weight="bold">{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  centerNote: { alignItems: 'center', paddingTop: space[2] },

  syncBar: {
    paddingHorizontal: layout.screenPadding,
    paddingVertical: space[2],
    backgroundColor: colors.surfaceAlt,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  syncBarOffline: { backgroundColor: 'rgba(245,158,11,0.12)' },

  toolbar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    paddingHorizontal: layout.screenPadding,
    paddingTop: space[3],
  },
  searchField: { flex: 1 },
  scanBtn: {
    width: layout.touchTarget,
    height: layout.touchTarget,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  heldRow: { paddingHorizontal: layout.screenPadding, paddingTop: space[2] },
  chipsRow: { gap: space[2], paddingHorizontal: layout.screenPadding, paddingTop: space[2] },

  grid: { flex: 1 },

  skeletonRow: { flexDirection: 'row', flexWrap: 'wrap', paddingTop: space[2] },
  skeletonCell: { width: `${100 / POS_COLUMNS}%`, padding: space[2] },
  skeletonBody: { gap: space[1], marginTop: space[2] },

  saleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    minHeight: layout.touchTarget + space[2],
    paddingHorizontal: layout.screenPadding,
    backgroundColor: colors.primary,
    ...shadow.primary,
  },
  saleBarLeft: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  saleBarCount: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  sheetFooterRow: { flexDirection: 'row', gap: space[2] },
  sheetFooterBtn: { flex: 1 },

  parkedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    paddingVertical: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  parkedInfo: { flex: 1, minWidth: 0, gap: 1 },
  parkedActions: { flexDirection: 'row', gap: space[2] },

  zreport: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    padding: space[3],
    gap: space[1],
  },
  zrow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
