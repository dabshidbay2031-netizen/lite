/**
 * Notifications.
 *
 * PORT OF: views/NotificationsView.tsx
 *
 * PUSH IS NOT WIRED UP HERE. The web version's opt-in banner drives the Web
 * Push / VAPID flow, which has no meaning in a native app — that needs Expo
 * push tokens and a server route to register them, which does not exist yet.
 * Rather than ship a button that silently does nothing, the banner is replaced
 * with an honest one-line note. See "Known gaps" in mobile/README.md.
 *
 * Everything else carries over: the list is fed by AppContext (already cached,
 * polled and realtime-pinged), mark-all-read is optimistic, and delete hits the
 * same API route.
 */

import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button, EmptyState, Icon, Screen, Text, useBottomSpacing } from '@/ui';
import { AppHeader } from '@/components/AppHeader';
import { useApp } from '@/context/AppContext';
import { colors, layout, radius, space } from '@/theme';
import type { Notification } from '@/lib/types';

export default function NotificationsScreen() {
  const router = useRouter();
  const bottom = useBottomSpacing();
  const { state, markAllRead, clearNotifications, toast } = useApp();
  const { notifications } = state;

  const [deletingId, setDeletingId] = useState<number | null>(null);
  /** Ids removed on this device, hidden immediately while the DELETE settles. */
  const [removed, setRemoved] = useState<Set<number>>(new Set());

  const displayed = notifications.filter(n => !removed.has(n.id));
  const unread = displayed.filter(n => !n.read).length;

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    // Optimistic: the row disappears at once. On failure it comes back, so the
    // user is never left thinking they deleted something that is still there.
    setRemoved(prev => new Set(prev).add(id));
    try {
      const res = await fetch(`/api/notifications/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('delete failed');
    } catch {
      setRemoved(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      toast("Couldn't delete that notification", 'error');
    } finally {
      setDeletingId(null);
    }
  };

  /**
   * Notifications carry a type but no target id in the current schema, so this
   * routes by kind rather than to a specific record — an order alert opens the
   * orders list, a chat alert opens the conversations list. Deep-linking to the
   * exact row needs a server-side field that does not exist yet.
   */
  const openTarget = (n: Notification) => {
    const type = n.type?.toLowerCase() ?? '';
    if (type.includes('order')) router.push('/orders');
    else if (type.includes('message') || type.includes('chat')) router.push('/chat');
  };

  return (
    <Screen>
      <AppHeader
        title="🔔 Notifications"
        subtitle={unread > 0 ? `${unread} unread` : 'All caught up'}
        back={false}
        actions={
          unread > 0 ? (
            <Button title="Mark read" variant="ghost" size="sm" onPress={markAllRead} />
          ) : null
        }
      />

      <FlatList
        data={displayed}
        keyExtractor={n => String(n.id)}
        contentContainerStyle={[styles.list, { paddingBottom: bottom }]}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <Text variant="caption" tone="light" style={styles.pushNote}>
            📲 Push notifications aren&apos;t available in this build yet — open
            the app to see new alerts.
          </Text>
        }
        ListEmptyComponent={
          <EmptyState
            emoji="🔔"
            title="No notifications"
            message="Order updates and messages will show up here."
          />
        }
        ListFooterComponent={
          displayed.length > 0 ? (
            <Button
              title="Clear all"
              variant="ghost"
              size="sm"
              onPress={() => {
                clearNotifications();
                setRemoved(new Set(notifications.map(n => n.id)));
              }}
              style={styles.clearAll}
            />
          ) : null
        }
        renderItem={({ item: n }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => openTarget(n)}
            style={({ pressed }) => [
              styles.item,
              !n.read && styles.itemUnread,
              pressed && { opacity: 0.9 },
            ]}
          >
            <Text style={styles.icon}>{n.icon}</Text>

            <View style={styles.body}>
              <Text variant="subheading" numberOfLines={1}>{n.title}</Text>
              <Text variant="bodySm" tone="muted" numberOfLines={3}>{n.message}</Text>
              <Text variant="caption" tone="light">{n.time}</Text>
            </View>

            {!n.read ? <View style={styles.dot} /> : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Delete ${n.title}`}
              hitSlop={8}
              disabled={deletingId === n.id}
              onPress={() => handleDelete(n.id)}
              style={styles.delete}
            >
              <Icon name="close" size={16} color={colors.textLight} />
            </Pressable>
          </Pressable>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { padding: layout.screenPadding, gap: space[2] },
  pushNote: { marginBottom: space[2] },

  item: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[3],
    padding: space[3],
    backgroundColor: colors.surface,
    borderRadius: radius.md,
  },
  itemUnread: {
    backgroundColor: colors.primaryLight,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
  },
  icon: { fontSize: 22, marginTop: 2 },
  body: { flex: 1, gap: 2, minWidth: 0 },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
    marginTop: space[1],
  },
  delete: { padding: space[1] },

  clearAll: { marginTop: space[4] },
});
