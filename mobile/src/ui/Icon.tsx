import React from 'react';
import type { ColorValue } from 'react-native';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';
import { colors } from '@/theme';

/**
 * The app's icon set.
 *
 * These are the same 24×24 stroked paths the web app inlines as SVG (search,
 * cart, bell, chat…), so the two clients look like one product. Everything is
 * drawn from a single source here rather than pulled from an icon library, for
 * two reasons: the web app already committed to these exact shapes, and a
 * library would add a font or a large dependency for the ~30 glyphs actually
 * used.
 *
 *   <Icon name="cart" />
 *   <Icon name="bell" size={20} color={colors.textMuted} />
 *
 * ADDING ONE: copy the path data from the corresponding web component and add a
 * case below. Keep the 24×24 viewBox so sizing stays uniform.
 */

export type IconName =
  | 'search' | 'cart' | 'bell' | 'chat' | 'user' | 'login' | 'logout'
  | 'pos' | 'orders' | 'home' | 'heart' | 'heart-filled' | 'star' | 'star-filled'
  | 'plus' | 'minus' | 'close' | 'check' | 'chevron-right' | 'chevron-left'
  | 'chevron-down' | 'arrow-left' | 'trash' | 'edit' | 'camera' | 'barcode'
  | 'settings' | 'store' | 'package' | 'truck' | 'map-pin' | 'phone'
  | 'filter' | 'share' | 'more' | 'alert' | 'info' | 'wallet' | 'chart'
  | 'users' | 'image' | 'send' | 'refresh' | 'lock' | 'eye' | 'eye-off';

export interface IconProps {
  name: IconName;
  size?: number;
  /** Accepts a ColorValue so it can take the tint a navigator hands its icons. */
  color?: ColorValue;
  strokeWidth?: number;
}

export function Icon({
  name,
  size = 24,
  color = colors.text,
  strokeWidth = 2,
}: IconProps) {
  const stroke = {
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {glyph(name, stroke, color)}
    </Svg>
  );
}

interface StrokeProps {
  stroke: ColorValue;
  strokeWidth: number;
  strokeLinecap: 'round';
  strokeLinejoin: 'round';
  fill: string;
}

function glyph(name: IconName, s: StrokeProps, color: ColorValue): React.ReactNode {
  switch (name) {
    case 'search':
      return <><Circle cx={11} cy={11} r={8} {...s} /><Path d="m21 21-4.35-4.35" {...s} /></>;
    case 'cart':
      return <><Circle cx={9} cy={21} r={1} {...s} fill={color} /><Circle cx={20} cy={21} r={1} {...s} fill={color} /><Path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" {...s} /></>;
    case 'bell':
      return <><Path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" {...s} /><Path d="M13.73 21a2 2 0 0 1-3.46 0" {...s} /></>;
    case 'chat':
      return <Path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" {...s} />;
    case 'user':
      return <><Circle cx={12} cy={8} r={4} {...s} /><Path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" {...s} /></>;
    case 'users':
      return <><Circle cx={9} cy={8} r={3.5} {...s} /><Path d="M2 20c0-3.3 3.1-6 7-6s7 2.7 7 6" {...s} /><Path d="M16 5.5a3.5 3.5 0 0 1 0 7M18 14c2.4.7 4 2.6 4 5" {...s} /></>;
    case 'login':
      return <><Path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" {...s} /><Polyline points="10 17 15 12 10 7" {...s} /><Line x1={15} y1={12} x2={3} y2={12} {...s} /></>;
    case 'logout':
      return <><Path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" {...s} /><Polyline points="16 17 21 12 16 7" {...s} /><Line x1={21} y1={12} x2={9} y2={12} {...s} /></>;
    case 'pos':
      return <><Rect x={2} y={3} width={20} height={14} rx={2} {...s} /><Path d="M8 21h8M12 17v4" {...s} /></>;
    case 'orders':
      return <><Path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" {...s} /><Rect x={8} y={2} width={8} height={4} rx={1} {...s} /><Path d="M9 12h6M9 16h6" {...s} /></>;
    case 'home':
      return <><Path d="M3 10.5 12 3l9 7.5" {...s} /><Path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" {...s} /></>;
    case 'heart':
      return <Path d="M20.8 5.6a5 5 0 0 0-7.1 0L12 7.3l-1.7-1.7a5 5 0 0 0-7.1 7L12 21l8.8-8.4a5 5 0 0 0 0-7z" {...s} />;
    case 'heart-filled':
      return <Path d="M20.8 5.6a5 5 0 0 0-7.1 0L12 7.3l-1.7-1.7a5 5 0 0 0-7.1 7L12 21l8.8-8.4a5 5 0 0 0 0-7z" fill={color} stroke={color} strokeWidth={s.strokeWidth} strokeLinejoin="round" />;
    case 'star':
      return <Path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" {...s} />;
    case 'star-filled':
      return <Path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" fill={color} stroke={color} strokeWidth={s.strokeWidth} strokeLinejoin="round" />;
    case 'plus':
      return <Path d="M12 5v14M5 12h14" {...s} />;
    case 'minus':
      return <Path d="M5 12h14" {...s} />;
    case 'close':
      return <Path d="M18 6 6 18M6 6l12 12" {...s} />;
    case 'check':
      return <Polyline points="20 6 9 17 4 12" {...s} />;
    case 'chevron-right':
      return <Polyline points="9 18 15 12 9 6" {...s} />;
    case 'chevron-left':
      return <Polyline points="15 18 9 12 15 6" {...s} />;
    case 'chevron-down':
      return <Polyline points="6 9 12 15 18 9" {...s} />;
    case 'arrow-left':
      return <><Line x1={19} y1={12} x2={5} y2={12} {...s} /><Polyline points="12 19 5 12 12 5" {...s} /></>;
    case 'trash':
      return <><Polyline points="3 6 5 6 21 6" {...s} /><Path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" {...s} /><Path d="M10 11v6M14 11v6" {...s} /></>;
    case 'edit':
      return <><Path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" {...s} /><Path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z" {...s} /></>;
    case 'camera':
      return <><Path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" {...s} /><Circle cx={12} cy={13} r={4} {...s} /></>;
    case 'barcode':
      return <Path d="M3 5v14M6 5v14M9 5v10M12 5v14M15 5v10M18 5v14M21 5v14" {...s} />;
    case 'settings':
      return <><Circle cx={12} cy={12} r={3} {...s} /><Path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4a1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H1a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 2.6 7a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H7a1.7 1.7 0 0 0 1-1.5V1a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V7a1.7 1.7 0 0 0 1.5 1H23a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" {...s} /></>;
    case 'store':
      return <><Path d="M3 9 4.5 4h15L21 9" {...s} /><Path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" {...s} /><Path d="M5 11v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8" {...s} /></>;
    case 'package':
      return <><Path d="M21 8v8l-9 5-9-5V8l9-5z" {...s} /><Path d="m3 8 9 5 9-5M12 13v8" {...s} /></>;
    case 'truck':
      return <><Rect x={1} y={6} width={13} height={10} rx={1} {...s} /><Path d="M14 9h4l3 3v4h-7z" {...s} /><Circle cx={6} cy={18} r={2} {...s} /><Circle cx={18} cy={18} r={2} {...s} /></>;
    case 'map-pin':
      return <><Path d="M21 10c0 6-9 12-9 12s-9-6-9-12a9 9 0 0 1 18 0z" {...s} /><Circle cx={12} cy={10} r={3} {...s} /></>;
    case 'phone':
      return <Path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" {...s} />;
    case 'filter':
      return <Polyline points="22 3 2 3 10 12.5 10 19 14 21 14 12.5 22 3" {...s} />;
    case 'share':
      return <><Circle cx={18} cy={5} r={3} {...s} /><Circle cx={6} cy={12} r={3} {...s} /><Circle cx={18} cy={19} r={3} {...s} /><Path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" {...s} /></>;
    case 'more':
      return <><Circle cx={12} cy={5} r={1.5} fill={color} stroke="none" /><Circle cx={12} cy={12} r={1.5} fill={color} stroke="none" /><Circle cx={12} cy={19} r={1.5} fill={color} stroke="none" /></>;
    case 'alert':
      return <><Path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" {...s} /><Path d="M12 9v4M12 17h.01" {...s} /></>;
    case 'info':
      return <><Circle cx={12} cy={12} r={10} {...s} /><Path d="M12 16v-4M12 8h.01" {...s} /></>;
    case 'wallet':
      return <><Path d="M20 12V8a2 2 0 0 0-2-2H5a2 2 0 0 1 0-4h13" {...s} /><Path d="M3 6v12a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2v-4" {...s} /><Circle cx={17} cy={14} r={1.5} fill={color} stroke="none" /></>;
    case 'chart':
      return <><Line x1={3} y1={21} x2={21} y2={21} {...s} /><Rect x={5} y={11} width={4} height={7} {...s} /><Rect x={11} y={6} width={4} height={12} {...s} /><Rect x={17} y={14} width={4} height={4} {...s} /></>;
    case 'image':
      return <><Rect x={3} y={3} width={18} height={18} rx={2} {...s} /><Circle cx={8.5} cy={8.5} r={1.5} {...s} /><Path d="m21 15-5-5L5 21" {...s} /></>;
    case 'send':
      return <><Line x1={22} y1={2} x2={11} y2={13} {...s} /><Polyline points="22 2 15 22 11 13 2 9 22 2" {...s} /></>;
    case 'refresh':
      return <><Polyline points="23 4 23 10 17 10" {...s} /><Path d="M20.5 15a9 9 0 1 1-2.1-9.4L23 10" {...s} /></>;
    case 'lock':
      return <><Rect x={3} y={11} width={18} height={11} rx={2} {...s} /><Path d="M7 11V7a5 5 0 0 1 10 0v4" {...s} /></>;
    case 'eye':
      return <><Path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" {...s} /><Circle cx={12} cy={12} r={3} {...s} /></>;
    case 'eye-off':
      return <><Path d="M17.9 17.9A10.6 10.6 0 0 1 12 19c-7 0-11-7-11-7a19.6 19.6 0 0 1 5.1-5.9m3.8-1.8A10.6 10.6 0 0 1 12 5c7 0 11 7 11 7a19.6 19.6 0 0 1-2.2 3.2" {...s} /><Path d="M9.9 9.9a3 3 0 1 0 4.2 4.2M1 1l22 22" {...s} /></>;
    default:
      return null;
  }
}

export default Icon;
