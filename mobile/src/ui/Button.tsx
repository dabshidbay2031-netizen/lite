import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Text } from './Text';
import { colors, gradients, radius, shadow, space, layout } from '@/theme';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  title: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Stretch to the container's width — the default for form and sheet CTAs. */
  full?: boolean;
  loading?: boolean;
  /** Rendered before the label. Use an `<Icon>` sized to match. */
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Fire a light impact on press. On by default for primary actions. */
  haptic?: boolean;
}

const sizes = {
  sm: { paddingVertical: 8, paddingHorizontal: 14, radius: 6, text: 'bodySm' },
  md: { paddingVertical: 12, paddingHorizontal: 20, radius: radius.sm, text: 'label' },
  lg: { paddingVertical: 15, paddingHorizontal: 28, radius: radius.md, text: 'subheading' },
} as const;

/**
 * The app's button. Mirrors `.btn` and its modifiers from the web stylesheet —
 * `primary` carries the indigo→violet gradient and its coloured shadow, exactly
 * like `.btn-primary`.
 *
 *   <Button title="Add to Cart" onPress={add} full />
 *   <Button title="Cancel" variant="ghost" onPress={close} />
 *   <Button title="Delete" variant="danger" size="sm" loading={busy} />
 *
 * Disabled and loading both block presses; loading also swaps the label for a
 * spinner while keeping the button's width, so a row of controls doesn't jump.
 */
export function Button({
  title,
  variant = 'primary',
  size = 'md',
  full,
  loading,
  icon,
  style,
  haptic,
  disabled,
  onPress,
  ...rest
}: ButtonProps) {
  const s = sizes[size];
  const blocked = disabled || loading;
  const useHaptic = haptic ?? variant === 'primary';

  const label = (
    <>
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'outline' || variant === 'ghost' ? colors.primary : colors.onPrimary}
        />
      ) : (
        <>
          {icon}
          <Text
            variant={s.text}
            weight="bold"
            tone={
              variant === 'outline' ? 'primary'
              : variant === 'ghost' ? 'muted'
              : 'onPrimary'
            }
          >
            {title}
          </Text>
        </>
      )}
    </>
  );

  const inner: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    minHeight: layout.touchTarget,
    paddingVertical: s.paddingVertical,
    paddingHorizontal: s.paddingHorizontal,
    borderRadius: s.radius,
  };

  return (
    <Pressable
      {...rest}
      disabled={blocked}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!blocked, busy: !!loading }}
      onPress={e => {
        if (useHaptic) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress?.(e);
      }}
      style={({ pressed }) => [
        full && styles.full,
        // A pressed-state opacity shift is the RN equivalent of :hover/:active
        // brightness in the stylesheet — RN has no filter property.
        { opacity: blocked ? 0.5 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {variant === 'primary' ? (
        <LinearGradient
          // The tuple shape is required by the prop type; `gradients.primary`
          // is `as const`, so it already has exactly two entries.
          colors={gradients.primary}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[inner, shadow.primary]}
        >
          {label}
        </LinearGradient>
      ) : (
        <View style={[inner, variantStyles[variant]]}>{label}</View>
      )}
    </Pressable>
  );
}

const variantStyles: Record<Exclude<ButtonVariant, 'primary'>, ViewStyle> = {
  secondary: { backgroundColor: colors.secondary },
  outline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.primary },
  ghost: { backgroundColor: 'transparent' },
  danger: { backgroundColor: colors.danger },
  success: { backgroundColor: colors.success },
};

const styles = StyleSheet.create({
  full: { alignSelf: 'stretch' },
});

export default Button;
