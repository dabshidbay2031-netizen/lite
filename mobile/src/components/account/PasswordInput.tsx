/**
 * A password field with a reveal toggle — the web app's absolutely-positioned
 * 👁️ button, rebuilt on `Input`'s `right` slot.
 *
 * On a phone this is not a nicety: a mistyped password on a soft keyboard is
 * invisible and unfixable, and it is the single most common reason a sign-in
 * fails twice in a row.
 */

import React from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { Icon, Input, type InputProps } from '@/ui';
import { colors, layout } from '@/theme';

export interface PasswordInputProps extends Omit<InputProps, 'right' | 'secureTextEntry'> {
  visible: boolean;
  onToggleVisible: () => void;
}

export function PasswordInput({ visible, onToggleVisible, ...rest }: PasswordInputProps) {
  return (
    <Input
      {...rest}
      secureTextEntry={!visible}
      autoCapitalize="none"
      autoCorrect={false}
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Hide password' : 'Show password'}
          hitSlop={8}
          onPress={onToggleVisible}
          style={styles.reveal}
        >
          <Icon name={visible ? 'eye-off' : 'eye'} size={20} color={colors.textMuted} />
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  // Kept square and at the touch-target minimum so the toggle doesn't steal
  // taps meant for the field, or vice versa.
  reveal: {
    width: layout.touchTarget,
    height: layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -6,
  },
});
