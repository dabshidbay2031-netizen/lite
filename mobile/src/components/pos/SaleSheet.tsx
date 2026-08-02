/**
 * The running sale.
 *
 * On the web this is a column beside the product grid from 900px up and an
 * overlay below it. A phone only ever has the overlay case, so it is a bottom
 * sheet — and the till screen keeps a permanent total bar at the bottom, which
 * is what the web's `pos-sale-toggle` in the title bar was standing in for.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, EmptyState, QtyStepper, Sheet, Text } from '@/ui';
import { colors, formatPrice, space } from '@/theme';
import type { PosLine } from './types';

export interface SaleSheetProps {
  visible: boolean;
  onClose: () => void;
  lines: PosLine[];
  subtotal: number;
  /** Stock ceiling per product id, so + can't oversell. */
  stockOf: (productId: number) => number;
  onSetQty: (productId: number, qty: number) => void;
  onPark: () => void;
  onPrint: () => void;
  onPay: () => void;
}

export function SaleSheet({
  visible, onClose, lines, subtotal, stockOf, onSetQty, onPark, onPrint, onPay,
}: SaleSheetProps) {
  const empty = lines.length === 0;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="🧾 Current sale"
      footer={
        <View style={styles.footer}>
          <View style={styles.totalRow}>
            <Text variant="heading">Total</Text>
            <Text variant="title" tone="primary">{formatPrice(subtotal)}</Text>
          </View>
          <View style={styles.actions}>
            <Button title="⏸ Park" variant="outline" style={styles.actionBtn} disabled={empty} onPress={onPark} />
            {/* A quote or a picking slip — prints the list, sells nothing. */}
            <Button title="🖨️ Print" variant="outline" style={styles.actionBtn} disabled={empty} onPress={onPrint} />
          </View>
          <Button title={`Pay ${formatPrice(subtotal)} →`} full size="lg" disabled={empty} onPress={onPay} />
        </View>
      }
    >
      {empty ? (
        <EmptyState emoji="🛒" title="Nothing scanned yet" message="Tap a product or scan a barcode to start a sale." />
      ) : (
        <View>
          {lines.map(({ item, product, unit, lineTotal }) => (
            <View key={item.id} style={styles.line}>
              <View style={styles.lineHead}>
                <Text variant="bodySm" weight="semibold" style={styles.lineName} numberOfLines={2}>
                  {product?.name ?? `#${item.id}`}
                </Text>
                <Text variant="bodySm" weight="bold">{formatPrice(lineTotal)}</Text>
              </View>
              <View style={styles.lineFoot}>
                <Text variant="caption" tone="muted">
                  {formatPrice(unit)} each
                  {product && unit < product.price ? ' · bulk price' : ''}
                </Text>
                <QtyStepper
                  value={item.qty}
                  min={0}
                  max={Math.max(stockOf(item.id), item.qty)}
                  onChange={next => onSetQty(item.id, next)}
                />
              </View>
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  line: {
    paddingVertical: space[3],
    gap: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  lineHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  lineName: { flex: 1, minWidth: 0 },
  lineFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] },

  footer: { gap: space[2] },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actions: { flexDirection: 'row', gap: space[2] },
  actionBtn: { flex: 1 },
});

export default SaleSheet;
