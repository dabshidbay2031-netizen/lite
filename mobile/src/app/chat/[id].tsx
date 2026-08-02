/**
 * Conversation.
 *
 * PORT OF: views/ChatRoomView.tsx
 *
 * The delivery pipeline (optimistic bubble → POST → reconcile, or on failure
 * → mark failed + enqueue to messageOutbox) is unchanged from the web app,
 * because it encodes a real fixed bug: a send that silently failed used to
 * leave a bubble that LOOKED delivered, so the customer believed they'd
 * replied and the seller never got it. Realtime INSERT events reconcile
 * against a matching temp bubble rather than appending a duplicate, for the
 * same reason — an echo of our own send must not double the message.
 *
 * FlatList is `inverted` with DESCENDING data, which is the standard RN
 * pattern for a chat thread: it starts scrolled to the newest message for
 * free and new messages arriving at the top of the reversed array appear at
 * the visual bottom, with no manual scrollToEnd.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';

import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { ChatProfileSheet } from '@/components/chat/ChatProfileSheet';
import { MessageBubble } from '@/components/chat/MessageBubble';
import { RouteGuard } from '@/components/RouteGuard';
import { Button, Icon, Screen, Spinner, Text } from '@/ui';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { getSupabase } from '@/lib/supabase';
import { authHeaders } from '@/lib/clientAuth';
import {
  enqueueMessage, dequeueMessage, flushOutbox, outboxFor, onOutboxChange,
} from '@/lib/messageOutbox';
import { isOnline } from '@/lib/compat/net';
import { colors, layout, radius, space } from '@/theme';
import type { ChatUser, Message } from '@/lib/types';

const PAGE = 50;

export default function ChatRoomScreen() {
  return (
    <RouteGuard path="/" requireAuth>
      <ChatRoomBody />
    </RouteGuard>
  );
}

function ChatRoomBody() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const convId = id ?? '';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { toast } = useApp();

  const [otherUser, setOtherUser] = useState<ChatUser | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [msgLoading, setMsgLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  const listRef = useRef<FlatList<Message>>(null);

  /* ── Conversation details ────────────────────────────────────────── */
  useEffect(() => {
    if (!user || !convId) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/conversations/${convId}`, { headers: await authHeaders() });
        const d = await r.json();
        if (!cancelled && d.otherUser) setOtherUser(d.otherUser);
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, [convId, user]);

  /* ── Am I blocking them? ─────────────────────────────────────────── */
  useEffect(() => {
    if (!user || !otherUser) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch('/api/blocks', { headers: await authHeaders() });
        const list = r.ok ? await r.json() : [];
        if (!cancelled && Array.isArray(list)) setBlocked(list.includes(otherUser.id));
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, [user, otherUser]);

  /* ── Messages ─────────────────────────────────────────────────────── */
  const loadMessages = useCallback(async () => {
    if (!convId) return;
    setMsgLoading(true);
    try {
      const res = await fetch(`/api/conversations/${convId}/messages?limit=${PAGE}`, { headers: await authHeaders() });
      const data = await res.json();
      if (Array.isArray(data)) {
        setMessages(data);
        setHasOlder(data.length === PAGE);
      }
    } catch { /* ignore */ }
    setMsgLoading(false);
  }, [convId]);

  const loadOlder = useCallback(async () => {
    if (loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      const oldest = messages[0]?.createdAt;
      const res = await fetch(
        `/api/conversations/${convId}/messages?limit=${PAGE}&before=${encodeURIComponent(oldest)}`,
        { headers: await authHeaders() },
      );
      const data = await res.json();
      if (Array.isArray(data)) {
        setMessages(prev => {
          const seen = new Set(prev.map(m => m.id));
          return [...(data as Message[]).filter(m => !seen.has(m.id)), ...prev];
        });
        setHasOlder(data.length === PAGE);
      }
    } catch { /* leave the button for another try */ }
    finally { setLoadingOlder(false); }
  }, [convId, messages, loadingOlder]);

  useEffect(() => { loadMessages(); }, [loadMessages]);

  /* ── Re-send anything stranded in the outbox ─────────────────────────
     Runs on open, whenever connectivity returns, and when the app comes back
     to the foreground — so a message written while backgrounded on a dead
     connection still arrives instead of sitting there unsent forever. */
  useEffect(() => {
    if (!user || !convId) return;
    const flush = async () => {
      if (!isOnline()) return;
      const sent = await flushOutbox(convId);
      if (sent > 0) { loadMessages(); }
      setPendingCount(outboxFor(convId).length);
    };
    flush();
    const off = onOutboxChange(() => setPendingCount(outboxFor(convId).length));
    const sub = AppState.addEventListener('change', s => { if (s === 'active') flush(); });
    return () => { off(); sub.remove(); };
  }, [convId, user, loadMessages]);

  /* ── Mark as read ─────────────────────────────────────────────────── */
  useEffect(() => {
    if (!user || !convId || messages.length === 0) return;
    (async () => {
      fetch(`/api/conversations/${convId}/messages`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ readerId: user.id }),
      }).catch(() => {});
    })();
  }, [convId, user, messages.length]);

  /* ── Realtime ─────────────────────────────────────────────────────── */
  useEffect(() => {
    if (!convId) return;
    const sb = getSupabase();

    const channel = sb
      .channel(`conv:${convId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` },
        payload => {
          const m = payload.new as Record<string, unknown>;
          const newMsg: Message = {
            id: String(m.id),
            conversationId: String(m.conversation_id),
            senderId: String(m.sender_id),
            content: m.content ? String(m.content) : null,
            imageUrl: m.image_url ? String(m.image_url) : null,
            messageType: (m.message_type as 'text' | 'image') ?? 'text',
            readAt: m.read_at ? String(m.read_at) : null,
            createdAt: String(m.created_at),
          };
          setMessages(prev => {
            if (prev.some(x => x.id === newMsg.id)) return prev;
            // Our own message echoed back over realtime before the POST
            // response resolved — reconcile into the temp bubble rather than
            // appending a duplicate.
            const tempIdx = prev.findIndex(x =>
              x.id.startsWith('temp')
              && x.senderId === newMsg.senderId
              && (x.content ?? '') === (newMsg.content ?? '')
              && (x.imageUrl ?? '') === (newMsg.imageUrl ?? ''),
            );
            if (tempIdx !== -1) {
              const copy = [...prev];
              copy[tempIdx] = newMsg;
              return copy;
            }
            return [...prev, newMsg];
          });
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` },
        payload => {
          const m = payload.new as Record<string, unknown>;
          const id = String(m.id);
          setMessages(prev => prev.map(x => (x.id === id ? { ...x, readAt: m.read_at ? String(m.read_at) : null } : x)));
        },
      )
      .subscribe();

    return () => { sb.removeChannel(channel); };
  }, [convId]);

  /* ── Send ─────────────────────────────────────────────────────────── */
  const deliver = useCallback(
    async (tempId: string, msg: { content: string | null; imageUrl: string | null; messageType: 'text' | 'image' }) => {
      if (!user) return;
      try {
        const res = await fetch(`/api/conversations/${convId}/messages`, {
          method: 'POST',
          headers: await authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ senderId: user.id, ...msg }),
        });
        if (res.ok) {
          const saved = (await res.json()) as Message;
          dequeueMessage(tempId);
          setMessages(prev => prev.map(m => (m.id === tempId ? saved : m)));
          setPendingCount(outboxFor(convId).length);
          return;
        }
        // Refused for a reason retrying won't fix (blocked, not a participant).
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          const body = await res.json().catch(() => ({}));
          dequeueMessage(tempId);
          setMessages(prev => prev.filter(m => m.id !== tempId));
          toast(body?.error || 'That message could not be sent.', 'error');
          return;
        }
        throw new Error('retryable');
      } catch {
        enqueueMessage({
          localId: tempId, conversationId: convId, senderId: user.id,
          content: msg.content, imageUrl: msg.imageUrl, messageType: msg.messageType,
        });
        setMessages(prev => prev.map(m => (m.id === tempId ? { ...m, failed: true } : m)));
        setPendingCount(outboxFor(convId).length);
      }
    },
    [convId, user, toast],
  );

  async function sendText() {
    if (!text.trim() || !user || sending) return;
    const content = text.trim();
    setText('');
    setSending(true);

    const tempId = `temp-${Date.now()}`;
    setMessages(prev => [...prev, {
      id: tempId, conversationId: convId,
      senderId: user.id, content, imageUrl: null,
      messageType: 'text', readAt: null,
      createdAt: new Date().toISOString(),
    }]);

    await deliver(tempId, { content, imageUrl: null, messageType: 'text' });
    setSending(false);
  }

  const retryMessage = useCallback(async (m: Message) => {
    setMessages(prev => prev.map(x => (x.id === m.id ? { ...x, failed: false } : x)));
    await deliver(m.id, { content: m.content, imageUrl: m.imageUrl, messageType: m.messageType });
  }, [deliver]);

  /* ── Send image ───────────────────────────────────────────────────── */
  async function pickAndSendImage() {
    if (!user) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { toast('Photo access is needed to send an image', 'error'); return; }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
      allowsEditing: false,
    });
    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    if (asset.fileSize && asset.fileSize > 10 * 1024 * 1024) {
      toast('Image must be under 10MB', 'error');
      return;
    }

    setUploading(true);
    try {
      const sb = getSupabase();
      const ext = (asset.uri.split('.').pop() ?? 'jpg').split('?')[0];
      const path = `${user.id}/${Date.now()}.${ext}`;

      const response = await fetch(asset.uri);
      const blob = await response.blob();

      const { error: upErr } = await sb.storage.from('chat-images').upload(path, blob, {
        upsert: true,
        contentType: asset.mimeType ?? 'image/jpeg',
      });
      if (upErr) { toast(`Upload failed: ${upErr.message}`, 'error'); setUploading(false); return; }

      const { data: urlData } = sb.storage.from('chat-images').getPublicUrl(path);
      const imageUrl = urlData.publicUrl;

      const tempId = `temp-img-${Date.now()}`;
      setMessages(prev => [...prev, {
        id: tempId, conversationId: convId,
        senderId: user.id, content: null, imageUrl,
        messageType: 'image', readAt: null,
        createdAt: new Date().toISOString(),
      }]);

      await deliver(tempId, { content: null, imageUrl, messageType: 'image' });
    } catch {
      toast('Failed to send image. Please try again.', 'error');
    } finally {
      setUploading(false);
    }
  }

  const toggleBlock = useCallback(async () => {
    if (!otherUser) return;
    try {
      const res = await fetch('/api/blocks', {
        method: blocked ? 'DELETE' : 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ userId: otherUser.id }),
      });
      if (!res.ok) throw new Error();
      setBlocked(!blocked);
      toast(blocked ? 'Unblocked' : 'Blocked', 'success');
      if (!blocked) setShowProfile(false);
    } catch {
      toast('Could not update block status', 'error');
    }
  }, [blocked, otherUser, toast]);

  // Newest-first for the inverted list — see the file header.
  const reversed = useMemo(() => [...messages].reverse(), [messages]);

  if (!user) {
    // RouteGuard already handles this in practice; kept as a defensive floor.
    return (
      <Screen>
        <View style={styles.signedOut}>
          <Text style={styles.signedOutEmoji}>🔐</Text>
          <Text variant="subheading">Sign in to chat</Text>
          <Button title="Sign in" onPress={() => router.push('/auth/login')} />
        </View>
      </Screen>
    );
  }

  return (
    <View style={styles.root}>
      {/* ── Header ─────────────────────────────────────────────────── */}
      <View style={[styles.header, { paddingTop: insets.top + space[2] }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} onPress={() => router.back()}>
          <Icon name="arrow-left" size={22} color={colors.text} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setShowProfile(true)}
          style={styles.headerIdentity}
        >
          <ChatAvatar value={otherUser?.avatar} name={otherUser?.name} size={36} verified={otherUser?.verified} />
          <View style={styles.headerText}>
            <Text variant="subheading" truncate>{otherUser?.name ?? '…'}</Text>
            {blocked ? <Text variant="caption" tone="danger">Blocked</Text> : null}
          </View>
        </Pressable>
      </View>

      {pendingCount > 0 ? (
        <View style={styles.pendingBar}>
          <Text variant="caption" tone="onPrimary">
            {pendingCount} message{pendingCount === 1 ? '' : 's'} waiting to send…
          </Text>
        </View>
      ) : null}

      {/* ── Messages ───────────────────────────────────────────────── */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={insets.top}
      >
        {msgLoading ? (
          <View style={styles.centerFill}><Spinner /></View>
        ) : (
          <FlatList
            ref={listRef}
            data={reversed}
            keyExtractor={m => m.id}
            inverted
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            onEndReachedThreshold={0.3}
            onEndReached={hasOlder ? loadOlder : undefined}
            ListFooterComponent={
              // Bottom of an inverted list = top of the visible thread = older
              // history.
              loadingOlder ? (
                <View style={styles.loadingOlder}><ActivityIndicator size="small" color={colors.primary} /></View>
              ) : null
            }
            renderItem={({ item, index }) => {
              const next = reversed[index + 1]; // chronologically previous message
              const gapMs = next ? new Date(item.createdAt).getTime() - new Date(next.createdAt).getTime() : Infinity;
              const showTime = gapMs > 5 * 60 * 1000;
              return (
                <MessageBubble
                  message={item}
                  isMe={item.senderId === user.id}
                  otherUser={otherUser}
                  showTime={showTime}
                  onPressImage={setLightboxImg}
                  onPressAvatar={() => setShowProfile(true)}
                  onRetry={retryMessage}
                />
              );
            }}
          />
        )}

        {/* ── Composer ─────────────────────────────────────────────── */}
        <View style={[styles.composer, { paddingBottom: insets.bottom + space[2] }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send a photo"
            hitSlop={6}
            disabled={uploading || blocked}
            onPress={pickAndSendImage}
            style={styles.composerIcon}
          >
            {uploading ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Icon name="camera" size={22} color={blocked ? colors.textLight : colors.textMuted} />
            )}
          </Pressable>

          <View style={styles.inputWrap}>
            <TextInput
              value={text}
              onChangeText={setText}
              editable={!blocked}
              placeholder={blocked ? 'You have blocked this user' : 'Message…'}
              multiline
              maxLength={2000}
              placeholderTextColor={colors.textLight}
              style={styles.composerInput}
            />
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={!text.trim() || sending || blocked}
            onPress={sendText}
            style={[styles.sendBtn, (!text.trim() || blocked) && styles.sendBtnOff]}
          >
            <Icon name="send" size={18} color={colors.onPrimary} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <ChatProfileSheet
        visible={showProfile}
        user={otherUser}
        blocked={blocked}
        onClose={() => setShowProfile(false)}
        onToggleBlock={toggleBlock}
      />

      <Modal visible={!!lightboxImg} transparent animationType="fade" onRequestClose={() => setLightboxImg(null)}>
        <Pressable style={styles.lightbox} onPress={() => setLightboxImg(null)}>
          {lightboxImg ? (
            <Image source={{ uri: lightboxImg }} style={styles.lightboxImg} contentFit="contain" />
          ) : null}
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: layout.screenPadding,
    paddingBottom: space[3],
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerIdentity: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], minWidth: 0 },
  headerText: { flex: 1, minWidth: 0 },

  pendingBar: {
    backgroundColor: colors.warning,
    paddingVertical: space[1],
    alignItems: 'center',
  },

  centerFill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: space[3], flexGrow: 1, justifyContent: 'flex-end' },
  loadingOlder: { paddingVertical: space[3], alignItems: 'center' },

  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingTop: space[2],
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  composerIcon: {
    width: layout.touchTarget,
    height: layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputWrap: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.lg,
    justifyContent: 'center',
  },
  composerInput: {
    maxHeight: 100,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    fontSize: 15,
    color: colors.text,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  sendBtnOff: { backgroundColor: colors.border },

  signedOut: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[3] },
  signedOutEmoji: { fontSize: 36 },

  lightbox: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)', alignItems: 'center', justifyContent: 'center' },
  lightboxImg: { width: '100%', height: '100%' },
});
