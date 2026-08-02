/**
 * Full-screen payment outcome.
 *
 * Shared by the checkout flow and the Sifalo deep-link return screen so the two
 * never disagree about what "paid", "not paid" and "we don't know yet" look
 * like. On a flaky mobile connection the last one is the common case, and it is
 * the one a shopper panics about — so it gets the same weight as success and
 * failure, with the transaction reference on screen and copyable for support.
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';

import { Text, Icon, Spinner } from '@/ui';
import { useApp } from '@/context/AppContext';
import { colors, radius, space, formatPrice } from '@/theme';

/** 'unresolved' = the charge neither confirmed nor failed before we ran out of
 *  attempts. The money may well have moved; never present it as a failure. */
export type PaymentPhase = 'pending' | 'success' | 'failed' | 'unresolved';

export interface PaymentResultProps {
  phase: PaymentPhase;
  title: string;
  message?: string;
  /** Order id or Sifalo SID — the thing support asks for. */
  reference?: string | null;
  referenceLabel?: string;
  /** Rendered under the reference when the amount is known. */
  amount?: number | null;
  amountLabel?: string;
  /** Action buttons, most important first. */
  children?: React.ReactNode;
}

export function PaymentResult({
  phase,
  title,
  message,
  reference,
  referenceLabel = 'Reference',
  amount,
  amountLabel = 'Total paid',
  children,
}: PaymentResultProps) {
  const { toast } = useApp();

  const copyReference = async () => {
    if (!reference) return;
    await Clipboard.setStringAsync(reference);
    toast('Reference copied ✓', 'success');
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.mark}>
        {phase === 'pending' ? (
          <Spinner />
        ) : (
          <View
            style={[
              styles.badge,
              {
                backgroundColor:
                  phase === 'success' ? colors.success
                  : phase === 'unresolved' ? colors.warning
                  : colors.danger,
              },
            ]}
          >
            <Icon
              name={phase === 'success' ? 'check' : phase === 'unresolved' ? 'info' : 'close'}
              size={38}
              color={colors.onPrimary}
              strokeWidth={3}
            />
          </View>
        )}
      </View>

      <Text variant="title" align="center">{title}</Text>
      {message ? (
        <Text variant="bodySm" tone="muted" align="center" style={styles.message}>
          {message}
        </Text>
      ) : null}

      {reference ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Copy ${referenceLabel}`}
          onPress={copyReference}
          style={({ pressed }) => [styles.refBox, pressed && { opacity: 0.85 }]}
        >
          <Text variant="caption" tone="muted">{referenceLabel}</Text>
          <View style={styles.refRow}>
            <Text variant="subheading" style={styles.refValue}>{reference}</Text>
            <Icon name="share" size={15} color={colors.textMuted} />
          </View>
          {amount != null ? (
            <Text variant="caption" tone="muted">
              {amountLabel}: <Text variant="caption" weight="bold">{formatPrice(amount)}</Text>
            </Text>
          ) : null}
          <Text variant="caption" tone="light">Tap to copy</Text>
        </Pressable>
      ) : null}

      {children ? <View style={styles.actions}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space[6],
    paddingBottom: space[10],
    gap: space[2],
  },
  mark: { marginBottom: space[2], minHeight: 76, justifyContent: 'center' },
  badge: {
    width: 72,
    height: 72,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: { maxWidth: 320 },
  refBox: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: space[1],
    marginTop: space[4],
    paddingVertical: space[4],
    paddingHorizontal: space[4],
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  refRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  refValue: { letterSpacing: 0.5 },
  actions: { alignSelf: 'stretch', gap: space[3], marginTop: space[6] },
});

export default PaymentResult;
