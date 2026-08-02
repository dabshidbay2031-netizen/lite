/**
 * Bottom tab bar — the port of components/BottomNav.tsx.
 *
 * The slot rules are carried over exactly, because they encode who the app is
 * for:
 *   1  Explore                     — always
 *   2  POS for a business with POS rights, otherwise Orders
 *   3  Chat, badged with unread count
 *   4  Alerts, badged with unread count
 *   5  Profile when signed in, otherwise Login
 *
 * A cashier session outranks a lingering owner session (same rule as the web
 * app's GuardedApp): a shop owner who hands the phone to staff without signing
 * out must not hand over owner access with it.
 */

import React from 'react';
import { View, StyleSheet, type ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { useCashier } from '@/context/CashierContext';
import { roleFor } from '@/lib/roles';
import { cashierCanAccess } from '@/lib/cashierPrivileges';
import { useChatUnread } from '@/lib/useChatUnread';
import { Icon, Badge, type IconName } from '@/ui';
import { colors, fonts, layout, space } from '@/theme';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const { user, accountType } = useAuth();
  const { cashier } = useCashier();
  const { unreadCount } = useApp();
  const chatUnread = useChatUnread();

  const role = cashier ? 'business' : roleFor(!!user, accountType);
  const posAllowed =
    role === 'business' && (!cashier || cashierCanAccess('/pos', cashier.privileges));
  const alerts = unreadCount();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textLight,
        tabBarStyle: [styles.bar, { height: layout.tabBarHeight + insets.bottom, paddingBottom: insets.bottom }],
        tabBarLabelStyle: styles.label,
        tabBarItemStyle: styles.item,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Explore',
          tabBarIcon: ({ color }) => <TabIcon name="search" color={color} />,
        }}
      />

      <Tabs.Screen
        name="pos"
        options={{
          title: 'POS',
          // `href: null` removes the tab entirely for anyone without POS
          // rights, rather than showing a button that lands on a lock screen.
          href: posAllowed ? '/pos' : null,
          tabBarIcon: ({ color }) => <TabIcon name="pos" color={color} />,
        }}
      />

      <Tabs.Screen
        name="orders"
        options={{
          title: 'Orders',
          href: posAllowed ? null : '/orders',
          tabBarIcon: ({ color }) => <TabIcon name="orders" color={color} />,
        }}
      />

      <Tabs.Screen
        name="chat"
        options={{
          title: 'Chat',
          tabBarIcon: ({ color }) => <TabIcon name="chat" color={color} badge={chatUnread} />,
        }}
      />

      <Tabs.Screen
        name="notifications"
        options={{
          title: 'Alerts',
          tabBarIcon: ({ color }) => <TabIcon name="bell" color={color} badge={alerts} />,
        }}
      />

      <Tabs.Screen
        name="profile"
        options={{
          title: user ? 'Profile' : 'Login',
          tabBarIcon: ({ color }) => <TabIcon name={user ? 'user' : 'login'} color={color} />,
        }}
      />
    </Tabs>
  );
}

function TabIcon({
  name,
  color,
  badge,
}: {
  name: IconName;
  // Navigators hand icons a ColorValue, not a plain string.
  color: ColorValue;
  badge?: number;
}) {
  return (
    <View style={styles.icon}>
      <Icon name={name} size={23} color={color} />
      {badge && badge > 0 ? <Badge count={badge} floating /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: space[1],
    // The web nav has `box-shadow: 0 -4px 20px rgba(0,0,0,.06)`. Android draws
    // elevation shadows downward only, so the bar gets a hairline border on
    // both platforms and the shadow only where it actually renders upward.
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 0,
  },
  label: { fontFamily: fonts.bodySemi, fontSize: 11 },
  item: { paddingTop: 2 },
  icon: { width: 26, alignItems: 'center', justifyContent: 'center' },
});
