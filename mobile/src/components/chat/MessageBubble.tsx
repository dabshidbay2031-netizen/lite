import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { ChatAvatar } from '@/components/chat/ChatAvatar';
import type { ChatUser, Message } from '@/lib/types';
import { Text } from '@/ui';
import { colors, radius, space } from '@/theme';

/**
 * A text message whose entire body is an image URL should render as the photo,
 * not as a raw link — covers uploads saved before `message_type` existed.
 */
export function contentAsImageUrl(content: string | null): string | null {
  const s = (content ?? '').trim();
  if (!/^https?:\/\/\S+$/i.test(s)) return null;
  if (/\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(s)) return s;
  if (s.includes('/storage/v1/object/')) return s;
  return null;
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export interface MessageBubbleProps {
  message: Message;
  isMe: boolean;
  /** Shown beside an incoming bubble; tapping it opens the profile sheet. */
  otherUser: ChatUser | null;
  /** Render a time divider above this bubble (a gap of >5 min in the thread). */
  showTime: boolean;
  onPressImage: (url: string) => void;
  onPressAvatar: () => void;
  onRetry: (m: Message) => void;
}

export function MessageBubble({
  message, isMe, otherUser, showTime, onPressImage, onPressAvatar, onRetry,
}: MessageBubbleProps) {
  const img = message.imageUrl ?? contentAsImageUrl(message.content);
  const pending = message.id.startsWith('temp');

  return (
    <View>
      {showTime ? (
        <Text variant="caption" tone="light" align="center" style={styles.divider}>
          {formatTime(message.createdAt)}
        </Text>
      ) : null}

      <View style={[styles.row, isMe ? styles.rowMe : styles.rowThem]}>
        {!isMe ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View profile"
            hitSlop={6}
            onPress={onPressAvatar}
          >
            <ChatAvatar value={otherUser?.avatar} name={otherUser?.name} size={28} />
          </Pressable>
        ) : null}

        <View style={styles.stack}>
          <View style={[styles.bubble, isMe ? styles.bubbleMe : styles.bubbleThem]}>
            {img ? (
              <Pressable
                accessibilityRole="imagebutton"
                accessibilityLabel="View image"
                onPress={() => onPressImage(img)}
              >
                <Image
                  source={{ uri: img }}
                  style={styles.image}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  transition={150}
                />
              </Pressable>
            ) : (
              <Text variant="body" tone={isMe ? 'onPrimary' : 'default'}>
                {message.content}
              </Text>
            )}

            <Text
              variant="caption"
              tone={isMe ? 'onPrimary' : 'light'}
              align="right"
              style={[styles.meta, isMe && styles.metaMe]}
            >
              {formatTime(message.createdAt)}
              {/* A failed send must never wear a ✓ — that is exactly what made a
                  customer believe they had replied when they had not. */}
              {isMe && message.failed ? ' ⚠' : ''}
              {isMe && !message.failed && message.readAt ? ' ✓✓' : ''}
              {isMe && !message.failed && !message.readAt && pending ? ' ○' : ''}
              {isMe && !message.failed && !message.readAt && !pending ? ' ✓' : ''}
            </Text>
          </View>

          {isMe && message.failed ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry sending this message"
              hitSlop={8}
              onPress={() => onRetry(message)}
            >
              <Text variant="caption" tone="danger" weight="bold" align="right">
                Not delivered · Tap to retry
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  divider: { marginTop: space[4], marginBottom: space[2] },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space[2],
    marginBottom: space[2],
  },
  rowMe: { justifyContent: 'flex-end' },
  rowThem: { justifyContent: 'flex-start' },
  // Caps a bubble at ~78% of the row so long messages wrap rather than run the
  // full width, which is unreadable on a 5-inch screen.
  stack: { maxWidth: '78%', gap: 2 },
  bubble: {
    borderRadius: radius.md,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    gap: 2,
  },
  bubbleMe: { backgroundColor: colors.primary, borderBottomRightRadius: radius.sm },
  bubbleThem: {
    backgroundColor: colors.surface,
    borderBottomLeftRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  image: { width: 200, height: 200, borderRadius: radius.sm },
  meta: { fontSize: 10, lineHeight: 14 },
  // White at full strength competes with the message itself.
  metaMe: { opacity: 0.75 },
});

export default MessageBubble;
