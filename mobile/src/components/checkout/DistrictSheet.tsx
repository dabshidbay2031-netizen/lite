/**
 * District picker.
 *
 * The web checkout uses a native `<select>` of Mogadishu districts. React Native
 * has no cross-platform select, and a wheel picker is awkward for a 19-item
 * list, so this is a bottom sheet of tappable rows — the same shape as every
 * other choice in this app.
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text, Icon, Sheet } from '@/ui';
import { MOGADISHU_DISTRICTS } from '@/lib/data';
import { colors, layout, space } from '@/theme';

export interface DistrictSheetProps {
  visible: boolean;
  onClose: () => void;
  value: string;
  onSelect: (district: string) => void;
}

export function DistrictSheet({ visible, onClose, value, onSelect }: DistrictSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Delivery district">
      <View>
        {MOGADISHU_DISTRICTS.map(d => {
          const active = d === value;
          return (
            <Pressable
              key={d}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => { onSelect(d); onClose(); }}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            >
              <Text variant="body" weight={active ? 'bold' : 'regular'} tone={active ? 'primary' : 'default'}>
                {d}
              </Text>
              {active ? <Icon name="check" size={18} color={colors.primary} strokeWidth={3} /> : null}
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

/** The closed state — a field that looks like `Input` but opens the sheet. */
export function DistrictField({
  value,
  onPress,
  error,
}: {
  value: string;
  onPress: () => void;
  error?: string | null;
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text variant="caption" weight="semibold" tone="muted" style={styles.fieldLabel}>
        District (Mogadishu)
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Choose your delivery district"
        onPress={onPress}
        style={({ pressed }) => [styles.field, !!error && styles.fieldError, pressed && { opacity: 0.85 }]}
      >
        <Text variant="body" tone={value ? 'default' : 'light'} style={styles.fieldValue}>
          {value || 'Select your district…'}
        </Text>
        <Icon name="chevron-down" size={18} color={colors.textMuted} />
      </Pressable>
      {error ? <Text variant="caption" tone="danger" style={styles.fieldLabel}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: layout.touchTarget,
    paddingHorizontal: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderLight,
  },
  rowPressed: { backgroundColor: colors.surfaceAlt },

  fieldWrap: { gap: space[1] },
  fieldLabel: { marginLeft: 2 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: layout.touchTarget,
    paddingHorizontal: space[3],
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  fieldError: { borderColor: colors.danger },
  fieldValue: { flex: 1 },
});

export default DistrictSheet;
