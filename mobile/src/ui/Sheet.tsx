import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Text';
import { Icon } from './Icon';
import { colors, radius, shadow, space } from '@/theme';

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /** Pinned to the bottom, outside the scroll area — for a confirm button. */
  footer?: React.ReactNode;
  /** Cap the body height as a fraction of the screen. Default 0.85. */
  maxHeightRatio?: number;
  /** Let the body scroll. Turn off when the child is its own list. */
  scroll?: boolean;
}

/**
 * Bottom sheet — the app's modal. Replaces the web `.modal` overlay.
 *
 * Bottom-anchored rather than centred, because on a phone that is where the
 * thumb is: a centred dialog with its confirm button in the middle of a 6.5"
 * screen requires a hand adjustment to reach.
 *
 * Tapping the scrim closes it, and so does the Android hardware back button
 * (via Modal's onRequestClose) — both are expected behaviours whose absence
 * reads as a bug.
 *
 *   <Sheet visible={open} onClose={close} title="Payment method"
 *          footer={<Button title="Confirm" full onPress={pay} />}>
 *     …
 *   </Sheet>
 */
export function Sheet({
  visible,
  onClose,
  title,
  children,
  footer,
  maxHeightRatio = 0.85,
  scroll = true,
}: SheetProps) {
  const insets = useSafeAreaInsets();

  const body = scroll ? (
    <ScrollView
      style={{ maxHeight: `${maxHeightRatio * 100}%` }}
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={styles.body}>{children}</View>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        {/* The scrim. `accessible={false}` keeps screen readers from announcing
            a giant unlabelled button covering the screen. */}
        <Pressable style={styles.scrim} onPress={onClose} accessible={false} />

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.dock}
        >
          <View style={[styles.sheet, { paddingBottom: insets.bottom + space[4] }]}>
            <View style={styles.grabber} />

            {title ? (
              <View style={styles.header}>
                <Text variant="heading" style={styles.headerTitle}>{title}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  hitSlop={10}
                  onPress={onClose}
                >
                  <Icon name="close" size={22} color={colors.textMuted} />
                </Pressable>
              </View>
            ) : null}

            {body}

            {footer ? <View style={styles.footer}>{footer}</View> : null}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.overlay },
  dock: { justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    ...shadow.lg,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
    marginTop: space[2],
    marginBottom: space[1],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerTitle: { flex: 1 },
  body: { padding: space[4], gap: space[3] },
  footer: {
    paddingHorizontal: space[4],
    paddingTop: space[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});

export default Sheet;
