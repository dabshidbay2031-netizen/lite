import React from 'react';
import { Pressable, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { colors, radius, shadow, space } from '@/theme';

export interface CardProps extends ViewProps {
  /** Inner padding step from the theme scale. Pass 0 for edge-to-edge media. */
  padding?: 0 | 2 | 3 | 4 | 5 | 6;
  elevation?: 'none' | 'sm' | 'md' | 'lg';
  /** Makes the whole card a touch target. */
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * The surface every grouped block sits on — mirrors `.card` in the web
 * stylesheet (white, 14px radius, soft shadow).
 *
 * `overflow: 'hidden'` is always on so a child image can bleed to the rounded
 * corners without needing its own radius, which is how ProductCard works.
 */
export function Card({
  padding = 4,
  elevation = 'sm',
  onPress,
  style,
  children,
  ...rest
}: CardProps) {
  const base: StyleProp<ViewStyle> = [
    {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      padding: space[padding],
      overflow: 'hidden',
    },
    shadow[elevation],
    style,
  ];

  if (!onPress) {
    return <View {...rest} style={base}>{children}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [base, pressed && { opacity: 0.9, transform: [{ scale: 0.995 }] }]}
    >
      {children}
    </Pressable>
  );
}

export default Card;
