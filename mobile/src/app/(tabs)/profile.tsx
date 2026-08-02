/**
 * Profile.
 *
 * PORT OF: views/ProfileView.tsx
 *
 * The web file is 2000+ lines because it inlines four very different
 * experiences (customer / business+supplier / field-agent / signed-out) in one
 * component. Split per HANDOFF.md: this file is a thin switch on `accountType`,
 * and each audience's UI lives in its own file under `src/components/profile/`.
 */

import React, { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useRouter } from 'expo-router';

import { EmptyState, Screen, Skeleton, Spinner } from '@/ui';
import { AppHeader, HeaderAction } from '@/components/AppHeader';
import { CustomerProfile } from '@/components/profile/CustomerProfile';
import { StoreProfile } from '@/components/profile/StoreProfile';
import { AgentProfile } from '@/components/profile/AgentProfile';
import { useAuth } from '@/context/AuthContext';

export default function ProfileScreen() {
  const router = useRouter();
  const {
    user, accountType, currentSupplier, agentSelf, loading,
    accountResolving, accountError, refreshAccount, signOut,
  } = useAuth();

  // Grace period: avoid flashing "Sign in required" while a persisted session
  // is still being restored — the same guard the web view uses.
  const [authGrace, setAuthGrace] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setAuthGrace(false), 1500);
    return () => clearTimeout(t);
  }, []);

  const handleSignOut = () => {
    Alert.alert('Sign out?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: async () => { await signOut(); router.replace('/'); } },
    ]);
  };

  if (!user) {
    if (loading || authGrace) {
      return (
        <Screen>
          <AppHeader title="Profile" back={false} />
          <Spinner />
        </Screen>
      );
    }
    return (
      <Screen>
        <AppHeader title="Profile" back={false} />
        <EmptyState
          emoji="👤"
          title="Sign in required"
          message="Sign in to view your profile, orders and wishlist."
          actionLabel="Sign in"
          onAction={() => router.push('/auth/login')}
        />
      </Screen>
    );
  }

  const isSellerType = accountType === 'business' || accountType === 'supplier';

  // A seller role with no store row loaded yet — the web view's "everything
  // below reads currentSupplier" guard. Rendering the form early used to show
  // a business page with every field blank.
  if (isSellerType && !currentSupplier) {
    return (
      <Screen>
        <AppHeader title="Profile" back={false} />
        {accountResolving && !accountError ? (
          <>
            <Skeleton height={140} />
            <Skeleton height={44} />
          </>
        ) : (
          <EmptyState
            emoji="🏪"
            title="Couldn't load your store"
            message={`You're signed in as a ${accountType === 'supplier' ? 'supplier' : 'business'}, but we couldn't fetch your store details — usually a connection problem.`}
            actionLabel="Try again"
            onAction={() => refreshAccount().catch(() => {})}
          />
        )}
      </Screen>
    );
  }

  if (accountType === 'agent' && !agentSelf) {
    return (
      <Screen>
        <AppHeader title="Profile" back={false} />
        {accountResolving && !accountError ? <Spinner /> : (
          <EmptyState
            emoji="📋"
            title="Couldn't load your agent profile"
            actionLabel="Try again"
            onAction={() => refreshAccount().catch(() => {})}
          />
        )}
      </Screen>
    );
  }

  const title = accountType === 'agent' ? '📋 Field Agent'
    : isSellerType ? (currentSupplier?.verified ? '🏪 My Store ✓' : '🏪 My Store')
    : '👤 My Profile';

  return (
    <Screen scroll>
      <AppHeader
        title={title}
        back={false}
        actions={<HeaderAction icon="logout" label="Sign out" onPress={handleSignOut} />}
      />
      {accountType === 'agent' ? <AgentProfile />
        : isSellerType ? <StoreProfile />
        : <CustomerProfile />}
    </Screen>
  );
}
