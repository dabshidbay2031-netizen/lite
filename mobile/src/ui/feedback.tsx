import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Text } from './Text';
import { Button } from './Button';
import { colors, radius, space, motion } from '@/theme';

/* ── Badge ────────────────────────────────────────────────────────── */

export interface BadgeProps {
  /** A count renders as a pill; over `max` it becomes "99+". */
  count?: number;
  max?: number;
  label?: string;
  tone?: 'danger' | 'primary' | 'success' | 'warning' | 'neutral';
  /** Position it over the top-right of the parent, like the nav badges. */
  floating?: boolean;
  style?: StyleProp<ViewStyle>;
}

const badgeTones = {
  danger: colors.dangerBadge,
  primary: colors.primary,
  success: colors.success,
  warning: colors.warning,
  neutral: colors.textMuted,
} as const;

/** Unread counts and status pills. Mirrors `.badge` in the web stylesheet. */
export function Badge({ count, max = 99, label, tone = 'danger', floating, style }: BadgeProps) {
  if (count != null && count <= 0 && !label) return null;
  const text = label ?? (count != null && count > max ? `${max}+` : String(count ?? ''));

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: badgeTones[tone] },
        floating && styles.badgeFloating,
        style,
      ]}
    >
      <Text variant="caption" weight="bold" tone="onPrimary" style={styles.badgeText}>
        {text}
      </Text>
    </View>
  );
}

/* ── Chip ─────────────────────────────────────────────────────────── */

export interface ChipProps {
  label: string;
  active?: boolean;
  onPress?: () => void;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Filter pill — category rows, status filters. Mirrors `.chip` / `.chip.active`. */
export function Chip({ label, active, onPress, icon, style }: ChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        active && styles.chipActive,
        pressed && { transform: [{ scale: 0.94 }] },
        style,
      ]}
    >
      {icon}
      <Text variant="bodySm" weight="semibold" tone={active ? 'onPrimary' : 'muted'}>
        {label}
      </Text>
    </Pressable>
  );
}

/* ── EmptyState ───────────────────────────────────────────────────── */

export interface EmptyStateProps {
  /** A single emoji reads better than an icon at this size, as on the web. */
  emoji?: string;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * What a screen shows instead of nothing. Always give the user a way forward —
 * an empty cart offers "Start shopping", an empty inventory offers "Add
 * product". A bare "No results" is not acceptable here.
 */
export function EmptyState({ emoji = '🔍', title, message, actionLabel, onAction, style }: EmptyStateProps) {
  return (
    <View style={[styles.empty, style]}>
      <Text style={styles.emptyEmoji}>{emoji}</Text>
      <Text variant="heading" align="center">{title}</Text>
      {message ? (
        <Text variant="bodySm" tone="muted" align="center" style={styles.emptyMessage}>
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button title={actionLabel} onPress={onAction} style={styles.emptyAction} />
      ) : null}
    </View>
  );
}

/* ── ErrorState ───────────────────────────────────────────────────── */

export interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
}

/** A failed load. Distinct from empty: this one always offers a retry. */
export function ErrorState({
  title = 'Something went wrong',
  message = 'Check your connection and try again.',
  onRetry,
}: ErrorStateProps) {
  return (
    <EmptyState
      emoji="⚠️"
      title={title}
      message={message}
      actionLabel={onRetry ? 'Try again' : undefined}
      onAction={onRetry}
    />
  );
}

/* ── Spinner ──────────────────────────────────────────────────────── */

export function Spinner({ size = 'large', style }: { size?: 'small' | 'large'; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.spinner, style]}>
      <ActivityIndicator size={size} color={colors.primary} />
    </View>
  );
}

/* ── Skeleton ─────────────────────────────────────────────────────── */

export interface SkeletonProps {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * A pulsing placeholder. Prefer these over a centred spinner when the shape of
 * the incoming content is known — the screen doesn't reflow when data lands,
 * and on a slow connection (the norm for this app's users) it makes the wait
 * feel considerably shorter.
 */
export function Skeleton({ width = '100%', height = 16, radius: r = radius.sm, style }: SkeletonProps) {
  const opacity = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.4, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return (
    <Animated.View
      style={[{ width, height, borderRadius: r, backgroundColor: colors.border, opacity }, style]}
    />
  );
}

/* ── Divider ──────────────────────────────────────────────────────── */

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.divider, style]} />;
}

const styles = StyleSheet.create({
  badge: {
    minWidth: 18,
    height: 18,
    borderRadius: radius.pill,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeFloating: {
    position: 'absolute',
    top: -4,
    right: -8,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  badgeText: { fontSize: 10, lineHeight: 14 },

  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    paddingVertical: 7,
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: 'transparent',
  },

  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space[12],
    paddingHorizontal: space[6],
    gap: space[2],
  },
  emptyEmoji: { fontSize: 44, marginBottom: space[1] },
  emptyMessage: { maxWidth: 300 },
  emptyAction: { marginTop: space[4], minWidth: 180 },

  spinner: { paddingVertical: space[10], alignItems: 'center' },

  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
});
