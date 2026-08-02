import React from 'react';
import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';
import { colors, type as typography, textReset } from '@/theme';

export type TextVariant = keyof typeof typography;

export interface TextProps extends RNTextProps {
  /** Typographic role. Defaults to `body`. */
  variant?: TextVariant;
  /** Semantic colour override. Use these rather than raw hex. */
  tone?: 'default' | 'muted' | 'light' | 'primary' | 'danger' | 'success' | 'warning' | 'onPrimary';
  weight?: 'regular' | 'semibold' | 'bold';
  align?: TextStyle['textAlign'];
  /** Shorthand for `numberOfLines={1} ellipsizeMode="tail"`. */
  truncate?: boolean;
}

const tones: Record<NonNullable<TextProps['tone']>, string> = {
  default: colors.text,
  muted: colors.textMuted,
  light: colors.textLight,
  primary: colors.primary,
  danger: colors.danger,
  success: colors.success,
  warning: colors.warning,
  onPrimary: colors.onPrimary,
};

const weights = {
  regular: 'NunitoSans_400Regular',
  semibold: 'NunitoSans_600SemiBold',
  bold: 'NunitoSans_700Bold',
} as const;

/**
 * Every piece of text in the app goes through here.
 *
 * React Native does not inherit font styling the way CSS does — a bare
 * `<Text>` silently falls back to the system face, which is the fastest way to
 * make a ported screen look subtly wrong. This component is the guarantee that
 * the right family, size, line height and colour are always applied.
 *
 *   <Text variant="title">Orders</Text>
 *   <Text variant="caption" tone="muted">Placed 2 days ago</Text>
 *   <Text truncate>{product.name}</Text>
 */
export function Text({
  variant = 'body',
  tone = 'default',
  weight,
  align,
  truncate,
  style,
  ...rest
}: TextProps) {
  return (
    <RNText
      {...rest}
      numberOfLines={truncate ? 1 : rest.numberOfLines}
      ellipsizeMode={truncate ? 'tail' : rest.ellipsizeMode}
      style={[
        textReset,
        typography[variant],
        { color: tones[tone] },
        weight ? { fontFamily: weights[weight] } : null,
        align ? { textAlign: align } : null,
        style,
      ]}
    />
  );
}

export default Text;
