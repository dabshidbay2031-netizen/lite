/**
 * The app's UI kit — import everything from here.
 *
 *   import { Screen, Text, Button, Card, Input, Icon, EmptyState } from '@/ui';
 *
 * RULES FOR SCREENS
 *  1. Never use React Native's `<Text>` directly — use this one, or the font
 *     silently falls back to the system face.
 *  2. Never hardcode a colour, radius, font size or spacing value. Import from
 *     `@/theme`.
 *  3. If a screen needs a component that isn't here and would be used twice,
 *     add it here rather than defining it locally.
 */

export { Text, type TextProps, type TextVariant } from './Text';
export { Button, type ButtonProps, type ButtonVariant, type ButtonSize } from './Button';
export { Card, type CardProps } from './Card';
export { Input, type InputProps } from './Input';
export { Icon, type IconProps, type IconName } from './Icon';
export { Screen, useBottomSpacing, type ScreenProps } from './Screen';
export { Sheet, type SheetProps } from './Sheet';
export { Avatar, type AvatarProps } from './Avatar';
export { QtyStepper, type QtyStepperProps } from './QtyStepper';
export { ProductCard, type ProductCardProps } from './ProductCard';
export { ToastHost } from './ToastHost';
export {
  Badge,
  Chip,
  EmptyState,
  ErrorState,
  Spinner,
  Skeleton,
  Divider,
  type BadgeProps,
  type ChipProps,
  type EmptyStateProps,
  type ErrorStateProps,
  type SkeletonProps,
} from './feedback';
