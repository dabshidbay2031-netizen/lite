/**
 * Shared chrome for the auth screens — the RN equivalent of `.auth-wrap`,
 * `.auth-card`, `.auth-logo` and `.auth-error` in the web stylesheet.
 *
 * The one thing that has no web counterpart is the keyboard handling: an
 * on-screen keyboard covers roughly half a 5" display, so every auth form has
 * to scroll out from under it or the submit button is unreachable.
 */

import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { AppHeader } from '@/components/AppHeader';
import { Card, Icon, Screen, Text, useBottomSpacing } from '@/ui';
import { colors, radius, space } from '@/theme';

export function AuthLayout({
  headerTitle,
  children,
  /** Vertically centre short forms; long ones (signup details) start at the top. */
  center = false,
}: {
  headerTitle: string;
  children: React.ReactNode;
  center?: boolean;
}) {
  // No tab bar under a modal auth screen, so the bottom clearance is the safe
  // area only.
  const bottom = useBottomSpacing(false);

  return (
    <Screen tabBarSpacing={false}>
      <AppHeader title={headerTitle} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: bottom },
            center && styles.centered,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

export function AuthLogo({ emoji, subtitle }: { emoji: string; subtitle: string }) {
  return (
    <View style={styles.logo}>
      <Text style={styles.logoEmoji}>{emoji}</Text>
      <Text variant="title">Hamar Mall</Text>
      <Text variant="bodySm" tone="muted">{subtitle}</Text>
    </View>
  );
}

export function AuthCard({ children }: { children: React.ReactNode }) {
  return <Card padding={5} elevation="md" style={styles.card}>{children}</Card>;
}

export function AuthCardTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={styles.cardTitle}>
      <Text variant="heading">{title}</Text>
      {subtitle ? <Text variant="bodySm" tone="muted">{subtitle}</Text> : null}
    </View>
  );
}

/**
 * The form-level failure banner. Field-level problems belong on the `error`
 * prop of the `Input` itself — this is for everything the server said no to.
 */
export function AuthError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <View style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Icon name="alert" size={18} color={colors.danger} />
      <Text variant="bodySm" tone="danger" style={styles.flex}>{message}</Text>
    </View>
  );
}

/** A quiet information / confirmation panel — the web app's inline `.card`. */
export function AuthNote({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'success';
}) {
  return (
    <View style={[styles.note, tone === 'success' && styles.noteSuccess]}>
      {children}
    </View>
  );
}

/** "Already have an account? Sign in" — a sentence with one tappable word. */
export function AuthSwitch({
  prompt,
  actionLabel,
  onPress,
}: {
  prompt?: string;
  actionLabel: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.switch}>
      {prompt ? <Text variant="bodySm" tone="muted">{prompt} </Text> : null}
      <Pressable accessibilityRole="link" onPress={onPress} hitSlop={8}>
        <Text variant="bodySm" tone="primary" weight="bold">{actionLabel}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    padding: space[4],
    gap: space[3],
    flexGrow: 1,
  },
  centered: { justifyContent: 'center' },

  logo: { alignItems: 'center', gap: space[1], paddingVertical: space[4] },
  logoEmoji: { fontSize: 44 },

  card: { gap: space[3] },
  cardTitle: { gap: space[1] },

  error: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    padding: space[3],
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.danger,
    backgroundColor: colors.surface,
  },

  note: {
    padding: space[3],
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
    gap: space[1],
  },
  noteSuccess: { borderColor: colors.success },

  switch: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    paddingTop: space[1],
  },
});
