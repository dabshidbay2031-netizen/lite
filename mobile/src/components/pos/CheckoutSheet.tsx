/**
 * Taking the money.
 *
 * Everything the web modal does — customer, staff discount, split payments,
 * change due, invoice-to-a-credit-customer — with two things the counter needs
 * that a mouse-driven page did not:
 *
 *   • quick-tender buttons. "Customer handed me a $20" is one tap, not five
 *     keystrokes on a number pad while somebody waits;
 *   • the change due rendered large enough to read at arm's length, because
 *     that number is the one the cashier reads out loud.
 *
 * No money is computed here. Subtotal, discount, fee and net all arrive priced.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Chip, Divider, Icon, Input, Sheet, Text } from '@/ui';
import { colors, formatPrice, layout, radius, space } from '@/theme';
import type { Customer, PaymentMethod } from '@/lib/types';
import type { PosLine, Split } from './types';

/** The three ways a counter takes money. Mirrors the web's `<select>`. */
const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash',  label: '💵 Cash' },
  { value: 'waafi', label: '📱 Waafi' },
  { value: 'card',  label: '💳 Card' },
];

/** Notes a Mogadishu till actually sees, plus "exact". */
const QUICK_TENDER = [1, 5, 10, 20, 50, 100];

export interface CheckoutSheetProps {
  visible: boolean;
  onClose: () => void;

  lines: PosLine[];
  subtotal: number;
  discount: number;
  fee: number;
  net: number;

  customerName: string;
  onCustomerName: (v: string) => void;
  customerPhone: string;
  onCustomerPhone: (v: string) => void;
  requireCustomerName: boolean;

  /** Hidden entirely for staff without the privilege — see the till screen. */
  canDiscount: boolean;
  discountInput: string;
  onDiscountInput: (v: string) => void;

  splits: Split[];
  onSplits: (next: Split[]) => void;

  /** True when the sale will be queued rather than sent. */
  offline: boolean;
  placing: boolean;
  onCharge: () => void;

  /** Credit customers this store can invoice. Empty hides the whole block. */
  customers: Customer[];
  invoiceCustomerId: string;
  onInvoiceCustomer: (id: string) => void;
  invoicing: boolean;
  onInvoice: () => void;
}

export function CheckoutSheet(props: CheckoutSheetProps) {
  const {
    visible, onClose, lines, subtotal, discount, fee, net,
    customerName, onCustomerName, customerPhone, onCustomerPhone, requireCustomerName,
    canDiscount, discountInput, onDiscountInput,
    splits, onSplits, offline, placing, onCharge,
    customers, invoiceCustomerId, onInvoiceCustomer, invoicing, onInvoice,
  } = props;

  const tendered = splits.reduce((s, sp) => s + (parseFloat(sp.amount) || 0), 0);
  const change = Math.max(0, Math.round((tendered - net) * 100) / 100);
  const owed = Math.max(0, Math.round((net - tendered) * 100) / 100);
  const short = owed > 0.01;

  const setSplit = (index: number, patch: Partial<Split>) =>
    onSplits(splits.map((s, i) => (i === index ? { ...s, ...patch } : s)));

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={`💳 Payment — ${formatPrice(net)}`}
      footer={
        <View style={styles.footer}>
          {change > 0.01 ? (
            <View style={[styles.callout, styles.calloutOk]}>
              <Text variant="bodySm" weight="semibold" tone="success">💵 Change due</Text>
              <Text variant="title" tone="success">{formatPrice(change)}</Text>
            </View>
          ) : short ? (
            <View style={[styles.callout, styles.calloutShort]}>
              <Text variant="bodySm" weight="semibold" tone="danger">Still owed</Text>
              <Text variant="title" tone="danger">{formatPrice(owed)}</Text>
            </View>
          ) : null}
          <Button
            title={placing ? 'Processing…' : offline ? `Charge ${formatPrice(net)} · offline` : `Charge ${formatPrice(net)}`}
            full
            size="lg"
            loading={placing}
            disabled={placing || invoicing || short}
            onPress={onCharge}
          />
        </View>
      }
    >
      {/* ── What is being sold ─────────────────────────────────── */}
      <View>
        {lines.map(({ item, product, lineTotal }) => (
          <View key={item.id} style={styles.summaryRow}>
            <Text variant="bodySm" tone="muted" style={styles.summaryName} numberOfLines={1}>
              {product?.name ?? `#${item.id}`} × {item.qty}
            </Text>
            <Text variant="bodySm" tone="muted">{formatPrice(lineTotal)}</Text>
          </View>
        ))}
        <Divider style={styles.rule} />
        <View style={styles.summaryRow}>
          <Text variant="bodySm" tone="muted">Subtotal</Text>
          <Text variant="bodySm" tone="muted">{formatPrice(subtotal)}</Text>
        </View>
        {discount > 0 ? (
          <View style={styles.summaryRow}>
            <Text variant="bodySm" tone="muted">Discount</Text>
            <Text variant="bodySm" tone="success">−{formatPrice(discount)}</Text>
          </View>
        ) : null}
        {fee > 0 ? (
          <View style={styles.summaryRow}>
            {/* Charged by the platform on wallet payments, not by the store. */}
            <Text variant="bodySm" tone="muted">Transaction fee (3%)</Text>
            <Text variant="bodySm" tone="muted">{formatPrice(fee)}</Text>
          </View>
        ) : null}
        <View style={styles.summaryRow}>
          <Text variant="subheading">Total</Text>
          <Text variant="price" tone="primary">{formatPrice(net)}</Text>
        </View>
      </View>

      <Input
        label={requireCustomerName ? 'Customer name (required)' : 'Customer name'}
        placeholder="Walk-in Customer"
        value={customerName}
        onChangeText={onCustomerName}
        autoCapitalize="words"
      />
      <Input
        label="Phone (optional)"
        placeholder="61…"
        keyboardType="phone-pad"
        value={customerPhone}
        onChangeText={onCustomerPhone}
      />

      {canDiscount ? (
        <Input
          label="Discount ($ off)"
          placeholder="0.00"
          keyboardType="decimal-pad"
          value={discountInput}
          onChangeText={onDiscountInput}
          left={<Icon name="wallet" size={18} color={colors.textMuted} />}
        />
      ) : null}

      {/* ── Payment ────────────────────────────────────────────── */}
      <Text variant="subheading">Payment</Text>

      {splits.map((split, index) => (
        <View key={index} style={styles.split}>
          <View style={styles.methods}>
            {METHODS.map(m => (
              <Chip
                key={m.value}
                label={m.label}
                active={split.method === m.value}
                onPress={() => setSplit(index, { method: m.value })}
              />
            ))}
            {splits.length > 1 ? (
              <Chip label="✕" onPress={() => onSplits(splits.filter((_, i) => i !== index))} />
            ) : null}
          </View>
          <Input
            placeholder="Amount"
            keyboardType="decimal-pad"
            value={split.amount}
            onChangeText={v => setSplit(index, { amount: v })}
          />
          {/* Quick tender only makes sense for cash — a wallet transfer is
              always for the exact amount. */}
          {split.method === 'cash' ? (
            <View style={styles.tender}>
              <Chip
                label={`Exact ${formatPrice(Math.max(0, net - (tendered - (parseFloat(split.amount) || 0))))}`}
                onPress={() =>
                  setSplit(index, {
                    amount: Math.max(0, Math.round((net - (tendered - (parseFloat(split.amount) || 0))) * 100) / 100).toFixed(2),
                  })
                }
              />
              {QUICK_TENDER.map(note => (
                <Chip
                  key={note}
                  label={`$${note}`}
                  onPress={() =>
                    setSplit(index, {
                      amount: (Math.round(((parseFloat(split.amount) || 0) + note) * 100) / 100).toFixed(2),
                    })
                  }
                />
              ))}
              <Chip label="Clear" onPress={() => setSplit(index, { amount: '' })} />
            </View>
          ) : null}
        </View>
      ))}

      {splits.length < 3 ? (
        <Button
          title="+ Split payment"
          variant="outline"
          size="sm"
          onPress={() => onSplits([...splits, { method: 'cash', amount: Math.max(0, owed).toFixed(2) }])}
        />
      ) : null}

      {/* ── Invoice a credit customer (pay later) ──────────────── */}
      {customers.length > 0 ? (
        <>
          <Divider style={styles.rule} />
          <Text variant="subheading">📋 Or invoice a customer</Text>
          <Text variant="caption" tone="muted">
            Hands over the goods now and puts the balance on their ledger. Nothing is collected today.
          </Text>
          <View style={styles.customers}>
            {customers.map(c => (
              <Chip
                key={c.id}
                label={c.phone ? `${c.name} · ${c.phone}` : c.name}
                active={invoiceCustomerId === c.id}
                onPress={() => onInvoiceCustomer(invoiceCustomerId === c.id ? '' : c.id)}
              />
            ))}
          </View>
          <Button
            title={invoicing ? 'Invoicing…' : `Invoice ${formatPrice(subtotal)}`}
            variant="outline"
            loading={invoicing}
            disabled={!invoiceCustomerId || invoicing || placing}
            onPress={onInvoice}
          />
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    paddingVertical: 2,
  },
  summaryName: { flex: 1, minWidth: 0 },
  rule: { marginVertical: space[2] },

  split: {
    gap: space[2],
    padding: space[3],
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
  },
  methods: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  tender: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },

  customers: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },

  footer: { gap: space[2] },
  callout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    minHeight: layout.touchTarget,
    paddingHorizontal: space[4],
    borderRadius: radius.md,
  },
  calloutOk: { backgroundColor: 'rgba(16,185,129,0.12)' },
  calloutShort: { backgroundColor: 'rgba(239,68,68,0.10)' },
});

export default CheckoutSheet;
