/**
 * Till receipt.
 *
 * PORT OF: components/Receipt.tsx
 *
 * The web version builds an HTML string, opens a popup and calls
 * `window.print()`. Here the same HTML goes to `expo-print`, which hands it to
 * the OS print service — that is what talks to the Bluetooth/USB thermal printer
 * a shop actually owns. `printToFileAsync` + `expo-sharing` covers the other
 * half of how these receipts travel in Mogadishu: sent to the customer over
 * WhatsApp rather than printed at all.
 *
 * The thermal-legibility CSS is carried over VERBATIM, comments included. A
 * thermal head is 1-bit, so every grey is halftoned into a dot scatter that
 * mostly misses the paper; the rules below are what keep "Subtotal" from
 * printing as a ghost. Do not "clean them up".
 *
 * WHAT IS MISSING vs the web: the order QR. The web draws it with the `qrcode`
 * package, which is not installed here and cannot be added from a screen. The
 * order's URL is printed as text in its place, so the information survives.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { Button, Divider, Sheet, Text } from '@/ui';
import { API_BASE } from '@/lib/env';
import { colors, formatPrice, radius, space } from '@/theme';
import type { CartItem, Product } from '@/lib/types';

export interface ReceiptProps {
  visible: boolean;
  /**
   * The order this receipt belongs to. OMIT for a plain print — a counter slip
   * that is not a sale: no order number and no link, because there is no order
   * for either to point at. Printing an id that resolves to nothing is worse
   * than printing none at all.
   */
  orderId?: string;
  businessName?: string;
  businessIcon?: string;
  customerName: string;
  paymentMethod: string;
  items: CartItem[];
  products: Product[];
  subtotal: number;
  discount: number;
  /** Platform transaction fee charged on top (online payments only). */
  fee?: number;
  total: number;
  /** The order's date — pass when REPRINTING, so the slip shows when the sale
   *  happened rather than when the reprint button was tapped. */
  date?: string | Date;
  /** Open the print dialog straight away (Settings → POS → Auto-Print). */
  autoPrint?: boolean;
  /** Print the order link. POS-only setting; stands in for the web's QR. */
  showQr?: boolean;
  merchantNumber?: string;
  headerLines?: string[];
  onClose: () => void;
  /** The sheet's primary action — "New sale" or "Back to the sale". */
  primaryLabel: string;
  onPrimary: () => void;
  onError: (message: string) => void;
}

function paymentLabel(method: string): string {
  switch (method) {
    case 'waafi':   return 'Waafi Pay';
    case 'cash':    return 'Cash';
    case 'sifalo':  return 'Sifalo Pay';
    case 'invoice': return 'Invoice (pay later)';
    case 'card':    return 'Card';
    default:        return method;
  }
}

/** The unit price actually charged: the frozen line price if the sale carried
 *  one (tier pricing), otherwise today's catalog price. */
function unitOf(item: CartItem, product: Product | undefined): number {
  return item.price ?? item.unitPrice ?? product?.price ?? 0;
}

/** User-supplied text goes into an HTML document — escape it. */
function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function Receipt(props: ReceiptProps) {
  const {
    visible, orderId, businessName, businessIcon, customerName, paymentMethod,
    items, products, subtotal, discount, fee = 0, total, date, autoPrint,
    showQr = true, merchantNumber, headerLines, onClose, primaryLabel, onPrimary, onError,
  } = props;

  const [busy, setBusy] = useState<'print' | 'share' | null>(null);
  const printed = useRef(false);

  const isPlainPrint = !orderId;
  const showLink = showQr && !isPlainPrint;

  const when = date ? new Date(date) : new Date();
  const dateStr = when.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  const timeStr = when.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const pmLabel = paymentLabel(paymentMethod);
  const visibleHeaderLines = (headerLines ?? []).map(l => l.trim()).filter(Boolean);
  const orderUrl = `${API_BASE}/#/orders/${orderId ?? ''}`;

  const lines = items
    .map(item => ({ item, product: products.find(p => p.id === item.id) }))
    .filter(l => l.product != null);

  const buildHtml = (): string => `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>${orderId ? `Receipt ${esc(orderId)}` : 'Receipt'}</title>
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family: 'Courier New', monospace; font-size: 13px; color:#000; background:#fff; padding:16px; }
    .receipt { max-width: 320px; margin: 0 auto; }
    .row { display:flex; justify-content:space-between; }
    .dash { border-bottom: 2px dashed #000; }

    /* ── Thermal-printer legibility ──────────────────────────────────
       A thermal head is 1-BIT: each dot is either burned or it isn't, so
       there is no grey ink. Anything grey gets halftoned into a sparse
       scatter of dots and, at 10–11px, most of a glyph's strokes fall
       between those dots and never reach the paper.

       font-weight matters as much as colour: normal-weight Courier strokes
       are thin enough to under-burn even in solid black. Small print is 12px
       — below roughly 12px a 203dpi head drops strokes regardless of weight. */
    .receipt, .receipt * {
      color: #000 !important;
      opacity: 1 !important;
      text-shadow: none !important;
      filter: none !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .receipt, .receipt *:not(strong):not(b) { font-weight: 600; }
    .receipt strong, .receipt b { font-weight: 800; }
    @media print {
      body { padding:0; }
      @page { margin:8mm; }
    }
  </style>
</head>
<body>
  <div class="receipt">
    ${visibleHeaderLines.length ? `
      <div class="dash" style="text-align:center;padding-bottom:8px;margin-bottom:8px;">
        ${visibleHeaderLines.map(l => `<div style="font-size:12px;">${esc(l)}</div>`).join('')}
      </div>` : ''}

    <div class="dash" style="text-align:center;padding-bottom:12px;margin-bottom:12px;">
      ${businessIcon && !/^https?:/i.test(businessIcon) ? `<div style="font-size:28px;">${esc(businessIcon)}</div>` : ''}
      ${businessIcon && /^https?:/i.test(businessIcon)
        ? `<img src="${esc(businessIcon)}" alt="" style="display:block;margin:0 auto 2px;max-height:56px;object-fit:contain;"/>`
        : ''}
      <div style="font-size:16px;font-weight:700;margin-top:4px;">${esc(businessName || 'Hamar Mall')}</div>
      <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;margin-top:2px;">Receipt</div>
      ${merchantNumber ? `<div style="font-size:12px;margin-top:8px;">Merchant: ${esc(merchantNumber)}</div>` : ''}
      <div style="font-size:12px;margin-top:${merchantNumber ? 0 : 8}px;">${dateStr} · ${timeStr}</div>
      ${orderId ? `<div style="font-size:12px;">Order: <strong>${esc(orderId)}</strong></div>` : ''}
      ${customerName ? `<div style="font-size:12px;">Customer: ${esc(customerName)}</div>` : ''}
    </div>

    <div class="dash" style="padding:12px 0;">
      ${lines.map(({ item, product }) => {
        const unit = unitOf(item, product);
        return `
        <div class="row" style="align-items:flex-start;margin-bottom:6px;">
          <div style="flex:1;">
            <div>${esc(product!.name)}</div>
            <div style="font-size:12px;">${item.qty} × ${formatPrice(unit)}</div>
          </div>
          <div style="white-space:nowrap;margin-left:8px;">${formatPrice(unit * item.qty)}</div>
        </div>`;
      }).join('')}
    </div>

    <div class="dash" style="padding:12px 0;">
      <div class="row" style="margin-bottom:4px;"><span>Subtotal</span><span>${formatPrice(subtotal)}</span></div>
      ${discount > 0 ? `<div class="row" style="margin-bottom:4px;"><span>Discount</span><span>-${formatPrice(discount)}</span></div>` : ''}
      ${fee > 0 ? `<div class="row" style="margin-bottom:4px;"><span>Transaction fee</span><span>${formatPrice(fee)}</span></div>` : ''}
      <div class="row" style="font-size:15px;font-weight:700;border-top:1px solid #000;padding-top:6px;margin-top:6px;">
        <span>TOTAL</span><span>${formatPrice(total)}</span>
      </div>
    </div>

    ${showLink ? `
      <div class="dash" style="text-align:center;padding:12px 0;">
        <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;">View this order</div>
        <div style="font-size:12px;word-break:break-all;margin-top:4px;">${esc(orderUrl)}</div>
      </div>` : ''}

    <div style="text-align:center;font-size:12px;margin-top:12px;">
      <div style="display:inline-block;border:1px solid #000;border-radius:4px;padding:2px 8px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:8px;">
        ${esc(pmLabel)}
      </div>
      <div>Thank you for your purchase!</div>
      <div style="margin-top:4px;">Powered by Hamar Mall</div>
    </div>
  </div>
</body>
</html>`;

  const print = async () => {
    setBusy('print');
    try {
      await Print.printAsync({ html: buildHtml() });
    } catch {
      // iOS rejects when the print sheet is dismissed without printing, which
      // is a cancel, not a failure — but a real "no printer" error looks the
      // same, so say something neutral rather than claiming a fault.
      onError('Printing didn’t start. Check the printer, or share the receipt instead.');
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    setBusy('share');
    try {
      const { uri } = await Print.printToFileAsync({ html: buildHtml() });
      if (!(await Sharing.isAvailableAsync())) {
        onError('Sharing isn’t available on this phone.');
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: 'application/pdf',
        dialogTitle: orderId ? `Receipt ${orderId}` : 'Receipt',
        UTI: 'com.adobe.pdf',
      });
    } catch {
      onError('Couldn’t create the receipt file.');
    } finally {
      setBusy(null);
    }
  };

  /* Auto-print (Settings → POS). Fires once per receipt; the ref resets when the
     sheet closes so the next sale prints too. */
  useEffect(() => {
    if (!visible) { printed.current = false; return; }
    if (!autoPrint || printed.current) return;
    printed.current = true;
    void print();
    // `print` is recreated each render; depending on it would re-fire the
    // dialog on every state change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, autoPrint]);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="🧾 Receipt"
      scroll={false}
      footer={
        <View style={styles.footer}>
          <View style={styles.footerRow}>
            <Button
              title="🖨️ Print"
              variant="outline"
              style={styles.footerBtn}
              loading={busy === 'print'}
              disabled={busy != null}
              onPress={print}
            />
            <Button
              title="Share"
              variant="outline"
              style={styles.footerBtn}
              loading={busy === 'share'}
              disabled={busy != null}
              onPress={share}
            />
          </View>
          <Button title={primaryLabel} full onPress={onPrimary} />
        </View>
      }
    >
      <ScrollView style={styles.scroll} contentContainerStyle={styles.paper} showsVerticalScrollIndicator={false}>
        {visibleHeaderLines.map((line, i) => (
          <Text key={`h${i}`} variant="caption" align="center">{line}</Text>
        ))}
        {visibleHeaderLines.length ? <Divider style={styles.rule} /> : null}

        {businessIcon && !/^https?:/i.test(businessIcon)
          ? <Text align="center" style={styles.icon}>{businessIcon}</Text>
          : null}
        <Text variant="subheading" align="center">{businessName || 'Hamar Mall'}</Text>
        <Text variant="caption" align="center" style={styles.spaced}>RECEIPT</Text>
        {merchantNumber ? (
          <Text variant="caption" align="center">Merchant: {merchantNumber}</Text>
        ) : null}
        <Text variant="caption" align="center">{dateStr} · {timeStr}</Text>
        {orderId ? (
          <Text variant="caption" align="center" weight="bold">Order: {orderId}</Text>
        ) : null}
        {customerName ? (
          <Text variant="caption" align="center">Customer: {customerName}</Text>
        ) : null}

        <Divider style={styles.rule} />

        {lines.map(({ item, product }) => {
          const unit = unitOf(item, product);
          return (
            <View key={item.id} style={styles.line}>
              <View style={styles.lineBody}>
                <Text variant="bodySm" weight="semibold">{product!.name}</Text>
                <Text variant="caption" tone="muted">{item.qty} × {formatPrice(unit)}</Text>
              </View>
              <Text variant="bodySm" weight="semibold">{formatPrice(unit * item.qty)}</Text>
            </View>
          );
        })}

        <Divider style={styles.rule} />

        <View style={styles.totalRow}>
          <Text variant="bodySm" tone="muted">Subtotal</Text>
          <Text variant="bodySm">{formatPrice(subtotal)}</Text>
        </View>
        {discount > 0 ? (
          <View style={styles.totalRow}>
            <Text variant="bodySm" tone="muted">Discount</Text>
            <Text variant="bodySm" tone="success">−{formatPrice(discount)}</Text>
          </View>
        ) : null}
        {fee > 0 ? (
          <View style={styles.totalRow}>
            <Text variant="bodySm" tone="muted">Transaction fee</Text>
            <Text variant="bodySm">{formatPrice(fee)}</Text>
          </View>
        ) : null}
        <View style={styles.totalRow}>
          <Text variant="heading">TOTAL</Text>
          <Text variant="heading" tone="primary">{formatPrice(total)}</Text>
        </View>

        <Divider style={styles.rule} />

        <Text variant="caption" align="center" weight="bold" style={styles.spaced}>
          {pmLabel.toUpperCase()}
        </Text>
        {showLink ? (
          <Text variant="caption" tone="muted" align="center">{orderUrl}</Text>
        ) : null}
        <Text variant="caption" tone="muted" align="center">Thank you for your purchase!</Text>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: '62%' },
  paper: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    padding: space[4],
    gap: 2,
  },
  icon: { fontSize: 30 },
  spaced: { letterSpacing: 2 },
  rule: { marginVertical: space[3] },

  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], marginBottom: space[2] },
  lineBody: { flex: 1, minWidth: 0 },

  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    paddingVertical: 2,
  },

  footer: { gap: space[2] },
  footerRow: { flexDirection: 'row', gap: space[2] },
  footerBtn: { flex: 1 },
});

export default Receipt;
