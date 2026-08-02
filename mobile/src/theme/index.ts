/**
 * Design tokens — the single source of truth for every colour, radius, spacing
 * step and shadow in the app.
 *
 * These are a direct transcription of the `:root` custom properties in the web
 * app's app/globals.css. Values were copied, not re-picked, so the two clients
 * stay visually identical and a brand change stays a one-file edit on each
 * side. Where a CSS concept has no React Native equivalent (gradients, blur,
 * `env(safe-area-inset-*)`) the note says what replaces it.
 *
 * SCREENS MUST NOT HARDCODE COLOURS OR SIZES. Import from here.
 */

import { Platform, type TextStyle, type ViewStyle } from 'react-native';

/* ── Colour ───────────────────────────────────────────────────────── */

export const colors = {
  primary: '#4F46E5',
  primaryDark: '#3730A3',
  primaryLight: '#EEF2FF',
  secondary: '#F97316',
  success: '#10B981',
  warning: '#F59E0B',
  danger: '#EF4444',
  /** Darker red for small white-on-red badges — keeps WCAG 4.5:1. */
  dangerBadge: '#DC2626',
  info: '#06B6D4',

  bg: '#F1F5F9',
  surface: '#FFFFFF',
  /** A second surface for rows nested inside an already-white card. */
  surfaceAlt: '#F8FAFC',

  text: '#0F172A',
  /** slate-600 — 5.9:1 on tinted backgrounds, passes WCAG 4.5:1. */
  textMuted: '#475569',
  textLight: '#94A3B8',
  /** On any primary/gradient fill. */
  onPrimary: '#FFFFFF',

  border: '#E2E8F0',
  borderLight: '#F1F5F9',

  /** Scrim behind modals and sheets. */
  overlay: 'rgba(15,23,42,0.45)',
} as const;

/**
 * `linear-gradient(135deg, …)` has no RN equivalent — use these arrays with
 * `<LinearGradient colors={gradients.primary} start={{x:0,y:0}} end={{x:1,y:1}} />`
 * from expo-linear-gradient. The UI kit's Button already does this for you.
 */
export const gradients = {
  primary: ['#4F46E5', '#7C3AED'] as const,
};

/* ── Shape ────────────────────────────────────────────────────────── */

export const radius = {
  sm: 8,
  md: 14,
  lg: 20,
  pill: 999,
} as const;

/**
 * 4px scale. `space[3]` is the standard gutter between related elements,
 * `space[4]` the screen's horizontal padding.
 */
export const space = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
} as const;

/* ── Elevation ────────────────────────────────────────────────────────
   iOS takes shadow* properties; Android only honours `elevation`. Both are set
   on every level so a card looks the same on both platforms. */

type Shadow = Pick<
  ViewStyle,
  'shadowColor' | 'shadowOffset' | 'shadowOpacity' | 'shadowRadius' | 'elevation'
>;

export const shadow: Record<'none' | 'sm' | 'md' | 'lg' | 'primary', Shadow> = {
  none: { shadowOpacity: 0, elevation: 0 },
  sm: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  md: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  lg: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.12,
    shadowRadius: 32,
    elevation: 8,
  },
  primary: {
    shadowColor: '#4F46E5',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 4,
  },
};

/* ── Type ─────────────────────────────────────────────────────────────
   The web app pairs Rubik (headings) with Nunito Sans (body). Both are loaded
   in src/app/_layout.tsx via @expo-google-fonts. Sizes are the rem values from
   globals.css multiplied by the 16px root, rounded to the nearest pixel. */

export const fonts = {
  display: 'Rubik_700Bold',
  displaySemi: 'Rubik_600SemiBold',
  body: 'NunitoSans_400Regular',
  bodySemi: 'NunitoSans_600SemiBold',
  bodyBold: 'NunitoSans_700Bold',
} as const;

export const type = {
  /** Page title — the h1 of a screen. */
  title: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    color: colors.text,
  },
  /** Section heading inside a screen. */
  heading: {
    fontFamily: fonts.displaySemi,
    fontSize: 17,
    lineHeight: 23,
    letterSpacing: -0.2,
    color: colors.text,
  },
  /** Card titles, list row labels. */
  subheading: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    lineHeight: 21,
    color: colors.text,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: colors.text,
  },
  bodySm: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: colors.text,
  },
  /** Secondary text: metadata, helper copy, timestamps. */
  caption: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: colors.textMuted,
  },
  /** Buttons, chips, tab labels. */
  label: {
    fontFamily: fonts.bodySemi,
    fontSize: 14,
    lineHeight: 18,
    color: colors.text,
  },
  /** Prices and dashboard stat values — deliberately heavier. */
  price: {
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.2,
    color: colors.text,
  },
} satisfies Record<string, TextStyle>;

/* ── Layout ───────────────────────────────────────────────────────────
   The web app's --nav-h / --header-h. Safe-area insets are NOT baked in here:
   read them with `useSafeAreaInsets()` from react-native-safe-area-context,
   which is the direct replacement for `env(safe-area-inset-*)`. */

export const layout = {
  tabBarHeight: 60,
  headerHeight: 56,
  /** Standard horizontal padding for screen content. */
  screenPadding: space[4],
  /** Minimum touch target. Below 44 iOS reviewers flag it and thumbs miss it. */
  touchTarget: 44,
} as const;

/** Interaction timings, matching --dur-* in globals.css. */
export const motion = {
  fast: 150,
  base: 250,
  slow: 400,
} as const;

/**
 * Prices are USD throughout the marketplace (see `currenciesAccepted` in the
 * site's structured data). Formatting lives here so no screen invents its own.
 */
export function formatPrice(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  return `$${n.toFixed(2)}`;
}

/** Compact form for dashboard tiles, where column width is scarce. */
export function formatPriceCompact(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  if (Math.abs(n) >= 1000) return `$${(n / 1000).toFixed(1)}k`;
  return `$${n.toFixed(0)}`;
}

/** Android needs explicit `includeFontPadding: false` to align text like iOS. */
export const textReset: TextStyle = Platform.select({
  android: { includeFontPadding: false },
  default: {},
}) as TextStyle;

export const theme = {
  colors,
  gradients,
  radius,
  space,
  shadow,
  fonts,
  type,
  layout,
  motion,
};

export default theme;
