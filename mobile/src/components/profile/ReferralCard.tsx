/**
 * Referral card — port of the ReferralCard in views/ProfileView.tsx.
 * `Share.share` opens the OS share sheet directly; there is no clipboard
 * fallback to build because every platform RN targets has a share sheet.
 */

import React, { useEffect, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';

import { Button, Card, Text } from '@/ui';
import { authHeaders } from '@/lib/clientAuth';
import { API_BASE } from '@/lib/env';
import { colors, radius, space } from '@/theme';

export function ReferralCard({ userId }: { userId: string }) {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/referrals?userId=${userId}`, { headers: await authHeaders() });
        const d = await r.json();
        if (!cancelled && d.code) setCode(d.code);
      } catch { /* ignore */ } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [userId]);

  if (loading || !code) return null;

  const link = `${API_BASE}/auth/signup?ref=${code}`;

  const share = () => {
    Share.share({
      title: 'Hamar Mall',
      message: `Shop with me on Hamar Mall — use my code ${code} to get $5 off! ${link}`,
    }).catch(() => {});
  };

  return (
    <Card style={styles.card}>
      <View style={styles.top}>
        <Text style={styles.icon}>🎁</Text>
        <View style={styles.topText}>
          <Text variant="subheading">Invite friends, earn $5</Text>
          <Text variant="caption" tone="muted">Both of you get $5 credit when they sign up</Text>
        </View>
      </View>
      <View style={styles.codeRow}>
        <Text variant="heading" tone="primary" style={styles.code}>{code}</Text>
        <Button title="Share" size="sm" onPress={share} />
      </View>
      <Text variant="caption" tone="light" numberOfLines={1}>{link}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[3] },
  top: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  icon: { fontSize: 32 },
  topText: { flex: 1 },
  codeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] },
  code: {
    letterSpacing: 2,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    borderRadius: radius.sm,
  },
});

export default ReferralCard;
