/**
 * "What kind of account?" — the port of `.acct-type-toggle`.
 *
 * This is the single most consequential choice in the whole signup, and the one
 * users have historically ended up on the wrong side of, so it gets full-width
 * rows with the consequence spelled out rather than a compact segmented
 * control.
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/ui';
import { colors, radius, space } from '@/theme';

export type AcctType = 'user' | 'business' | 'supplier' | 'agent';

export const ACCOUNT_TYPES: { value: AcctType; icon: string; label: string; sub: string }[] = [
  { value: 'user',     icon: '👤', label: 'Customer',    sub: 'Shop & track orders' },
  { value: 'business', icon: '🏪', label: 'Business',    sub: 'Sell & manage products' },
  { value: 'supplier', icon: '🏭', label: 'Supplier',    sub: 'Wholesale & bulk orders' },
  { value: 'agent',    icon: '📋', label: 'Field Agent', sub: 'Sign up stores & earn per store' },
];

export function acctIcon(t: AcctType): string {
  return ACCOUNT_TYPES.find(a => a.value === t)?.icon ?? '👤';
}

/** Any account type other than 'user' owns a store row rather than a profile. */
export function isSellerType(t: AcctType): boolean {
  return t !== 'user';
}

/** The word this account calls itself — used in labels and error copy. */
export function acctNoun(t: AcctType): string {
  return t === 'business' ? 'business'
    : t === 'supplier' ? 'supplier'
    : t === 'agent' ? 'agent'
    : 'full';
}

export function nameFieldLabel(t: AcctType): string {
  return t === 'business' ? 'Business Name'
    : t === 'supplier' ? 'Supplier / Company Name'
    : t === 'agent' ? 'Agent / Full Name'
    : 'Full Name';
}

export function namePlaceholder(t: AcctType): string {
  return t === 'business' ? 'TechVault Store'
    : t === 'supplier' ? 'Acme Wholesale Co.'
    : t === 'agent' ? 'Mohamed Ali'
    : 'Ahmed Hassan';
}

export function AccountTypePicker({
  value,
  onChange,
}: {
  value: AcctType;
  onChange: (t: AcctType) => void;
}) {
  return (
    <View style={styles.list}>
      {ACCOUNT_TYPES.map(a => {
        const active = a.value === value;
        return (
          <Pressable
            key={a.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${a.label}. ${a.sub}`}
            onPress={() => onChange(a.value)}
            style={({ pressed }) => [styles.row, active && styles.rowActive, pressed && styles.rowPressed]}
          >
            <Text style={styles.icon}>{a.icon}</Text>
            <View style={styles.body}>
              <Text variant="subheading" tone={active ? 'primary' : 'default'}>{a.label}</Text>
              <Text variant="caption" tone="muted">{a.sub}</Text>
            </View>
            {active ? <Icon name="check" size={20} color={colors.primary} strokeWidth={3} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[2] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    padding: space[3],
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  rowPressed: { opacity: 0.9 },
  icon: { fontSize: 26 },
  body: { flex: 1, minWidth: 0, gap: 2 },
});

export default AccountTypePicker;
