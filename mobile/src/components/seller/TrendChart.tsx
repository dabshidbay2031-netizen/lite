/**
 * Revenue / profit trend chart — port of components/TrendChart.tsx.
 *
 * Hand-rolled react-native-svg rather than a charting library, for the same
 * reason the web version is hand-rolled: no charting dependency ships with this
 * app and the dashboard needs exactly one shape.
 *
 * The web chart drew into a fixed viewBox and let CSS stretch it. That is wrong
 * on a phone — `preserveAspectRatio="none"` squashes the axis labels, and at
 * 360dp wide the distortion is obvious. Here the plot is measured with
 * `onLayout` and drawn in real pixels instead, so text stays round.
 *
 * Hover has no equivalent on a touch screen, so the readout is driven by TAP:
 * each bucket owns a full-height invisible hit rect, which is also the only way
 * to hit a 3px dot with a thumb.
 */

import React, { useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, {
  Circle, Defs, Line, LinearGradient, Path, Rect, Stop, Text as SvgText,
} from 'react-native-svg';

import { Text } from '@/ui';
import { colors, fonts, space } from '@/theme';
import { shortMoney } from '@/lib/dashboardPeriod';

export interface TrendPoint {
  label:   string;
  revenue: number;
  profit:  number;
  orders:  number;
}

const H     = 190;   // plot height in px
const PAD_L = 46;    // room for the value axis
const PAD_B = 22;    // room for the category labels
const PAD_T = 10;

export function TrendChart({ points }: { points: TrendPoint[] }) {
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const geo = useMemo(() => {
    if (width <= 0 || points.length === 0) return null;

    const plotW = Math.max(width - PAD_L, 1);
    const plotH = H - PAD_B - PAD_T;
    const max   = Math.max(...points.map(p => p.revenue), 0);
    // A flat-zero series would divide by zero; a nominal ceiling keeps the
    // baseline drawn instead of collapsing the chart to nothing.
    const ceiling = max > 0 ? niceCeiling(max) : 1;

    const x = (i: number) =>
      points.length <= 1 ? PAD_L + plotW / 2 : PAD_L + (i / (points.length - 1)) * plotW;
    const y = (v: number) => PAD_T + plotH - (v / ceiling) * plotH;

    const revPts  = points.map((p, i) => ({ x: x(i), y: y(p.revenue) }));
    // Losses are clamped to the baseline: a negative profit below the axis
    // would read as revenue, and the axis is a revenue scale.
    const profPts = points.map((p, i) => ({ x: x(i), y: y(Math.max(0, p.profit)) }));

    const path = (pts: { x: number; y: number }[]) =>
      pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

    const line = path(revPts);
    const base = PAD_T + plotH;
    const area = `${line} L ${revPts[revPts.length - 1].x.toFixed(1)} ${base} L ${revPts[0].x.toFixed(1)} ${base} Z`;

    // Four gridlines reads a value off without becoming noise.
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => ({
      v: ceiling * f,
      y: PAD_T + plotH - f * plotH,
    }));

    return { revPts, profitLine: path(profPts), line, area, ticks, plotH, x, slot: plotW / points.length };
  }, [points, width]);

  const current = active != null ? points[active] : null;
  const hasProfit = points.some(p => p.profit !== 0);
  // Thin the axis labels once the series is dense — 14 daily labels overlap
  // badly at phone width.
  const step = points.length > 7 ? Math.ceil(points.length / 6) : 1;

  return (
    <View onLayout={onLayout}>
      {/* Readout sits ABOVE the plot so it never covers the line it describes. */}
      <View style={styles.readout}>
        {current ? (
          <>
            <Text variant="bodySm" weight="bold">{current.label}</Text>
            <Text variant="bodySm" weight="bold" tone="primary">
              {shortMoney(current.revenue)}
            </Text>
            {hasProfit ? (
              <Text variant="bodySm" weight="bold" tone="success">
                {shortMoney(current.profit)} profit
              </Text>
            ) : null}
            <Text variant="caption" tone="muted">
              {current.orders} order{current.orders !== 1 ? 's' : ''}
            </Text>
          </>
        ) : (
          <>
            <LegendDot color={colors.primary} label="Revenue" />
            {hasProfit ? <LegendDot color={colors.success} label="Profit" /> : null}
            <Text variant="caption" tone="light">Tap a point for detail</Text>
          </>
        )}
      </View>

      {geo ? (
        <Svg width={width} height={H}>
          <Defs>
            <LinearGradient id="trendArea" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%"   stopColor={colors.primary} stopOpacity="0.26" />
              <Stop offset="100%" stopColor={colors.primary} stopOpacity="0.01" />
            </LinearGradient>
          </Defs>

          {geo.ticks.map((t, i) => (
            <React.Fragment key={`tick-${i}`}>
              <Line
                x1={PAD_L} y1={t.y} x2={width} y2={t.y}
                stroke={colors.border} strokeWidth={1}
                strokeDasharray={i === 0 ? undefined : '3 4'}
              />
              <SvgText
                x={PAD_L - 8} y={t.y + 3.5} textAnchor="end"
                fontSize={10} fontFamily={fonts.body} fill={colors.textLight}
              >
                {shortMoney(t.v)}
              </SvgText>
            </React.Fragment>
          ))}

          <Path d={geo.area} fill="url(#trendArea)" />
          <Path
            d={geo.line} fill="none" stroke={colors.primary}
            strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"
          />

          {/* Profit is dashed so it reads as secondary to revenue. */}
          {hasProfit ? (
            <Path
              d={geo.profitLine} fill="none" stroke={colors.success}
              strokeWidth={2} strokeDasharray="5 4" strokeLinecap="round" strokeLinejoin="round"
            />
          ) : null}

          {geo.revPts.map((p, i) => (
            <React.Fragment key={`pt-${i}`}>
              {active === i ? (
                <Line
                  x1={p.x} y1={PAD_T} x2={p.x} y2={PAD_T + geo.plotH}
                  stroke={colors.primary} strokeWidth={1} strokeDasharray="3 3" opacity={0.5}
                />
              ) : null}
              <Circle
                cx={p.x} cy={p.y} r={active === i ? 5.5 : 3.5}
                fill={colors.primary} stroke={colors.surface} strokeWidth={2}
              />
              <Rect
                x={p.x - geo.slot / 2} y={PAD_T}
                width={geo.slot} height={geo.plotH}
                fill="transparent"
                onPress={() => setActive(prev => (prev === i ? null : i))}
              />
            </React.Fragment>
          ))}

          {points.map((p, i) => {
            if (i % step !== 0 && i !== points.length - 1) return null;
            return (
              <SvgText
                key={`lbl-${i}`}
                x={geo.x(i)} y={H - 5} textAnchor="middle"
                fontSize={10}
                fontFamily={active === i ? fonts.bodyBold : fonts.body}
                fill={active === i ? colors.primary : colors.textLight}
              >
                {p.label}
              </SvgText>
            );
          })}
        </Svg>
      ) : (
        // First paint, before onLayout reports a width. Reserving the height
        // stops the card from snapping taller a frame later.
        <View style={{ height: H }} />
      )}
    </View>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legend}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text variant="caption" tone="muted">{label}</Text>
    </View>
  );
}

/** Round an axis maximum up to a friendly number so ticks read cleanly. */
function niceCeiling(max: number): number {
  const mag  = Math.pow(10, Math.floor(Math.log10(max)));
  const step = max / mag;
  const nice = step <= 1 ? 1 : step <= 2 ? 2 : step <= 5 ? 5 : 10;
  return nice * mag;
}

const styles = StyleSheet.create({
  readout: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space[3],
    minHeight: 22,
    marginBottom: space[1],
  },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  legendDot: { width: 8, height: 8, borderRadius: 2 },
});

export default TrendChart;
