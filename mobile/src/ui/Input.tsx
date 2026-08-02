import React, { useState } from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { Text } from './Text';
import { colors, fonts, radius, space, layout } from '@/theme';

export interface InputProps extends TextInputProps {
  label?: string;
  /** Shown in danger red under the field; also turns the border red. */
  error?: string | null;
  /** Shown under the field when there is no error. */
  hint?: string;
  /** Rendered inside the field, before the text. */
  left?: React.ReactNode;
  /** Rendered inside the field, after the text (a clear or reveal button). */
  right?: React.ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
}

/**
 * Text field — the `.form-input` rule from the web stylesheet, plus the label
 * and error affordances every form was re-implementing by hand.
 *
 *   <Input label="Phone" keyboardType="phone-pad" value={p} onChangeText={setP} />
 *   <Input label="Price" error={errors.price} keyboardType="decimal-pad" />
 *
 * NOTE ON FONT SIZE: 16px is a hard floor for anything the user types into.
 * Below that, iOS Safari-style zoom behaviour and Android's own scaling make
 * the field jump on focus. Do not shrink it to fit a layout — shorten the label.
 */
export function Input({
  label,
  error,
  hint,
  left,
  right,
  containerStyle,
  style,
  onFocus,
  onBlur,
  editable = true,
  ...rest
}: InputProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? (
        <Text variant="caption" weight="semibold" tone="muted" style={styles.label}>
          {label}
        </Text>
      ) : null}

      <View
        style={[
          styles.field,
          focused && styles.fieldFocused,
          !!error && styles.fieldError,
          !editable && styles.fieldDisabled,
        ]}
      >
        {left}
        <TextInput
          {...rest}
          editable={editable}
          placeholderTextColor={colors.textLight}
          onFocus={e => { setFocused(true); onFocus?.(e); }}
          onBlur={e => { setFocused(false); onBlur?.(e); }}
          style={[styles.input, style]}
        />
        {right}
      </View>

      {error ? (
        <Text variant="caption" tone="danger" style={styles.helper}>{error}</Text>
      ) : hint ? (
        <Text variant="caption" tone="light" style={styles.helper}>{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: space[1] },
  label: { marginLeft: 2 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: space[3],
    minHeight: layout.touchTarget,
  },
  fieldFocused: { borderColor: colors.primary },
  fieldError: { borderColor: colors.danger },
  fieldDisabled: { backgroundColor: colors.surfaceAlt },
  input: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 16, // see the note above — never reduce this
    color: colors.text,
    paddingVertical: space[3],
  },
  helper: { marginLeft: 2 },
});

export default Input;
