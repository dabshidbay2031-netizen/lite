import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Text } from './Text';
import { Icon } from './Icon';
import { colors, radius, space } from '@/theme';

export interface QtyStepperProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  /** Usually the product's stock. Reaching it disables the + button. */
  max?: number;
  size?: 'sm' | 'md';
  disabled?: boolean;
}

/**
 * −/qty/+ control for cart rows, the POS ticket and inventory adjustments.
 *
 * Clamps to [min, max] itself, so callers never have to. The + button goes
 * disabled at `max` rather than silently refusing — at the POS, a cashier
 * jabbing a button that does nothing assumes the terminal has frozen.
 */
export function QtyStepper({
  value,
  onChange,
  min = 1,
  max = Infinity,
  size = 'md',
  disabled,
}: QtyStepperProps) {
  const dim = size === 'sm' ? 28 : 36;
  const atMin = value <= min;
  const atMax = value >= max;

  const step = (delta: number) => {
    const next = Math.min(max, Math.max(min, value + delta));
    if (next === value) return;
    Haptics.selectionAsync().catch(() => {});
    onChange(next);
  };

  return (
    <View style={[styles.wrap, disabled && styles.disabled]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Decrease quantity"
        disabled={disabled || atMin}
        onPress={() => step(-1)}
        style={({ pressed }) => [
          styles.button,
          { width: dim, height: dim },
          (disabled || atMin) && styles.buttonOff,
          pressed && { opacity: 0.7 },
        ]}
      >
        <Icon name="minus" size={16} color={atMin ? colors.textLight : colors.text} />
      </Pressable>

      <Text
        variant={size === 'sm' ? 'bodySm' : 'subheading'}
        weight="bold"
        align="center"
        style={styles.value}
        // The number must not reflow the row as it goes 9 → 10 → 100.
        allowFontScaling={false}
      >
        {value}
      </Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Increase quantity"
        disabled={disabled || atMax}
        onPress={() => step(1)}
        style={({ pressed }) => [
          styles.button,
          { width: dim, height: dim },
          (disabled || atMax) && styles.buttonOff,
          pressed && { opacity: 0.7 },
        ]}
      >
        <Icon name="plus" size={16} color={atMax ? colors.textLight : colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  disabled: { opacity: 0.5 },
  button: { alignItems: 'center', justifyContent: 'center' },
  buttonOff: { backgroundColor: colors.borderLight },
  value: { minWidth: 34, paddingHorizontal: space[1] },
});

export default QtyStepper;
