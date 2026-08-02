/**
 * Customers — a store's own customer book, plus its credit ("deyn") ledger.
 *
 * PORT OF: views/CustomersView.tsx
 *
 * DEPARTURES FROM THE WEB VIEW
 *
 *  1. No `<select>` product picker or table pagination — there is no dropdown
 *     control on a phone and a shop's own catalog is small enough that a
 *     virtualised FlatList needs no manual paging. `usePagination` is not
 *     used here for that reason.
 *  2. The web's "Print" button opens `window.print()`, which has no phone
 *     equivalent. It becomes a native print dialog AND a shareable PDF via
 *     `expo-print` — the same substitution `components/pos/Receipt.tsx`
 *     already makes for till receipts.
 *  3. The product `<select>` inside the invoice sheet becomes an inline
 *     searchable list rather than a second modal stacked on the invoice
 *     sheet, which is unreliable on Android.
 *
 * Everything else — the credit math, the API calls, the invoice/payment
 * flow — is unchanged. `lib/creditExport.ts` (`summarise`, `outstanding`)
 * does the per-customer roll-up so this screen's numbers cannot drift from
 * the CSV export's.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { AppHeader, HeaderAction } from '@/components/AppHeader';
import { RouteGuard } from '@/components/RouteGuard';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { authHeaders } from '@/lib/clientAuth';
import { downloadWithAuth } from '@/lib/downloadFile';
import { summarise, type ExportInvoice } from '@/lib/creditExport';
import { useMyProductIds } from '@/lib/useMyProductIds';
import { useStoreActor } from '@/lib/useStoreActor';
import type { Customer } from '@/lib/types';
import {
  Avatar, Badge, Button, Chip, Divider, EmptyState, Icon, Input, Screen, Sheet, Skeleton, Text,
  useBottomSpacing,
} from '@/ui';
import { colors, formatPrice, radius, shadow, space } from '@/theme';

/* ── Local helpers ────────────────────────────────────────────────── */

const localKeyFor = (supplierId: number | null) =>
  supplierId != null ? `mogarenta_customers_${supplierId}` : null;

function makeId(): string {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Date and time in Mogadishu time — a shop reconciling "he paid at 9pm"
 *  must not be shown the UTC hour. */
function fmtDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-GB', {
      timeZone: 'Africa/Mogadishu',
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
  } catch {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
}

function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const emptyForm = { name: '', phone: '', email: '', address: '', gender: '' as Customer['gender'], notes: '' };
type FormState = typeof emptyForm;

interface InvItem { productId: number; name: string; price: number; qty: number; }
interface InvoicePayment { id: number; amount: number; method: string; note: string | null; paidAt: string; }
interface Invoice {
  id: string; supplierId: number; customerId: string; customerName: string;
  items: { id: number; name: string; price: number; qty: number }[];
  subtotal: number; discount: number; total: number; paidTotal: number; balance: number;
  status: string; notes: string | null; orderId: string | null; createdAt: string;
  payments: InvoicePayment[];
}

const EXPORT_PERIODS = [
  { key: 'day', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'year', label: 'This year' },
  { key: 'all', label: 'Everything' },
] as const;

/* ── Screen ───────────────────────────────────────────────────────── */

export default function CustomersScreen() {
  return (
    <RouteGuard path="/customers">
      <CustomersInner />
    </RouteGuard>
  );
}

function CustomersInner() {
  const { state, toast, reloadProducts } = useApp();
  const { user } = useAuth();
  const actor = useStoreActor();
  const supplierId = actor.storeId;
  const bottom = useBottomSpacing();

  const { ids: myIds, scoped: myScoped, claimed: myClaims } = useMyProductIds();
  const myProducts = useMemo(() => {
    const list = myScoped ? state.products.filter(p => myIds.has(p.id)) : state.products;
    return list.map(p => {
      const claim = myClaims.get(p.id);
      return claim ? { ...p, price: claim.customPrice } : p;
    });
  }, [state.products, myIds, myScoped, myClaims]);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [invoiceCust, setInvoiceCust] = useState<Customer | null>(null);
  const [invItems, setInvItems] = useState<InvItem[]>([]);
  const [invDiscount, setInvDiscount] = useState('0');
  const [invPayment, setInvPayment] = useState('cash');
  const [invNotes, setInvNotes] = useState('');
  const [savingInv, setSavingInv] = useState(false);
  const [printing, setPrinting] = useState<'print' | 'share' | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [productQuery, setProductQuery] = useState('');

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [ledgerCust, setLedgerCust] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [savingPay, setSavingPay] = useState(false);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportPeriod, setExportPeriod] = useState<'day' | 'week' | 'month' | 'year' | 'all'>('month');
  const [exporting, setExporting] = useState(false);

  /* ── Load this store's customers: API first, on-device cache fallback ── */
  useEffect(() => {
    (async () => {
      if (supplierId == null) { setCustomers([]); setLoading(false); return; }
      const key = localKeyFor(supplierId)!;
      try {
        const res = await fetch(`/api/customers?supplierId=${supplierId}`, { headers: await authHeaders() });
        const data = await res.json();
        if (Array.isArray(data)) {
          setCustomers(data);
          localStorage.setItem(key, JSON.stringify(data));
          setLoading(false);
          return;
        }
      } catch { /* fall through to cache */ }
      try {
        const raw = localStorage.getItem(key);
        if (raw) setCustomers(JSON.parse(raw));
      } catch { /* first launch, nothing cached yet */ }
      setLoading(false);
    })();
  }, [supplierId]);

  const loadInvoices = useCallback(async () => {
    if (supplierId == null) return;
    try {
      const res = await fetch(`/api/invoices?supplierId=${supplierId}`, { headers: await authHeaders() });
      const d = await res.json();
      if (Array.isArray(d)) setInvoices(d);
    } catch { /* the ledger panel simply stays empty */ }
  }, [supplierId]);
  useEffect(() => { loadInvoices(); }, [loadInvoices]);

  /* Per-customer roll-up — same function the CSV export uses, so a badge on
     this screen and a row in the download can never disagree. */
  const ledgerByCustomer = useMemo(() => {
    const asExport: ExportInvoice[] = invoices.map(inv => ({
      ...inv,
      payments: inv.payments.map(p => ({ ...p, invoiceId: inv.id })),
    }));
    return new Map(summarise(asExport).map(c => [c.customerId, c]));
  }, [invoices]);
  const totalOutstanding = useMemo(() => invoices.reduce((s, v) => s + v.balance, 0), [invoices]);

  const persist = useCallback((updated: Customer[]) => {
    setCustomers(updated);
    const key = localKeyFor(supplierId);
    if (key) localStorage.setItem(key, JSON.stringify(updated));
  }, [supplierId]);

  /* ── CRUD ─────────────────────────────────────────────────────────── */
  function openAdd() { setEditingId(null); setForm(emptyForm); setShowForm(true); }
  function openEdit(c: Customer) {
    setEditingId(c.id);
    setForm({ name: c.name, phone: c.phone, email: c.email, address: c.address, gender: c.gender ?? '', notes: c.notes });
    setShowForm(true);
  }
  const sf = (k: keyof FormState, v: string) => setForm(f => ({ ...f, [k]: v }));

  async function handleSave() {
    if (!form.name.trim()) { toast('Name is required', 'error'); return; }
    setSaving(true);
    try {
      if (editingId) {
        try {
          const res = await fetch(`/api/customers/${editingId}`, {
            method: 'PATCH',
            headers: await authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(form),
          });
          if (res.ok) {
            const updated = await res.json() as Customer;
            persist(customers.map(c => (c.id === editingId ? updated : c)));
            toast('Customer updated ✓', 'success');
            setShowForm(false);
            return;
          }
        } catch { /* fall back to local */ }
        persist(customers.map(c => (c.id === editingId ? { ...c, ...form } : c)));
        toast('Customer updated ✓', 'success');
      } else {
        try {
          const res = await fetch('/api/customers', {
            method: 'POST',
            headers: await authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ ...form, supplierId }),
          });
          if (res.ok) {
            const newC = await res.json() as Customer;
            persist([newC, ...customers]);
            toast('Customer added ✓', 'success');
            setShowForm(false);
            return;
          }
        } catch { /* fall back to local */ }
        const newC: Customer = { id: makeId(), ...form, createdAt: new Date().toISOString() };
        persist([newC, ...customers]);
        toast('Customer added ✓', 'success');
      }
    } finally {
      setSaving(false);
      setShowForm(false);
    }
  }

  function confirmDelete(c: Customer) {
    Alert.alert('Delete this customer?', `${c.name} will be removed from your book.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => handleDelete(c.id) },
    ]);
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      await fetch(`/api/customers/${id}`, { method: 'DELETE', headers: await authHeaders() });
    } catch { /* local copy is still removed below */ }
    persist(customers.filter(c => c.id !== id));
    setDeletingId(null);
    toast('Customer deleted', 'default');
  }

  /* ── Invoice ──────────────────────────────────────────────────────── */
  function openInvoice(c: Customer) {
    setInvoiceCust(c);
    setInvItems([]); setInvDiscount('0'); setInvPayment('cash'); setInvNotes('');
    setPickerOpen(false); setProductQuery('');
  }

  function addProduct(productId: number) {
    const p = myProducts.find(x => x.id === productId);
    if (!p) return;
    setInvItems(prev => {
      const exists = prev.find(i => i.productId === productId);
      if (exists) return prev.map(i => (i.productId === productId ? { ...i, qty: i.qty + 1 } : i));
      return [...prev, { productId, name: p.name, price: p.price, qty: 1 }];
    });
  }
  function changeQty(productId: number, next: number) {
    setInvItems(prev => prev.map(i => (i.productId === productId ? { ...i, qty: Math.max(1, next) } : i)));
  }
  function removeItem(productId: number) {
    setInvItems(prev => prev.filter(i => i.productId !== productId));
  }

  const invSubtotal = invItems.reduce((s, i) => s + i.price * i.qty, 0);
  const invDiscountAmt = Math.min(Math.max(parseFloat(invDiscount) || 0, 0), invSubtotal);
  const invTotal = invSubtotal - invDiscountAmt;

  const pickerResults = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const list = q ? myProducts.filter(p => p.name.toLowerCase().includes(q)) : myProducts;
    return list.slice(0, 40);
  }, [myProducts, productQuery]);

  /** Record the sale as an order — stock moves, revenue counts. */
  async function placeInvoiceOrder(paymentMethod: string, notes: string): Promise<{ id: string } | null> {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        customerName: invoiceCust!.name,
        customerPhone: invoiceCust!.phone,
        userId: user?.id ?? null,
        items: invItems.map(i => ({ id: i.productId, qty: i.qty })),
        paymentMethod,
        status: 'completed',
        supplierId,
        notes,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      toast(err?.error ?? 'Failed to save order', 'error');
      return null;
    }
    return res.json();
  }

  async function handleSaveAsInvoice() {
    if (!invoiceCust || invItems.length === 0) { toast('Add at least one product', 'error'); return; }
    if (supplierId == null) { toast('Invoicing needs a business account', 'error'); return; }
    setSavingInv(true);
    try {
      const order = await placeInvoiceOrder('invoice', `Invoiced to ${invoiceCust.name} — pay later${invNotes ? ` | ${invNotes}` : ''}`);
      if (!order) return;
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          supplierId,
          customerId: invoiceCust.id,
          customerName: invoiceCust.name,
          items: invItems.map(i => ({ id: i.productId, name: i.name, price: i.price, qty: i.qty })),
          discount: invDiscountAmt,
          notes: invNotes.trim() || null,
          orderId: order.id,
        }),
      });
      if (res.ok) {
        toast(`Invoice saved — ${invoiceCust.name} owes ${formatPrice(invTotal)}`, 'success');
        setInvoiceCust(null);
        loadInvoices();
        reloadProducts().catch(() => {});
      } else {
        const err = await res.json().catch(() => null);
        toast(err?.error ?? 'Order placed but invoice not recorded', 'warning');
      }
    } catch {
      toast('Failed to save invoice', 'error');
    } finally {
      setSavingInv(false);
    }
  }

  async function handleSaveAsOrder() {
    if (!invoiceCust || invItems.length === 0) { toast('Add at least one product', 'error'); return; }
    setSavingInv(true);
    try {
      const order = await placeInvoiceOrder(invPayment, invNotes.trim() || `Sold to ${invoiceCust.name}`);
      if (order) {
        toast('Order saved ✓', 'success');
        setInvoiceCust(null);
        reloadProducts().catch(() => {});
      }
    } catch {
      toast('Failed to save order', 'error');
    } finally {
      setSavingInv(false);
    }
  }

  function buildInvoiceHtml(): string {
    const storeName = actor.store?.name ?? 'Hamar Mall Store';
    const invNum = `INV-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
    const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    const rows = invItems.map(i => `
      <tr><td>${esc(i.name)}</td><td class="center">${i.qty}</td>
      <td class="right">${formatPrice(i.price)}</td>
      <td class="right"><strong>${formatPrice(i.price * i.qty)}</strong></td></tr>`).join('');

    return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0f172a;padding:32px}
  h1{font-size:1.4rem;font-weight:800;color:#4F46E5}
  .header{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:20px;border-bottom:2.5px solid #4F46E5;margin-bottom:24px}
  .section-label{font-size:.65rem;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:#94a3b8;margin-bottom:6px}
  .bill-name{font-size:1rem;font-weight:700}
  table{width:100%;border-collapse:collapse;margin:16px 0}
  th{font-size:.65rem;text-transform:uppercase;color:#94a3b8;padding:8px;border-bottom:1.5px solid #e2e8f0;text-align:left}
  td{padding:9px 8px;border-bottom:1px solid #f1f5f9;font-size:.85rem}
  .center{text-align:center}.right{text-align:right}
  .totals{margin-left:auto;width:240px}
  .t-row{display:flex;justify-content:space-between;padding:6px 0;font-size:.85rem;color:#64748b}
  .t-row.final{border-top:2px solid #0f172a;margin-top:6px;padding-top:10px;font-size:1.05rem;font-weight:800;color:#0f172a}
  .pay-tag{display:inline-block;background:#eef2ff;color:#4F46E5;padding:3px 12px;border-radius:99px;font-size:.72rem;font-weight:700;margin-top:16px}
</style></head><body>
<div class="header">
  <div><h1>🏪 ${esc(storeName)}</h1><div class="section-label">Invoice</div></div>
  <div><div class="bill-name">${invNum}</div><div class="section-label">${date}</div></div>
</div>
<div class="section-label">Bill to</div>
<div class="bill-name">${esc(invoiceCust?.name ?? '')}</div>
<div style="font-size:.82rem;color:#475569;margin-top:2px">📞 ${esc(invoiceCust?.phone ?? '')}</div>
<table><thead><tr><th>Product</th><th class="center">Qty</th><th class="right">Unit</th><th class="right">Amount</th></tr></thead>
<tbody>${rows}</tbody></table>
<div class="totals">
  <div class="t-row"><span>Subtotal</span><span>${formatPrice(invSubtotal)}</span></div>
  ${invDiscountAmt > 0 ? `<div class="t-row"><span>Discount</span><span>-${formatPrice(invDiscountAmt)}</span></div>` : ''}
  <div class="t-row final"><span>Total due</span><span>${formatPrice(invTotal)}</span></div>
</div>
${invNotes ? `<p style="margin-top:16px;font-style:italic;font-size:.82rem;color:#475569">"${esc(invNotes)}"</p>` : ''}
<div class="pay-tag">Payment: ${esc(invPayment.charAt(0).toUpperCase() + invPayment.slice(1))}</div>
</body></html>`;
  }

  async function printInvoice() {
    if (!invoiceCust || invItems.length === 0) { toast('Add at least one product', 'error'); return; }
    setPrinting('print');
    try {
      await Print.printAsync({ html: buildInvoiceHtml() });
    } catch {
      toast('Printing didn’t start. Try Share instead.', 'error');
    } finally {
      setPrinting(null);
    }
  }
  async function shareInvoice() {
    if (!invoiceCust || invItems.length === 0) { toast('Add at least one product', 'error'); return; }
    setPrinting('share');
    try {
      const { uri } = await Print.printToFileAsync({ html: buildInvoiceHtml() });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Invoice — ${invoiceCust.name}`, UTI: 'com.adobe.pdf' });
      }
    } catch {
      toast('Could not create the invoice file', 'error');
    } finally {
      setPrinting(null);
    }
  }

  /* ── Ledger ───────────────────────────────────────────────────────── */
  const ledgerInvoices = useMemo(
    () => (ledgerCust ? invoices.filter(v => v.customerId === ledgerCust.id) : []),
    [invoices, ledgerCust],
  );
  const ledgerTotals = useMemo(() => ledgerInvoices.reduce(
    (t, v) => ({ invoiced: t.invoiced + v.total, paid: t.paid + v.paidTotal, balance: t.balance + v.balance }),
    { invoiced: 0, paid: 0, balance: 0 },
  ), [ledgerInvoices]);

  async function handleRecordTotalPayment() {
    const amount = parseFloat(payAmount);
    if (!Number.isFinite(amount) || amount <= 0) { toast('Enter a valid amount', 'error'); return; }
    if (amount > ledgerTotals.balance + 0.005) { toast(`Max is the ${formatPrice(ledgerTotals.balance)} balance`, 'error'); return; }
    setSavingPay(true);
    const unpaid = ledgerInvoices
      .filter(v => v.balance > 0.005)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    let remaining = amount;
    try {
      for (const inv of unpaid) {
        if (remaining <= 0.005) break;
        const pay = Math.min(remaining, inv.balance);
        const res = await fetch(`/api/invoices/${inv.id}`, {
          method: 'PATCH',
          headers: await authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ payment: { amount: pay, method: payMethod } }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          toast(err?.error ?? 'Failed to record payment', 'error');
          break;
        }
        remaining -= pay;
      }
      await loadInvoices();
      setPayAmount('');
      toast(remaining <= 0.005 ? 'Payment recorded ✓' : 'Partial payment recorded', 'success');
    } catch {
      toast('No connection — payment not recorded', 'error');
    } finally {
      setSavingPay(false);
    }
  }

  /* ── Export ───────────────────────────────────────────────────────── */
  const downloadCredits = useCallback(async (shape: 'summary' | 'detail' | 'payments') => {
    if (supplierId == null) return;
    setExporting(true);
    try {
      await downloadWithAuth(
        `/api/invoices/export?supplierId=${supplierId}&period=${exportPeriod}&shape=${shape}`,
        `credits-${exportPeriod}-${shape}.csv`,
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not build the credit report', 'error');
    } finally {
      setExporting(false);
    }
  }, [supplierId, exportPeriod, toast]);

  /* ── Filtered list ────────────────────────────────────────────────── */
  const filtered = useMemo(() => {
    if (!search.trim()) return customers;
    const q = search.toLowerCase();
    return customers.filter(c =>
      c.name.toLowerCase().includes(q) || c.phone.includes(q) || c.email.toLowerCase().includes(q));
  }, [customers, search]);

  /* ── Render ───────────────────────────────────────────────────────── */
  return (
    <Screen>
      <AppHeader
        title="👥 Customers"
        subtitle={
          `${customers.length} customer${customers.length !== 1 ? 's' : ''}`
          + (totalOutstanding > 0.005 ? ` · ${formatPrice(totalOutstanding)} owed to you` : '')
        }
        actions={(
          <>
            <HeaderAction icon="share" label="Export credit report" onPress={() => setExportOpen(true)} />
            <HeaderAction icon="plus" label="Add customer" onPress={openAdd} />
          </>
        )}
      />

      {loading ? (
        <View style={styles.skeletons}>
          {[0, 1, 2].map(i => <Skeleton key={i} height={84} radius={radius.md} />)}
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={c => c.id}
          contentContainerStyle={{ padding: space[4], paddingBottom: bottom, gap: space[3] }}
          ListHeaderComponent={customers.length > 3 ? (
            <Input
              placeholder="Search by name, phone or email…"
              value={search}
              onChangeText={setSearch}
              left={<Icon name="search" size={18} color={colors.textLight} />}
              containerStyle={styles.search}
            />
          ) : null}
          ListEmptyComponent={
            customers.length === 0 ? (
              <EmptyState
                emoji="👥"
                title="No customers yet"
                message="Add your first customer to start invoicing."
                actionLabel="Add first customer"
                onAction={openAdd}
              />
            ) : (
              <EmptyState emoji="🔍" title="No results" message="Try a different name or number." />
            )
          }
          renderItem={({ item }) => (
            <CustomerRow
              customer={item}
              ledger={ledgerByCustomer.get(item.id)}
              deleting={deletingId === item.id}
              onInvoice={() => openInvoice(item)}
              onLedger={() => { setLedgerCust(item); setPayAmount(''); }}
              onEdit={() => openEdit(item)}
              onDelete={() => confirmDelete(item)}
            />
          )}
        />
      )}

      {/* ── Add / Edit sheet ─────────────────────────────────────── */}
      <Sheet
        visible={showForm}
        onClose={() => !saving && setShowForm(false)}
        title={editingId ? '✏️ Edit customer' : '➕ New customer'}
        footer={(
          <Button
            title={saving ? 'Saving…' : editingId ? 'Update customer' : 'Add customer'}
            full loading={saving} onPress={handleSave}
          />
        )}
      >
        <Input label="Full name *" placeholder="e.g. Ahmed Hassan" value={form.name} onChangeText={t => sf('name', t)} />
        <Input label="Phone number *" placeholder="+252 61 234 5678" keyboardType="phone-pad" value={form.phone} onChangeText={t => sf('phone', t)} />
        <Input label="Email" placeholder="email@example.com" keyboardType="email-address" autoCapitalize="none" value={form.email} onChangeText={t => sf('email', t)} />
        <Input label="Address" placeholder="City, street" value={form.address} onChangeText={t => sf('address', t)} />
        <View>
          <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>Gender</Text>
          <View style={styles.chipRow}>
            {([['', 'Not specified'], ['male', '♂ Male'], ['female', '♀ Female']] as const).map(([val, label]) => (
              <Chip key={val || 'none'} label={label} active={form.gender === val} onPress={() => sf('gender', val)} />
            ))}
          </View>
        </View>
        <Input label="Notes" placeholder="VIP customer, payment terms…" multiline numberOfLines={2} value={form.notes} onChangeText={t => sf('notes', t)} />
      </Sheet>

      {/* ── Invoice sheet ────────────────────────────────────────── */}
      <Sheet
        visible={!!invoiceCust}
        onClose={() => setInvoiceCust(null)}
        title="📋 Create invoice"
        footer={invoiceCust ? (
          <View style={styles.invFooter}>
            <Button
              title={savingInv ? 'Saving…' : `💾 Save invoice — ${invoiceCust.name.split(' ')[0]} pays later`}
              full loading={savingInv} disabled={invItems.length === 0 || supplierId == null}
              onPress={handleSaveAsInvoice}
            />
            <View style={styles.invFooterRow}>
              <Button title="🖨️ Print" variant="outline" style={styles.invFooterBtn} loading={printing === 'print'} disabled={printing != null || invItems.length === 0} onPress={printInvoice} />
              <Button title="Share" variant="outline" style={styles.invFooterBtn} loading={printing === 'share'} disabled={printing != null || invItems.length === 0} onPress={shareInvoice} />
            </View>
            <Button title={savingInv ? '…' : '✅ Paid now (save order)'} variant="ghost" full disabled={invItems.length === 0 || savingInv} onPress={handleSaveAsOrder} />
          </View>
        ) : null}
      >
        {invoiceCust ? (
          <>
            <View style={styles.custBanner}>
              <Avatar name={invoiceCust.name} size={44} />
              <View>
                <Text variant="subheading">{invoiceCust.name}</Text>
                <Text variant="caption" tone="muted">📞 {invoiceCust.phone}</Text>
              </View>
            </View>

            <View>
              <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>
                Add product (your store)
              </Text>
              {pickerOpen ? (
                <View style={styles.picker}>
                  <Input
                    placeholder="Search your products…"
                    value={productQuery}
                    onChangeText={setProductQuery}
                    left={<Icon name="search" size={16} color={colors.textLight} />}
                    right={(
                      <Pressable hitSlop={8} onPress={() => { setPickerOpen(false); setProductQuery(''); }}>
                        <Icon name="close" size={16} color={colors.textLight} />
                      </Pressable>
                    )}
                  />
                  <View style={styles.pickerList}>
                    {pickerResults.length === 0 ? (
                      <Text variant="caption" tone="muted" style={styles.pickerEmpty}>
                        {myProducts.length === 0 ? 'No products in your store yet.' : 'No matches.'}
                      </Text>
                    ) : (
                      pickerResults.map(p => (
                        <Pressable
                          key={p.id}
                          style={styles.pickerRow}
                          onPress={() => { addProduct(p.id); setPickerOpen(false); setProductQuery(''); }}
                        >
                          <Text variant="bodySm" weight="semibold" truncate style={styles.pickerName}>{p.name}</Text>
                          <Text variant="bodySm" tone="muted">{formatPrice(p.price)}</Text>
                        </Pressable>
                      ))
                    )}
                  </View>
                </View>
              ) : (
                <Button
                  title="+ Add product"
                  variant="outline" size="sm" full
                  disabled={myProducts.length === 0}
                  onPress={() => setPickerOpen(true)}
                />
              )}
            </View>

            {invItems.length > 0 ? (
              <View style={styles.invItems}>
                {invItems.map(item => (
                  <View key={item.productId} style={styles.invItemRow}>
                    <Text style={styles.invItemIcon}>📦</Text>
                    <View style={styles.invItemInfo}>
                      <Text variant="bodySm" weight="semibold" truncate>{item.name}</Text>
                      <Text variant="caption" tone="muted">{formatPrice(item.price)} ea</Text>
                    </View>
                    <QtyMini value={item.qty} onChange={n => changeQty(item.productId, n)} />
                    <Text variant="bodySm" weight="bold">{formatPrice(item.price * item.qty)}</Text>
                    <Pressable hitSlop={8} onPress={() => removeItem(item.productId)}>
                      <Icon name="close" size={16} color={colors.textLight} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : null}

            <Input
              label="Discount ($)"
              keyboardType="decimal-pad"
              placeholder="0.00"
              value={invDiscount}
              onChangeText={setInvDiscount}
            />
            <View>
              <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>
                Payment (if paid now)
              </Text>
              <View style={styles.chipRow}>
                {([['cash', '💵 Cash'], ['waafi', '📱 Waafi'], ['card', '💳 Card']] as const).map(([val, label]) => (
                  <Chip key={val} label={label} active={invPayment === val} onPress={() => setInvPayment(val)} />
                ))}
              </View>
            </View>
            <Input label="Notes / terms" placeholder="Payment terms, delivery info…" multiline numberOfLines={2} value={invNotes} onChangeText={setInvNotes} />

            {invItems.length > 0 ? (
              <View style={styles.totalsBox}>
                <View style={styles.totalRow}>
                  <Text variant="bodySm" tone="muted">Subtotal</Text>
                  <Text variant="bodySm">{formatPrice(invSubtotal)}</Text>
                </View>
                {invDiscountAmt > 0 ? (
                  <View style={styles.totalRow}>
                    <Text variant="bodySm" tone="muted">Discount</Text>
                    <Text variant="bodySm" tone="danger">−{formatPrice(invDiscountAmt)}</Text>
                  </View>
                ) : null}
                <Divider style={styles.rule} />
                <View style={styles.totalRow}>
                  <Text variant="subheading">Total due</Text>
                  <Text variant="subheading" tone="primary">{formatPrice(invTotal)}</Text>
                </View>
              </View>
            ) : null}
          </>
        ) : null}
      </Sheet>

      {/* ── Ledger sheet ─────────────────────────────────────────── */}
      <Sheet
        visible={!!ledgerCust}
        onClose={() => setLedgerCust(null)}
        title={ledgerCust ? `📒 ${ledgerCust.name} — Ledger` : 'Ledger'}
      >
        {ledgerCust ? (
          <>
            <View style={styles.ledgerHead}>
              <Text variant="caption" tone="muted" style={styles.ledgerLabel}>TOTAL OWED</Text>
              <Text variant="title" tone={ledgerTotals.balance > 0.005 ? 'danger' : 'success'}>
                {formatPrice(ledgerTotals.balance)}
              </Text>
              <Text variant="caption" tone="muted">
                {formatPrice(ledgerTotals.invoiced)} invoiced · {formatPrice(ledgerTotals.paid)} paid
              </Text>
            </View>

            {ledgerTotals.balance > 0.005 ? (
              <View style={styles.payRow}>
                <Input
                  containerStyle={styles.payAmount}
                  keyboardType="decimal-pad"
                  placeholder={`Max ${formatPrice(ledgerTotals.balance)}`}
                  value={payAmount}
                  onChangeText={setPayAmount}
                />
                <View style={styles.chipRow}>
                  {([['cash', '💵'], ['waafi', '📱'], ['card', '💳']] as const).map(([val, label]) => (
                    <Chip key={val} label={label} active={payMethod === val} onPress={() => setPayMethod(val)} />
                  ))}
                </View>
                <Button title={savingPay ? '…' : '💰 Record'} full loading={savingPay} disabled={!payAmount} onPress={handleRecordTotalPayment} />
              </View>
            ) : null}

            <View style={styles.ledgerList}>
              {ledgerInvoices.map(inv => {
                const units = inv.items.reduce((n, i) => n + i.qty, 0);
                const pays = [...(inv.payments ?? [])].sort((a, b) => (a.paidAt < b.paidAt ? 1 : -1));
                return (
                  <View key={inv.id} style={styles.invCard}>
                    <View style={styles.invCardHead}>
                      <View>
                        <Text variant="bodySm" weight="bold">{formatPrice(inv.total)}</Text>
                        <Text variant="caption" tone="muted">
                          {fmtDateTime(inv.createdAt)} · {units} item{units !== 1 ? 's' : ''}
                        </Text>
                      </View>
                      <Badge
                        label={inv.status === 'paid' ? '✓ Paid' : `Owes ${formatPrice(inv.balance)}`}
                        tone={inv.status === 'paid' ? 'success' : inv.status === 'partial' ? 'warning' : 'danger'}
                      />
                    </View>
                    {inv.items.length > 0 ? (
                      <View style={styles.invCardItems}>
                        {inv.items.map((it, ix) => (
                          <View key={`${inv.id}-${it.id}-${ix}`} style={styles.invCardItemRow}>
                            <Text variant="caption" style={styles.invCardItemName} truncate>{it.name} × {it.qty}</Text>
                            <Text variant="caption" tone="muted">{formatPrice(it.price * it.qty)}</Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                    {pays.length > 0 ? (
                      <View style={styles.invCardPays}>
                        <Text variant="caption" weight="bold" tone="muted">PAID {pays.length}×</Text>
                        {pays.map(p => (
                          <View key={p.id} style={styles.invCardItemRow}>
                            <Text variant="caption" tone="muted">{fmtDateTime(p.paidAt)} · {p.method}</Text>
                            <Text variant="caption" weight="bold" tone="success">{formatPrice(p.amount)}</Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              })}
              {ledgerInvoices.length === 0 ? (
                <Text variant="bodySm" tone="muted">No invoices for this customer yet.</Text>
              ) : null}
            </View>
          </>
        ) : null}
      </Sheet>

      {/* ── Export sheet ─────────────────────────────────────────── */}
      <Sheet visible={exportOpen} onClose={() => setExportOpen(false)} title="⬇ Credit report">
        <Text variant="bodySm" tone="muted">
          A spreadsheet you keep off-platform — your own backup of who owes you.
        </Text>
        <View style={styles.chipRow}>
          {EXPORT_PERIODS.map(p => (
            <Chip key={p.key} label={p.label} active={exportPeriod === p.key} onPress={() => setExportPeriod(p.key)} />
          ))}
        </View>
        <Button
          title={exporting ? 'Preparing…' : '⬇ Who owes you (summary)'}
          full loading={exporting} disabled={supplierId == null}
          onPress={() => downloadCredits('summary')}
        />
        <Button
          title="Full ledger (every invoice)"
          variant="outline" full disabled={exporting || supplierId == null}
          onPress={() => downloadCredits('detail')}
        />
        <Button
          title="Every repayment"
          variant="outline" full disabled={exporting || supplierId == null}
          onPress={() => downloadCredits('payments')}
        />
      </Sheet>
    </Screen>
  );
}

/* ── Row ──────────────────────────────────────────────────────────── */

function CustomerRow({
  customer, ledger, deleting, onInvoice, onLedger, onEdit, onDelete,
}: {
  customer: Customer;
  ledger?: { invoices: number; billed: number; outstanding: number };
  deleting: boolean;
  onInvoice: () => void;
  onLedger: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <View style={styles.custCard}>
      <View style={styles.custTop}>
        <Avatar name={customer.name} size={46} />
        <View style={styles.custInfo}>
          <Text variant="subheading" truncate>
            {customer.name}
            {customer.gender === 'male' ? ' ♂' : customer.gender === 'female' ? ' ♀' : ''}
          </Text>
          {customer.phone ? <Text variant="bodySm" tone="muted">📞 {customer.phone}</Text> : null}
          {customer.email ? <Text variant="caption" tone="muted" truncate>✉️ {customer.email}</Text> : null}
          {customer.address ? <Text variant="caption" tone="muted" truncate>📍 {customer.address}</Text> : null}
          {customer.notes ? <Text variant="caption" tone="light" truncate>{customer.notes}</Text> : null}
        </View>
      </View>

      {ledger && ledger.invoices > 0 ? (
        <View style={styles.custBadges}>
          <Badge label={`📋 ${ledger.invoices} invoice${ledger.invoices !== 1 ? 's' : ''} · ${formatPrice(ledger.billed)}`} tone="primary" />
          <Badge
            label={ledger.outstanding > 0.005 ? `Owes ${formatPrice(ledger.outstanding)}` : '✓ Paid up'}
            tone={ledger.outstanding > 0.005 ? 'danger' : 'success'}
          />
        </View>
      ) : null}

      <View style={styles.custActions}>
        <Button title="📋 Invoice" size="sm" style={styles.custActionBtn} onPress={onInvoice} />
        {ledger && ledger.invoices > 0 ? (
          <Button title="📒 Ledger" size="sm" variant="secondary" style={styles.custActionBtn} onPress={onLedger} />
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Edit customer" hitSlop={8} onPress={onEdit} style={styles.iconBtn}>
          <Icon name="edit" size={18} color={colors.textMuted} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Delete customer" hitSlop={8} disabled={deleting} onPress={onDelete} style={styles.iconBtn}>
          <Icon name="trash" size={18} color={deleting ? colors.textLight : colors.danger} />
        </Pressable>
      </View>
    </View>
  );
}

/** Compact −/qty/+ used inline in an invoice row — QtyStepper's `sm` size still
 *  reads a touch wide next to four other cells in the same row. */
function QtyMini({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <View style={styles.qtyMini}>
      <Pressable hitSlop={6} onPress={() => onChange(value - 1)} style={styles.qtyMiniBtn}>
        <Icon name="minus" size={13} color={colors.text} />
      </Pressable>
      <Text variant="caption" weight="bold" style={styles.qtyMiniVal}>{value}</Text>
      <Pressable hitSlop={6} onPress={() => onChange(value + 1)} style={styles.qtyMiniBtn}>
        <Icon name="plus" size={13} color={colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  skeletons: { padding: space[4], gap: space[3] },
  search: { marginBottom: space[1] },

  custCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space[3],
    gap: space[2],
    ...shadow.sm,
  },
  custTop: { flexDirection: 'row', gap: space[3] },
  custInfo: { flex: 1, minWidth: 0, gap: 1 },
  custBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  custActions: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  custActionBtn: { flex: 1 },
  iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },

  fieldLabel: { marginLeft: 2, marginBottom: space[1] },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },

  custBanner: { flexDirection: 'row', alignItems: 'center', gap: space[3] },

  picker: { gap: space[2] },
  pickerList: {
    maxHeight: 220,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  pickerRow: {
    flexDirection: 'row', alignItems: 'center', gap: space[2],
    paddingHorizontal: space[3], paddingVertical: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderLight,
  },
  pickerName: { flex: 1, minWidth: 0 },
  pickerEmpty: { padding: space[3] },

  invItems: { gap: space[2] },
  invItemRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  invItemIcon: { fontSize: 16 },
  invItemInfo: { flex: 1, minWidth: 0 },

  qtyMini: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: colors.surfaceAlt, borderRadius: radius.sm,
    borderWidth: 1, borderColor: colors.border,
  },
  qtyMiniBtn: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  qtyMiniVal: { minWidth: 18, textAlign: 'center' },

  totalsBox: { backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: space[3], gap: 2 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  rule: { marginVertical: space[1] },

  invFooter: { gap: space[2] },
  invFooterRow: { flexDirection: 'row', gap: space[2] },
  invFooterBtn: { flex: 1 },

  ledgerHead: { alignItems: 'center', gap: 2, paddingBottom: space[2] },
  ledgerLabel: { letterSpacing: 0.6 },
  payRow: { gap: space[2] },
  payAmount: {},
  ledgerList: { gap: space[2] },

  invCard: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    padding: space[3], gap: space[2],
  },
  invCardHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space[2] },
  invCardItems: { gap: 2, paddingTop: space[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderLight },
  invCardItemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space[2] },
  invCardItemName: { flex: 1, minWidth: 0 },
  invCardPays: { gap: 2, paddingTop: space[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderLight },
});
