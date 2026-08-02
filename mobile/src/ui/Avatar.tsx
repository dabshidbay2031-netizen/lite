import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Text } from './Text';
import { Icon } from './Icon';
import { colors, radius } from '@/theme';

export interface AvatarProps {
  /** A photo URL. Falls back to `emoji`, then to initials, then to a glyph. */
  uri?: string | null;
  /** The app stores a single emoji as the default avatar (see UserProfile). */
  emoji?: string | null;
  /** Used to derive initials and a stable background colour. */
  name?: string | null;
  size?: number;
  /** Shows a small ✓ overlay for verified stores and users. */
  verified?: boolean;
  /** Square with rounded corners, for stores; circular for people. */
  shape?: 'circle' | 'rounded';
}

/**
 * A person's or store's picture, with a four-step fallback chain: photo →
 * emoji → initials → generic glyph. Profiles in this app very often have no
 * photo, so the fallback is the common case, not the edge case — it has to look
 * deliberate rather than broken.
 */
export function Avatar({
  uri,
  emoji,
  name,
  size = 44,
  verified,
  shape = 'circle',
}: AvatarProps) {
  const [failed, setFailed] = useState(false);

  const box = {
    width: size,
    height: size,
    borderRadius: shape === 'circle' ? size / 2 : radius.sm,
  };

  const initials = (name ?? '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0])
    .join('')
    .toUpperCase();

  return (
    <View style={[styles.wrap, box, { backgroundColor: tint(name ?? emoji ?? '') }]}>
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={[StyleSheet.absoluteFill, { borderRadius: box.borderRadius }]}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={120}
          onError={() => setFailed(true)}
        />
      ) : emoji ? (
        <Text style={{ fontSize: size * 0.5 }}>{emoji}</Text>
      ) : initials ? (
        <Text weight="bold" tone="onPrimary" style={{ fontSize: size * 0.36 }}>
          {initials}
        </Text>
      ) : (
        <Icon name="user" size={size * 0.5} color={colors.onPrimary} />
      )}

      {verified ? (
        <View style={[styles.check, { width: size * 0.36, height: size * 0.36, borderRadius: size * 0.18 }]}>
          <Icon name="check" size={size * 0.22} color={colors.onPrimary} strokeWidth={3.5} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * A stable colour per name, so the same store always gets the same tile. A hash
 * beats random: users recognise "the teal one" in a list long before they read
 * the label.
 */
const PALETTE = ['#4F46E5', '#0EA5E9', '#10B981', '#F97316', '#8B5CF6', '#EC4899', '#14B8A6'];
function tint(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  check: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
});

export default Avatar;
