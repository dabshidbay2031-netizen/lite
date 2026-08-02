import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';

import { useAuth } from '@/context/AuthContext';
import { useCashier } from '@/context/CashierContext';
import { roleFor, canAccess } from '@/lib/roles';
import { cashierCanAccess } from '@/lib/cashierPrivileges';
import { Button, Screen, Spinner, Text } from '@/ui';
import { colors, space } from '@/theme';

export interface RouteGuardProps {
  /** The web-style path this screen corresponds to, e.g. '/inventory'. The
   *  role rules in lib/roles.ts and lib/cashierPrivileges.ts are keyed on it. */
  path: string;
  children: React.ReactNode;
  /** Require a signed-in user even where the role rules wouldn't. */
  requireAuth?: boolean;
}

/**
 * Gate a screen on the caller's role. Port of `GuardedApp` in
 * components/AppShell.tsx, with the same precedence:
 *
 *   1. An active CASHIER session governs, even if an owner's Supabase session
 *      is also present, and is checked against that cashier's privileges.
 *   2. Otherwise the account role decides, via lib/roles.ts.
 *
 * Every business screen must wrap its content in this. The server authorises
 * each write independently (lib/apiAuth.ts), so this is the UX layer — but a
 * screen without it will happily render a store's takings to a shopper who
 * deep-links into it.
 *
 *   export default function InventoryScreen() {
 *     return (
 *       <RouteGuard path="/inventory">
 *         …
 *       </RouteGuard>
 *     );
 *   }
 */
export function RouteGuard({ path, children, requireAuth }: RouteGuardProps) {
  const router = useRouter();
  const { user, accountType, loading } = useAuth();
  const { cashier, cashierLoading } = useCashier();

  if (cashier) {
    if (cashierLoading) return <Booting />;
    if (!cashierCanAccess(path, cashier.privileges)) {
      const home = cashier.privileges.includes('pos') ? '/pos' : '/';
      return (
        <Denied
          emoji="🔒"
          title="Access restricted"
          message="Your cashier account doesn't have permission for this page."
          actionLabel={cashier.privileges.includes('pos') ? 'Go to POS' : 'Go to Explore'}
          onAction={() => router.replace(home)}
        />
      );
    }
    return <>{children}</>;
  }

  const role = roleFor(!!user, accountType);

  if (requireAuth && !user) {
    // Still restoring a persisted session — showing the sign-in wall here would
    // flash it at a user who is, in fact, signed in.
    if (loading) return <Booting />;
    return (
      <Denied
        emoji="👤"
        title="Sign in required"
        message="Sign in to continue."
        actionLabel="Sign in"
        onAction={() => router.push('/auth/login')}
      />
    );
  }

  if (!canAccess(role, path)) {
    if (loading) return <Booting />;
    return (
      <Denied
        emoji="🔒"
        title="Business accounts only"
        message="This page is part of the store tools. Switch to a business account to use it."
        actionLabel="Go to Explore"
        onAction={() => router.replace('/')}
      />
    );
  }

  return <>{children}</>;
}

function Booting() {
  return (
    <Screen>
      <Spinner />
    </Screen>
  );
}

function Denied({
  emoji,
  title,
  message,
  actionLabel,
  onAction,
}: {
  emoji: string;
  title: string;
  message: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <Screen padded>
      <View style={styles.denied}>
        <Text style={styles.emoji}>{emoji}</Text>
        <Text variant="heading" align="center">{title}</Text>
        <Text variant="bodySm" tone="muted" align="center">{message}</Text>
        <Button title={actionLabel} onPress={onAction} style={styles.action} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  denied: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    paddingBottom: space[12],
    backgroundColor: colors.bg,
  },
  emoji: { fontSize: 44, marginBottom: space[1] },
  action: { marginTop: space[4], minWidth: 200 },
});

export default RouteGuard;
