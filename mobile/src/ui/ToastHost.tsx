import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Text';
import { useApp } from '@/context/AppContext';
import { colors, radius, shadow, space, motion, layout } from '@/theme';
import type { Toast as ToastModel } from '@/lib/types';

/**
 * Renders the toast queue held in AppContext.
 *
 * Screens never mount this — it is installed once in the root layout. To show a
 * message from anywhere, call `toast()` from `useApp()`:
 *
 *   const { toast } = useApp();
 *   toast('Order placed ✓', 'success');
 *
 * Positioned above the tab bar rather than at the top of the screen: the
 * messages here are confirmations of a thumb action ("added to cart") and
 * belong near where the thumb already is.
 */
export function ToastHost() {
  const { state } = useApp();
  const insets = useSafeAreaInsets();

  if (!state.toasts.length) return null;

  return (
    <View
      pointerEvents="none"
      style={[styles.host, { bottom: layout.tabBarHeight + insets.bottom + space[3] }]}
    >
      {state.toasts.map(t => (
        <ToastBubble key={t.id} toast={t} />
      ))}
    </View>
  );
}

const tones: Record<ToastModel['type'], string> = {
  default: colors.text,
  success: colors.success,
  error: colors.danger,
  warning: colors.warning,
};

function ToastBubble({ toast }: { toast: ToastModel }) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(anim, {
      toValue: 1,
      useNativeDriver: true,
      damping: 18,
      stiffness: 220,
    }).start();
    // No exit animation: AppContext removes the toast from state on its own
    // 3s timer, so there is nothing left to animate out. Trying to intercept
    // that would mean duplicating the timeout and risking two sources of truth.
  }, [anim]);

  return (
    <Animated.View
      style={[
        styles.toast,
        { backgroundColor: tones[toast.type] },
        {
          opacity: anim,
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
            { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) },
          ],
        },
      ]}
    >
      <Text variant="bodySm" weight="semibold" tone="onPrimary" align="center">
        {toast.message}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: space[4],
    right: space[4],
    gap: space[2],
    alignItems: 'center',
    zIndex: 1000,
  },
  toast: {
    maxWidth: 420,
    paddingVertical: space[3],
    paddingHorizontal: space[4],
    borderRadius: radius.md,
    ...shadow.lg,
  },
});

export default ToastHost;
