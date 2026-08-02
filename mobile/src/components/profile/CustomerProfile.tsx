/**
 * Customer profile — the `accountType === 'user'` branch of views/ProfileView.tsx.
 */

import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Avatar, Button, Card, Icon, Input, Text } from '@/ui';
import { OptionField } from '@/components/account/OptionField';
import { pickAndUploadImage } from '@/components/profile/imageUpload';
import { ReferralCard } from '@/components/profile/ReferralCard';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { GENDERS, birthYearOptions, type Gender } from '@/lib/demographics';
import { colors, layout, radius, space } from '@/theme';

export function CustomerProfile() {
  const router = useRouter();
  const { user, currentProfile, updateProfile } = useAuth();
  const { state, cartCount, toast } = useApp();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState<Gender>('');
  const [birthYear, setBirthYear] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!currentProfile) return;
    setFullName(currentProfile.fullName ?? '');
    setPhone(currentProfile.phone ?? '');
    setGender((currentProfile.gender as Gender) ?? '');
    setBirthYear(currentProfile.birthYear ? String(currentProfile.birthYear) : '');
    setAvatarUrl(currentProfile.avatarUrl ?? '');
    setBio(currentProfile.bio ?? '');
  }, [currentProfile]);

  const genderOptions = GENDERS.map(g => ({ value: g.value, label: g.label }));
  const yearOptions = [
    { value: '', label: 'Prefer not to say' },
    ...birthYearOptions().map(y => ({ value: String(y), label: String(y) })),
  ];

  const handlePhoto = async () => {
    setUploading(true);
    const result = await pickAndUploadImage(`avatars/${user?.id ?? 'anon'}`);
    setUploading(false);
    if (result.ok) setAvatarUrl(result.url);
    else if (result.reason !== 'cancelled') toast(result.message, 'error');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateProfile({
        fullName: fullName.trim(),
        phone: phone.trim(),
        avatarUrl: avatarUrl.trim() || null,
        bio: bio.trim(),
        gender,
        birthYear: birthYear ? Number(birthYear) : null,
      });
      toast('Profile saved ✓', 'success');
    } catch {
      toast('Could not save profile. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!user) return null;

  return (
    <View style={styles.body}>
      <View style={styles.photoRow}>
        <Pressable onPress={handlePhoto} disabled={uploading} style={styles.photoWrap}>
          <Avatar uri={avatarUrl || null} name={currentProfile?.fullName} size={88} />
          <View style={styles.photoBadge}>
            <Icon name="camera" size={14} color={colors.onPrimary} />
          </View>
        </Pressable>
        <Text variant="heading" align="center">
          {currentProfile?.fullName || 'Your name'}
          {currentProfile?.verified ? '  ✓' : ''}
        </Text>
        <Text variant="bodySm" tone="muted">{user.phoneNumber ?? user.email ?? ''}</Text>
      </View>

      <View style={styles.statsRow}>
        <StatChip label="Wishlist" value={String(state.wishlist.length)} onPress={() => router.push('/wishlist')} />
        <StatChip label="In cart" value={String(cartCount())} />
        <StatChip label="Orders" value="📋" onPress={() => router.push('/orders')} />
        <StatChip label="Shop" value="🛍️" onPress={() => router.push('/')} />
      </View>

      <Card style={styles.form}>
        <Button
          title={uploading ? 'Uploading…' : 'Change photo'}
          variant="secondary" size="sm" loading={uploading} onPress={handlePhoto}
        />
        <Input label="Full name" placeholder="Your full name" value={fullName} onChangeText={setFullName} />
        <Input label="Phone number" placeholder="+252 XX XXX XXXX" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />

        <View style={styles.row2}>
          <View style={styles.col}>
            <OptionField label="Gender" value={gender} options={genderOptions} onChange={setGender} placeholder="Prefer not to say" />
          </View>
          <View style={styles.col}>
            <OptionField label="Year of birth" value={birthYear} options={yearOptions} onChange={setBirthYear} placeholder="Prefer not to say" />
          </View>
        </View>

        <Input
          label="Bio"
          placeholder="Tell us a bit about yourself…"
          value={bio}
          onChangeText={t => setBio(t.slice(0, 300))}
          multiline
          hint={`${bio.length}/300`}
        />

        <Button title="Save profile" full size="lg" loading={saving} onPress={handleSave} />
      </Card>

      <Pressable onPress={() => router.push('/orders')} style={styles.linkCard}>
        <Text style={styles.linkEmoji}>📋</Text>
        <View style={styles.linkText}>
          <Text variant="subheading">Order history</Text>
          <Text variant="caption" tone="muted">View all your past orders</Text>
        </View>
        <Icon name="chevron-right" size={18} color={colors.textLight} />
      </Pressable>

      <ReferralCard userId={user.id} />
    </View>
  );
}

function StatChip({ label, value, onPress }: { label: string; value: string; onPress?: () => void }) {
  const Wrap = onPress ? Pressable : View;
  return (
    <Wrap onPress={onPress} style={styles.statChip}>
      <Text variant="subheading">{value}</Text>
      <Text variant="caption" tone="muted">{label}</Text>
    </Wrap>
  );
}

const styles = StyleSheet.create({
  body: { padding: layout.screenPadding, gap: space[4], paddingBottom: space[10] },

  photoRow: { alignItems: 'center', gap: space[1] },
  photoWrap: { marginBottom: space[2] },
  photoBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },

  statsRow: { flexDirection: 'row', gap: space[2] },
  statChip: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: space[3],
    backgroundColor: colors.surface,
    borderRadius: radius.md,
  },

  form: { gap: space[3] },
  row2: { flexDirection: 'row', gap: space[3] },
  col: { flex: 1 },

  linkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    padding: space[4],
    backgroundColor: colors.surface,
    borderRadius: radius.md,
  },
  linkEmoji: { fontSize: 24 },
  linkText: { flex: 1 },
});

export default CustomerProfile;
