/**
 * A `<select>` replacement.
 *
 * React Native has no cross-platform select, and the signup form alone needs
 * three of them (gender, year of birth, payment gateway). This is the same
 * shape as the checkout's district picker: a field that looks like `Input` and
 * opens a bottom sheet of tappable rows — reachable with one thumb, and it
 * scales from two options to the ~98 birth years without changing.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Sheet, Text } from '@/ui';
import { colors, layout, radius, space } from '@/theme';

export interface FieldOption<T extends string> {
  value: T;
  label: string;
}

export interface OptionFieldProps<T extends string> {
  label: string;
  value: T;
  options: FieldOption<T>[];
  onChange: (value: T) => void;
  /** Shown when `value` matches no option (the empty state of the dropdown). */
  placeholder?: string;
  error?: string | null;
  /** Sheet heading. Defaults to `label`. */
  sheetTitle?: string;
}

export function OptionField<T extends string>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Select…',
  error,
  sheetTitle,
}: OptionFieldProps<T>) {
  const [open, setOpen] = useState(false);
  const selected = options.find(o => o.value === value && o.value !== '');

  return (
    <View style={styles.wrap}>
      <Text variant="caption" weight="semibold" tone="muted" style={styles.label}>{label}</Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}. ${selected?.label ?? placeholder}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.field, !!error && styles.fieldError, pressed && styles.fieldPressed]}
      >
        <Text variant="body" tone={selected ? 'default' : 'light'} style={styles.value} numberOfLines={1}>
          {selected?.label ?? placeholder}
        </Text>
        <Icon name="chevron-down" size={18} color={colors.textMuted} />
      </Pressable>

      {error ? <Text variant="caption" tone="danger" style={styles.label}>{error}</Text> : null}

      <Sheet visible={open} onClose={() => setOpen(false)} title={sheetTitle ?? label}>
        <View>
          {options
            // The '' entry exists only as the field's empty state — offering it
            // as a choice would let someone "select" no answer.
            .filter(o => o.value !== '')
            .map(o => {
              const active = o.value === value;
              return (
                <Pressable
                  key={o.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => { onChange(o.value); setOpen(false); }}
                  style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                >
                  <Text variant="body" weight={active ? 'bold' : 'regular'} tone={active ? 'primary' : 'default'}>
                    {o.label}
                  </Text>
                  {active ? <Icon name="check" size={18} color={colors.primary} strokeWidth={3} /> : null}
                </Pressable>
              );
            })}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[1], flex: 1 },
  label: { marginLeft: 2 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: layout.touchTarget,
    paddingHorizontal: space[3],
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  fieldPressed: { opacity: 0.85 },
  fieldError: { borderColor: colors.danger },
  value: { flex: 1, minWidth: 0 },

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
});

export default OptionField;
