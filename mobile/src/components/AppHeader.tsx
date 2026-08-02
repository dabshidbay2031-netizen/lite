import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, Icon, Badge } from '@/ui';
import { useApp } from '@/context/AppContext';
import { colors, layout, space } from '@/theme';

export interface AppHeaderProps {
  title: string;
  /** Show a back chevron. Defaults on for any screen that can go back. */
  back?: boolean;
  /** Small text under the title — a store name, an order number. */
  subtitle?: string;
  /** Buttons on the right. Use `<HeaderAction>` for each. */
  actions?: React.ReactNode;
  /** Show the cart button with its live item count. */
  cart?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * The screen header — the port of components/Header.tsx.
 *
 * Rendered by each screen rather than by the navigator, because several screens
 * need the title area for their own content (the search field on Explore, the
 * store identity on a storefront) and a stock navigator header cannot do that.
 *
 * It owns the status-bar inset, which is why screens must NOT add a top inset
 * of their own — see the note in `Screen`.
 */
export function AppHeader({ title, back, subtitle, actions, cart, style }: AppHeaderProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { cartCount } = useApp();

  const showBack = back ?? router.canGoBack();
  const count = cart ? cartCount() : 0;

  return (
    <View style={[styles.header, { paddingTop: insets.top + space[2] }, style]}>
      {showBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={10}
          onPress={() => router.back()}
          style={styles.iconButton}
        >
          <Icon name="arrow-left" size={22} color={colors.text} />
        </Pressable>
      ) : null}

      <View style={styles.titles}>
        <Text variant="heading" truncate>{title}</Text>
        {subtitle ? <Text variant="caption" tone="muted" truncate>{subtitle}</Text> : null}
      </View>

      {actions}

      {cart ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Cart, ${count} items`}
          hitSlop={10}
          onPress={() => router.push('/cart')}
          style={styles.iconButton}
        >
          <Icon name="cart" size={22} color={colors.text} />
          {count > 0 ? <Badge count={count} floating /> : null}
        </Pressable>
      ) : null}
    </View>
  );
}

/** A single icon button for the header's `actions` slot. */
export function HeaderAction({
  icon,
  label,
  onPress,
  badge,
}: {
  icon: React.ComponentProps<typeof Icon>['name'];
  label: string;
  onPress: () => void;
  badge?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={onPress}
      style={styles.iconButton}
    >
      <Icon name={icon} size={22} color={colors.text} />
      {badge && badge > 0 ? <Badge count={badge} floating /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: layout.screenPadding,
    paddingBottom: space[3],
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  titles: { flex: 1, minWidth: 0 },
  iconButton: {
    width: layout.touchTarget,
    height: layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default AppHeader;
