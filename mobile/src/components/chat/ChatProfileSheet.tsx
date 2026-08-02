import React, { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';

import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { CATEGORIES } from '@/lib/data';
import type { ChatUser } from '@/lib/types';
import { Button, Divider, Icon, Sheet, Text } from '@/ui';
import { colors, radius, space } from '@/theme';

export interface ChatProfileSheetProps {
  visible: boolean;
  user: ChatUser | null;
  /** True when *I* have blocked them. The server also refuses a send when they
   *  blocked me, which surfaces as a 403 on send rather than here. */
  blocked: boolean;
  onClose: () => void;
  onToggleBlock: () => Promise<void>;
}

/** The counterpart's profile — the port of ChatRoomView's ProfileModal. */
export function ChatProfileSheet({
  visible, user, blocked, onClose, onToggleBlock,
}: ChatProfileSheetProps) {
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  const confirmBlock = () => {
    const verb = blocked ? 'Unblock' : 'Block';
    Alert.alert(
      `${verb} ${user.name}?`,
      blocked
        ? 'They will be able to message you again.'
        : 'They will no longer be able to message you, and this conversation leaves your inbox.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: verb,
          style: blocked ? 'default' : 'destructive',
          onPress: async () => {
            setBusy(true);
            try { await onToggleBlock(); } finally { setBusy(false); }
          },
        },
      ],
    );
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="👤 Profile">
      <View style={styles.header}>
        <ChatAvatar value={user.avatar} name={user.name} size={64} verified={user.verified} />
        <View style={styles.headerText}>
          <Text variant="heading">{user.name}</Text>
          <Text variant="caption" tone="muted">
            {user.type === 'business' ? '🏪 Business' : '👤 Customer'}
            {user.verified ? ' · ✓ Verified' : ''}
          </Text>
        </View>
      </View>

      {user.bio ? (
        <View style={styles.section}>
          <Text variant="caption" weight="bold" tone="muted">ABOUT</Text>
          <Text variant="bodySm" tone="muted">{user.bio}</Text>
        </View>
      ) : null}

      {user.location ? (
        <View style={styles.inlineRow}>
          <Icon name="map-pin" size={16} color={colors.textMuted} />
          <Text variant="bodySm" tone="muted">{user.location}</Text>
        </View>
      ) : null}

      {user.categories && user.categories.length > 0 ? (
        <View style={styles.section}>
          <Text variant="caption" weight="bold" tone="muted">CATEGORIES</Text>
          <View style={styles.tags}>
            {user.categories.map(id => {
              const cat = CATEGORIES.find(c => c.id === id);
              return (
                <View key={id} style={styles.tag}>
                  <Text variant="caption">{cat ? `${cat.icon} ${cat.name}` : id}</Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {user.contactNumbers && user.contactNumbers.length > 0 ? (
        <View style={styles.section}>
          <Text variant="caption" weight="bold" tone="muted">CONTACT</Text>
          {user.contactNumbers.map(n => (
            <Pressable
              key={n}
              accessibilityRole="button"
              accessibilityLabel={`Call ${n}`}
              onPress={() => { Linking.openURL(`tel:${n}`).catch(() => {}); }}
              style={styles.inlineRow}
            >
              <Icon name="phone" size={16} color={colors.primary} />
              <Text variant="bodySm" tone="primary" weight="semibold">{n}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <Divider style={styles.rule} />

      <Button
        title={blocked ? '✓ Unblock user' : '🚫 Block user'}
        variant={blocked ? 'success' : 'danger'}
        full
        loading={busy}
        onPress={confirmBlock}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  headerText: { flex: 1, minWidth: 0, gap: 2 },
  section: { gap: space[2] },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 36,
  },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  tag: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: space[3],
    paddingVertical: space[1],
  },
  rule: { marginVertical: space[1] },
});

export default ChatProfileSheet;
