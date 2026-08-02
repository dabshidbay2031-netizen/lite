import React from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, layout, space } from '@/theme';

export interface ScreenProps {
  children: React.ReactNode;
  /** Wrap the content in a ScrollView. Off for screens with their own list. */
  scroll?: boolean;
  /** Wire up pull-to-refresh. Only meaningful with `scroll`. */
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  /** Apply the standard 16px horizontal gutter. */
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: ScrollViewProps['contentContainerStyle'];
  /** Set false on a screen that has no tab bar beneath it (a modal, checkout). */
  tabBarSpacing?: boolean;
  backgroundColor?: string;
}

/**
 * The root wrapper for every screen.
 *
 * It exists to solve one problem consistently: **content hidden behind the
 * hardware**. The tab bar, the iOS home indicator and Android's gesture bar all
 * overlap the bottom of the window, so a list's last row and any sticky CTA
 * need real clearance. On the web this was `--app-pad-b`; here it comes from
 * `useSafeAreaInsets()` plus the tab bar height.
 *
 * The top inset is deliberately NOT applied — the navigation header already
 * accounts for the status bar. Adding it here would double the gap.
 *
 *   <Screen scroll onRefresh={reload} refreshing={busy} padded>
 *     …
 *   </Screen>
 *
 * For a screen driven by a FlatList/FlashList, use `scroll={false}` and put
 * `paddingBottom: useBottomSpacing()` on the list's contentContainerStyle —
 * nesting a list inside a ScrollView breaks virtualisation and makes long
 * catalogs stutter.
 */
export function Screen({
  children,
  scroll = false,
  onRefresh,
  refreshing = false,
  padded = false,
  style,
  contentContainerStyle,
  tabBarSpacing = true,
  backgroundColor = colors.bg,
}: ScreenProps) {
  const bottom = useBottomSpacing(tabBarSpacing);

  const paddingStyle: ViewStyle = {
    paddingHorizontal: padded ? layout.screenPadding : 0,
  };

  if (!scroll) {
    return (
      <View style={[styles.root, { backgroundColor }, paddingStyle, style]}>
        {children}
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.root, { backgroundColor }, style]}
      contentContainerStyle={[
        paddingStyle,
        { paddingBottom: bottom, flexGrow: 1 },
        contentContainerStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh
          ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          )
          : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

/**
 * How much clearance the bottom of a scrolling surface needs so its last item
 * isn't trapped under the tab bar and home indicator. Use it on any FlatList,
 * FlashList or SectionList `contentContainerStyle`.
 */
export function useBottomSpacing(includeTabBar = true): number {
  const insets = useSafeAreaInsets();
  return (includeTabBar ? layout.tabBarHeight : 0) + insets.bottom + space[4];
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});

export default Screen;
