/**
 * The seller back-office's shared furniture.
 *
 * The web app builds these out of stylesheet classes (`dash-kpi-card`,
 * `dash-card`, `dash-h-row`, `dash-orders-bar-*`, `dash-order-badge`). React
 * Native has no cascade, so each one becomes a component here — defined ONCE
 * rather than re-typed in five screens, which is how two dashboards end up
 * disagreeing about what a stat tile looks like.
 *
 * Layout rule that drives everything below: this is a 5-inch phone. The web
 * grid puts five KPI cards in a row; here they wrap TWO per row, and any table
 * becomes a stack of rows.
 */

import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Badge, Text } from '@/ui';
import { colors, radius, shadow, space } from '@/theme';

/* ── Stat tiles ───────────────────────────────────────────────────── */

export interface StatTileProps {
  emoji: string;
  value: string;
  label: string;
  /** The small line under the label — a trend, a share, a count. */
  foot?: string;
  footTone?: 'muted' | 'success' | 'danger' | 'primary';
}

/**
 * One headline figure. Two of these fill a row; `StatGrid` does the wrapping.
 *
 * The value uses the `price` type token even for counts — it is the "dashboard
 * stat value" face, and mixing weights across a grid of tiles reads as an
 * accident rather than a hierarchy.
 */
export function StatTile({ emoji, value, label, foot, footTone = 'muted' }: StatTileProps) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileEmoji}>{emoji}</Text>
      <Text variant="price" numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text variant="caption" tone="muted" numberOfLines={1}>{label}</Text>
      {foot ? (
        <Text variant="caption" tone={footTone} weight="semibold" numberOfLines={1}>
          {foot}
        </Text>
      ) : null}
    </View>
  );
}

/** Wraps stat tiles two to a row. */
export function StatGrid({ children }: { children: React.ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

/* ── Card ─────────────────────────────────────────────────────────── */

export interface DashCardProps {
  title: string;
  /** Small grey line under the title — the period a card describes. */
  sub?: string;
  /** Rendered at the far right of the header row (a pill, a link). */
  right?: React.ReactNode;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** A titled panel. The port of `.dash-card` + `.dash-card-header`. */
export function DashCard({ title, sub, right, children, style }: DashCardProps) {
  return (
    <View style={[styles.card, style]}>
      <View style={styles.cardHead}>
        <View style={styles.cardHeadText}>
          <Text variant="subheading">{title}</Text>
          {sub ? <Text variant="caption" tone="muted">{sub}</Text> : null}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

/* ── Horizontal bar list ──────────────────────────────────────────── */

export interface MetricBarProps {
  /** 1-based position, shown as a rank chip. Omit for un-ranked lists. */
  rank?: number;
  icon?: string;
  name: string;
  /** Right-hand figure — units, revenue, whatever the list ranks by. */
  value: string;
  /** 0–1. Clamped, so a stale max can't draw past the track. */
  fraction: number;
  color?: string;
}

/** One row of the "Top products" / "By category" lists (`.dash-h-row`). */
export function MetricBar({ rank, icon, name, value, fraction, color = colors.primary }: MetricBarProps) {
  const pct = `${Math.max(0, Math.min(1, fraction)) * 100}%` as const;
  return (
    <View style={styles.barRow}>
      {rank != null ? (
        <View style={styles.rank}>
          <Text variant="caption" weight="bold" tone="primary">{rank}</Text>
        </View>
      ) : null}
      {icon ? <Text style={styles.barIcon}>{icon}</Text> : null}
      <View style={styles.barBody}>
        <Text variant="bodySm" weight="semibold" truncate>{name}</Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: pct, backgroundColor: color }]} />
        </View>
      </View>
      <Text variant="bodySm" weight="bold">{value}</Text>
    </View>
  );
}

/* ── Vertical bar row (orders per bucket) ─────────────────────────── */

export interface OrdersBarsProps {
  points: { key: string; label: string; orders: number }[];
}

/**
 * Orders per period bucket. Plain views rather than SVG: these are solid
 * rectangles with no axis, and a View is cheaper than a second Svg surface on
 * a screen that already carries the trend chart.
 */
export function OrdersBars({ points }: OrdersBarsProps) {
  const max = Math.max(1, ...points.map(p => p.orders));
  // 14 daily labels do not fit at phone width; show every other one.
  const step = points.length > 8 ? 2 : 1;

  return (
    <View style={styles.barsRow}>
      {points.map((p, i) => (
        <View key={p.key} style={styles.barCol}>
          <View style={styles.barTrack}>
            <View
              style={[
                styles.barFill,
                { height: `${(p.orders / max) * 100}%` },
                p.orders === 0 && styles.barFillEmpty,
              ]}
            />
          </View>
          <Text variant="caption" tone="light" numberOfLines={1}>
            {i % step === 0 || i === points.length - 1 ? p.label : ' '}
          </Text>
        </View>
      ))}
    </View>
  );
}

/* ── Order status ─────────────────────────────────────────────────── */

type PillTone = 'danger' | 'primary' | 'success' | 'warning' | 'neutral';

/**
 * The web assigns each status its own pastel pair. Only five semantic colours
 * exist in the token set, so statuses that mean the same thing to a shopkeeper
 * share one — "shipped" and "processing" are both "on its way".
 */
const STATUS_TONE: Record<string, PillTone> = {
  completed:    'success',
  pending:      'warning',
  processing:   'primary',
  shipped:      'primary',
  bulk_pending: 'primary',
  cancelled:    'danger',
  refunded:     'danger',
  deleted:      'neutral',
};

export function StatusPill({ status }: { status: string }) {
  return (
    <Badge
      label={status.replace(/_/g, ' ')}
      tone={STATUS_TONE[status] ?? 'neutral'}
      style={styles.pill}
    />
  );
}

/* ── Notice ───────────────────────────────────────────────────────── */

/** A tinted advisory strip — subscription countdowns, migration warnings. */
export function Notice({
  tone = 'primary',
  children,
}: {
  tone?: 'primary' | 'warning' | 'danger';
  children: React.ReactNode;
}) {
  return (
    <View style={[styles.notice, noticeTints[tone]]}>
      {children}
    </View>
  );
}

const noticeTints: Record<'primary' | 'warning' | 'danger', ViewStyle> = {
  primary: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
  warning: { backgroundColor: colors.surfaceAlt,   borderColor: colors.warning },
  danger:  { backgroundColor: colors.surfaceAlt,   borderColor: colors.danger },
};

/* ── Key/value row ────────────────────────────────────────────────── */

/** A label on the left, a figure on the right. The phone's answer to a table. */
export function KeyValue({
  label,
  value,
  tone = 'default',
  strong,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'muted' | 'danger' | 'success' | 'primary';
  strong?: boolean;
}) {
  return (
    <View style={styles.kv}>
      <Text variant="bodySm" tone="muted" style={styles.kvLabel} numberOfLines={1}>{label}</Text>
      <Text variant="bodySm" tone={tone} weight={strong ? 'bold' : 'semibold'}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space[3],
    gap: 2,
    ...shadow.sm,
  },
  tileEmoji: { fontSize: 18, marginBottom: 2 },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space[4],
    gap: space[3],
    ...shadow.sm,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  cardHeadText: { flex: 1, minWidth: 0 },

  barRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  rank: {
    width: 20,
    height: 20,
    borderRadius: radius.sm,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barIcon: { fontSize: 15 },
  barBody: { flex: 1, minWidth: 0, gap: 3 },
  track: {
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.borderLight,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: radius.pill },

  barsRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 110 },
  barCol: { flex: 1, alignItems: 'center', gap: space[1] },
  barTrack: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'flex-end',
    backgroundColor: colors.borderLight,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  barFill: { backgroundColor: colors.primary, borderRadius: radius.sm, minHeight: 2 },
  // A zero bucket still draws a sliver, or a gap reads as missing data.
  barFillEmpty: { backgroundColor: colors.border },

  pill: { height: 20, paddingHorizontal: space[2] },

  notice: {
    borderRadius: radius.md,
    borderLeftWidth: 3,
    padding: space[3],
  },

  kv: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    paddingVertical: space[1],
  },
  kvLabel: { flex: 1, minWidth: 0 },
});
