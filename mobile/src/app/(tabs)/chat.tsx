/**
 * Chat — the conversation inbox.
 *
 * PORT OF: views/ChatListView.tsx
 *
 * Threads belong to the store OWNER's account, so a cashier with the 'chat'
 * privilege works the same inbox on the owner's behalf — hence useStoreActor
 * rather than useAuth, and no RouteGuard (a cashier has no Supabase user and
 * would be bounced by `requireAuth`).
 */

import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { AppHeader } from '@/components/AppHeader';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { authHeaders } from '@/lib/clientAuth';
import { useAuth } from '@/context/AuthContext';
import { useStoreActor } from '@/lib/useStoreActor';
import { useRealtimePing } from '@/lib/useRealtimePing';
import type { ChatUser, Message } from '@/lib/types';
import {
  Badge, Divider, EmptyState, ErrorState, Screen, Skeleton, Text, useBottomSpacing,
} from '@/ui';
import { colors, radius, space } from '@/theme';

interface ConvItem {
  id:           string;
  otherUserId:  string;
  otherUser?:   ChatUser;
  lastMessage?: Pick<Message, 'content' | 'imageUrl' | 'messageType' | 'senderId' | 'createdAt'> | null;
  unreadCount:  number;
  updatedAt:    string;
}

function timeAgo(iso: string): string {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Never preview a raw storage URL — a photo message reads as "📷 Photo". */
function lastMsgPreview(msg: ConvItem['lastMessage'], myId: string): string {
  if (!msg) return 'Start a conversation…';
  const prefix = msg.senderId === myId ? 'You: ' : '';
  if (msg.messageType === 'image' || msg.imageUrl) return `${prefix}📷 Photo`;
  const content = msg.content ?? '';
  if (/^https?:\/\/\S+$/i.test(content.trim()) && content.includes('/storage/v1/object/')) {
    return `${prefix}📷 Photo`;
  }
  return `${prefix}${content}`;
}

export default function ChatListScreen() {
  const router = useRouter();
  const { loading } = useAuth();
  const actor = useStoreActor();

  const chatUserId = actor.ownerUserId;
  const staffBlocked = actor.isStaff && !actor.can('chat');

  const [convs, setConvs] = useState<ConvItem[]>([]);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const bottom = useBottomSpacing();

  const load = useCallback(async () => {
    if (!chatUserId || staffBlocked) { setBusy(false); return; }
    try {
      // The inbox is private, so the API needs the caller's credentials —
      // a JWT for an owner, the cashier token for staff.
      const res = await fetch(`/api/conversations?userId=${chatUserId}`, {
        headers: await authHeaders(),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error('bad payload');
      // The counterpart's profile rides along in this one response; fetching it
      // per thread turned a 100-thread inbox into 300+ requests.
      setConvs(data as ConvItem[]);
      setFailed(false);
    } catch {
      // Keep whatever is already on screen — a blank inbox after a blip reads
      // as "all my conversations are gone".
      setFailed(true);
    }
    setBusy(false);
  }, [chatUserId, staffBlocked]);

  React.useEffect(() => { setBusy(true); load(); }, [load]);

  /* An incoming message pings this user's topic, so the list re-sorts and
     unread counts update without waiting for a poll. */
  useRealtimePing([chatUserId ? `user:${chatUserId}` : null], load);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  /* ── Staff without the chat grant ─────────────────────────────── */
  if (staffBlocked) {
    return (
      <Screen>
        <AppHeader title="Messages" back={false} />
        <EmptyState
          emoji="🔒"
          title="Chat isn't part of your role"
          message="Ask the store owner to grant you the Chat permission."
        />
      </Screen>
    );
  }

  /* ── Nobody signed in (no owner session and no staff session) ─── */
  if (!loading && !actor.loading && !chatUserId) {
    return (
      <Screen>
        <AppHeader title="Messages" back={false} />
        <EmptyState
          emoji="💬"
          title="Sign in to chat"
          message="You need an account to send messages."
          actionLabel="Sign In"
          onAction={() => router.push('/auth/login')}
        />
      </Screen>
    );
  }

  const totalUnread = convs.reduce((n, c) => n + c.unreadCount, 0);

  return (
    <Screen>
      <AppHeader
        title="💬 Messages"
        back={false}
        subtitle={totalUnread > 0 ? `${totalUnread} unread` : 'Your conversations'}
      />

      {busy ? (
        <View style={styles.skeletons}>
          {[0, 1, 2, 3].map(i => (
            <View key={i} style={styles.row}>
              <Skeleton width={48} height={48} radius={24} />
              <View style={styles.skeletonText}>
                <Skeleton width="55%" height={14} />
                <Skeleton width="75%" height={12} />
              </View>
            </View>
          ))}
        </View>
      ) : failed && convs.length === 0 ? (
        <ErrorState
          title="Couldn't load your messages"
          message="Check your connection and try again."
          onRetry={() => { setBusy(true); load(); }}
        />
      ) : (
        <FlatList
          data={convs}
          keyExtractor={c => c.id}
          contentContainerStyle={{ paddingBottom: bottom, flexGrow: 1 }}
          ItemSeparatorComponent={() => <Divider style={styles.separator} />}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />
          }
          ListEmptyComponent={
            <EmptyState
              emoji="💬"
              title="No conversations yet"
              message="Open a store's page and tap Message to start chatting."
              actionLabel="Browse Suppliers"
              onAction={() => router.push('/suppliers')}
            />
          }
          renderItem={({ item }) => (
            <ConversationRow
              conv={item}
              myId={chatUserId ?? ''}
              onPress={() => router.push(`/chat/${item.id}`)}
            />
          )}
        />
      )}
    </Screen>
  );
}

function ConversationRow({
  conv, myId, onPress,
}: {
  conv: ConvItem;
  myId: string;
  onPress: () => void;
}) {
  const ou = conv.otherUser;
  const unread = conv.unreadCount > 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Chat with ${ou?.name ?? 'Unknown'}${unread ? `, ${conv.unreadCount} unread` : ''}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <ChatAvatar value={ou?.avatar} name={ou?.name} size={48} verified={ou?.verified} />

      <View style={styles.info}>
        <View style={styles.nameRow}>
          <Text variant="subheading" truncate style={styles.name}>
            {ou?.name ?? 'Unknown'}
          </Text>
          {ou?.type === 'business' ? (
            <View style={styles.typeTag}>
              <Text variant="caption" weight="semibold" tone="primary" style={styles.typeTagText}>
                Business
              </Text>
            </View>
          ) : null}
          <Text variant="caption" tone="light">{timeAgo(conv.updatedAt)}</Text>
        </View>

        <Text
          variant="bodySm"
          tone={unread ? 'default' : 'muted'}
          weight={unread ? 'semibold' : 'regular'}
          truncate
        >
          {lastMsgPreview(conv.lastMessage, myId)}
        </Text>
      </View>

      {unread ? <Badge count={conv.unreadCount} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  skeletons: { padding: space[4], gap: space[4] },
  skeletonText: { flex: 1, gap: space[2] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    backgroundColor: colors.surface,
  },
  rowPressed: { backgroundColor: colors.surfaceAlt },
  separator: { marginLeft: space[4] + 48 + space[3] },
  info: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  name: { flexShrink: 1 },
  typeTag: {
    backgroundColor: colors.primaryLight,
    borderRadius: radius.pill,
    paddingHorizontal: space[2],
    paddingVertical: 1,
  },
  typeTagText: { fontSize: 10, lineHeight: 15 },
});
