/**
 * Store profile — the business/supplier branches of views/ProfileView.tsx,
 * unified into one component (the web app renders `supplier` as a completely
 * separate 973-line dashboard; here the two share this store-settings screen
 * and both link out to /inventory and /my-dashboard for catalog and revenue,
 * which are dedicated screens on mobile that don't exist as tabs on the web).
 *
 * The web view's "Store" tab (browse/search/scan your own products) and
 * "Reports" tab are deliberately NOT reproduced here — they would duplicate
 * /inventory and /my-dashboard, which already do those jobs as full screens
 * rather than a tab squeezed under a hero card.
 */

import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import * as Linking from 'expo-linking';

import { Avatar, Button, Card, Icon, Input, Text } from '@/ui';
import { AuthNote } from '@/components/account/AuthLayout';
import { pickAndUploadImage } from '@/components/profile/imageUpload';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { authHeaders } from '@/lib/clientAuth';
import { RESERVED_SLUGS, isValidSlug, slugify, storePath } from '@/lib/slug';
import { mapsDirectionsUrl } from '@/lib/maps';
import { colors, layout, radius, space } from '@/theme';

type SlugStatus = 'idle' | 'checking' | 'free' | 'taken' | 'reserved';

const BIZ_ICONS = ['🏭', '🏪', '🏬', '🛒', '🏥', '💊', '👗', '🔧', '🚗', '🍎', '🍕', '📚', '💻', '🌿', '💄', '🏗️'];

interface VerifRequest {
  id: number;
  status: string;
  message: string | null;
  createdAt: string;
}

export function StoreProfile() {
  const router = useRouter();
  const {
    user, currentSupplier, accountType, actingStore, setActingStore, refreshAccount,
  } = useAuth();
  const { toast } = useApp();

  const [name, setName] = useState('');
  const [icon, setIcon] = useState('🏪');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [deliveryDays, setDeliveryDays] = useState('');
  const [location, setLocationText] = useState('');
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [locating, setLocating] = useState(false);
  const [slug, setSlug] = useState('');
  const [slugStatus, setSlugStatus] = useState<SlugStatus>('idle');
  const [slugError, setSlugError] = useState('');
  const [bio, setBio] = useState('');
  const [contacts, setContacts] = useState<string[]>(['']);
  const [hideStock, setHideStock] = useState(false);
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [saving, setSaving] = useState(false);

  const [verifRequest, setVerifRequest] = useState<VerifRequest | null>(null);
  const [requestingVerif, setRequestingVerif] = useState(false);

  useEffect(() => {
    if (!currentSupplier) return;
    setName(currentSupplier.name ?? '');
    setIcon(currentSupplier.icon || '🏪');
    setDeliveryDays(currentSupplier.deliveryDays ?? '');
    setLocationText(currentSupplier.location ?? '');
    setLat(currentSupplier.latitude ?? null);
    setLng(currentSupplier.longitude ?? null);
    setSlug(currentSupplier.slug ?? '');
    setBio(currentSupplier.bio ?? '');
    const nums = currentSupplier.contactNumbers ?? [];
    setContacts(nums.length > 0 ? nums : ['']);
    setHideStock(!!currentSupplier.hideStock);
    setOnlineOnly(!!currentSupplier.onlineOnly);
  }, [currentSupplier]);

  // Live slug-availability check — debounced, skips the store's own current slug.
  useEffect(() => {
    const s = slug.trim();
    if (!s || s === (currentSupplier?.slug ?? '')) { setSlugStatus('idle'); return; }
    if (RESERVED_SLUGS.has(s)) { setSlugStatus('reserved'); return; }
    if (s.length < 3 || !isValidSlug(s)) { setSlugStatus('idle'); return; }
    setSlugStatus('checking');
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/suppliers?slug=${encodeURIComponent(s)}`, { signal: ctrl.signal });
        if (res.status === 404) { setSlugStatus('free'); return; }
        const d = await res.json().catch(() => null);
        setSlugStatus(d?.id === currentSupplier?.id ? 'free' : 'taken');
      } catch { setSlugStatus('idle'); }
    }, 400);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [slug, currentSupplier]);

  if (!currentSupplier) return null;

  const addContact = () => { if (contacts.length < 4) setContacts(c => [...c, '']); };
  const updateContact = (i: number, v: string) => setContacts(c => c.map((x, j) => (j === i ? v : x)));
  const removeContact = (i: number) => setContacts(c => (c.length > 1 ? c.filter((_, j) => j !== i) : ['']));

  const handleLogo = async () => {
    setUploadingLogo(true);
    const result = await pickAndUploadImage(`stores/${currentSupplier.id}`);
    setUploadingLogo(false);
    if (result.ok) setIcon(result.url);
    else if (result.reason !== 'cancelled') toast(result.message, 'error');
  };

  const saveCoords = async (la: number | null, ln: number | null) => {
    try {
      const res = await fetch(`/api/suppliers/${currentSupplier.id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ latitude: la, longitude: ln }),
      });
      if (!res.ok) { toast('Got your location but could not save it — try again', 'error'); return; }
      toast(la == null ? 'Map pin removed' : '📍 Location saved', la == null ? 'default' : 'success');
      await refreshAccount().catch(() => {});
    } catch {
      toast('Network error — location not saved', 'error');
    }
  };

  const detectLocation = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        toast('Location permission is needed to detect your store.', 'error');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setLat(pos.coords.latitude);
      setLng(pos.coords.longitude);
      await saveCoords(pos.coords.latitude, pos.coords.longitude);
    } catch {
      toast('Could not get location. Try again.', 'error');
    } finally {
      setLocating(false);
    }
  };

  const copyToClipboard = async (value: string, message: string) => {
    await Clipboard.setStringAsync(value);
    toast(message, 'success');
  };

  const handleSave = async () => {
    const cleanSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (slug.trim() && (cleanSlug.length < 3 || cleanSlug.length > 30)) {
      setSlugError('Link must be 3–30 characters (letters, numbers, hyphens)');
      return;
    }
    if (cleanSlug && !isValidSlug(cleanSlug)) {
      setSlugError('That link is reserved — pick a different one');
      return;
    }
    if (slugStatus === 'taken') {
      setSlugError('That link is already taken by another store');
      return;
    }
    setSlugError('');
    setSaving(true);
    try {
      const res = await fetch(`/api/suppliers/${currentSupplier.id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          bio: bio.trim(),
          contactNumbers: contacts.map(c => c.trim()).filter(Boolean),
          name: name.trim(),
          icon,
          location: location.trim(),
          latitude: lat,
          longitude: lng,
          slug: cleanSlug || null,
          hideStock,
          onlineOnly,
          deliveryDays: deliveryDays.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        if (res.status === 409 || (res.status === 400 && /link|slug/i.test(err?.error ?? ''))) {
          setSlugError(err?.error ?? 'That store link is not available');
        }
        toast(err?.error ?? 'Could not save profile', 'error');
        return;
      }
      toast('Store profile saved ✓', 'success');
      await refreshAccount();
    } catch {
      toast('Network error — profile not saved', 'error');
    } finally {
      setSaving(false);
    }
  };

  const requestVerification = async () => {
    setRequestingVerif(true);
    try {
      const res = await fetch('/api/verification-requests', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ supplierId: currentSupplier.id }),
      });
      if (res.ok) {
        setVerifRequest(await res.json());
        toast('Verification request sent ✓', 'success');
      } else {
        toast('Failed to send request', 'error');
      }
    } finally {
      setRequestingVerif(false);
    }
  };

  const submitStoreForReview = async () => {
    try {
      const res = await fetch(`/api/suppliers/${currentSupplier.id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ approvalStatus: 'pending' }),
      });
      if (!res.ok) throw new Error();
      toast('Submitted for review ✓', 'success');
      await refreshAccount();
    } catch {
      toast('Could not submit for review', 'error');
    }
  };

  const label = accountType === 'supplier' ? 'Supplier' : 'Business';

  return (
    <View style={styles.body}>
      {actingStore ? (
        <View style={styles.actingBanner}>
          <Text style={{ fontSize: 18 }}>🧑‍💼</Text>
          <Text variant="bodySm" style={styles.actingText}>
            Setting up <Text variant="bodySm" weight="bold">{actingStore.name}</Text> as its field agent. Add its
            profile &amp; products, then submit for review.
          </Text>
          <Button title="Submit" size="sm" onPress={submitStoreForReview} />
          <Button title="Exit" variant="ghost" size="sm" onPress={() => setActingStore(null)} />
        </View>
      ) : null}

      {/* ── Hero ─────────────────────────────────────────────────── */}
      <Card style={styles.hero}>
        <View style={styles.heroTop}>
          <Avatar emoji={/^https?:\/\//.test(icon) ? undefined : icon} uri={/^https?:\/\//.test(icon) ? icon : undefined} name={name} size={56} shape="rounded" verified={currentSupplier.verified} />
          <View style={styles.heroText}>
            <Text variant="heading" numberOfLines={1}>{currentSupplier.name || `Your ${label}`}</Text>
            <Text variant="caption" tone="muted">{user?.phoneNumber ?? user?.email ?? ''}</Text>
            {currentSupplier.location ? (
              <Text variant="caption" tone="muted" numberOfLines={1}>📍 {currentSupplier.location}</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.statsRow}>
          <Stat value={currentSupplier.rating?.toFixed(1) ?? '–'} label="⭐ Rating" />
          <Stat value={String(currentSupplier.reviews ?? 0)} label="Reviews" />
          <Stat value="👁️" label="View store" onPress={() => Linking.openURL(`https://hamarmall.com${storePath(currentSupplier)}`)} />
        </View>

        <View style={styles.quickLinks}>
          <Button title="📦 Inventory" variant="secondary" size="sm" onPress={() => router.push('/inventory')} style={styles.quickLink} />
          <Button title="📊 Dashboard" variant="secondary" size="sm" onPress={() => router.push('/my-dashboard')} style={styles.quickLink} />
          <Button title="💳 Billing" variant="secondary" size="sm" onPress={() => router.push('/billing')} style={styles.quickLink} />
        </View>
      </Card>

      {/* ── Store settings ───────────────────────────────────────── */}
      <Card style={styles.form}>
        <Text variant="subheading">⚙️ Store settings</Text>

        <View style={styles.logoRow}>
          <Avatar emoji={/^https?:\/\//.test(icon) ? undefined : icon} uri={/^https?:\/\//.test(icon) ? icon : undefined} size={56} shape="rounded" />
          <View style={styles.logoText}>
            <Text variant="caption" tone="muted">Upload your logo, or pick an emoji below.</Text>
            <Button title={uploadingLogo ? 'Uploading…' : 'Upload logo'} variant="secondary" size="sm" loading={uploadingLogo} onPress={handleLogo} />
          </View>
        </View>
        <View style={styles.emojiRow}>
          {BIZ_ICONS.map(em => (
            <Pressable key={em} onPress={() => setIcon(em)} style={[styles.emojiOpt, icon === em && styles.emojiOptSelected]}>
              <Text style={styles.emoji}>{em}</Text>
            </Pressable>
          ))}
        </View>

        <Input label={`${label} name`} value={name} onChangeText={setName} placeholder={`Your ${label.toLowerCase()} name`} />
        <Input label="Delivery time" value={deliveryDays} onChangeText={setDeliveryDays} placeholder="e.g. 2-4 days, same day" />

        <View>
          <Input label="Location" value={location} onChangeText={setLocationText} placeholder="City, Country" />
          <Button
            title={locating ? 'Detecting…' : '📍 Detect my location'}
            variant="outline" full loading={locating} onPress={detectLocation}
            style={styles.detectBtn}
          />
          {lat != null && lng != null ? (
            <View style={styles.locBox}>
              <View style={styles.locRow}>
                <Text variant="bodySm" weight="bold" tone="success">✓ Saved: {lat.toFixed(5)}, {lng.toFixed(5)}</Text>
                <Pressable onPress={() => { setLat(null); setLng(null); saveCoords(null, null); }}>
                  <Text variant="caption" tone="muted">clear</Text>
                </Pressable>
              </View>
              <View style={styles.locActions}>
                <Button title="🧭 Directions" variant="outline" size="sm" onPress={() => Linking.openURL(mapsDirectionsUrl(lat, lng))} />
                <Button title="📋 Copy link" variant="ghost" size="sm" onPress={() => copyToClipboard(mapsDirectionsUrl(lat, lng), 'Directions link copied ✓')} />
              </View>
            </View>
          ) : (
            <Text variant="caption" tone="muted" style={styles.locHint}>
              Tap once while at your store — it asks for permission, then auto-saves your exact location.
            </Text>
          )}
        </View>

        <View>
          <Input
            label="🔗 Your store link"
            value={slug}
            onChangeText={t => { setSlug(t.toLowerCase().replace(/[^a-z0-9-]/g, '')); setSlugError(''); }}
            placeholder="your-store-name"
            maxLength={30}
            right={
              <Pressable onPress={() => { const s = slugify(name); if (s) { setSlug(s); setSlugError(''); } }}>
                <Text variant="caption" tone="primary" weight="bold">Suggest</Text>
              </Pressable>
            }
          />
          {slugError ? (
            <Text variant="caption" tone="danger" style={styles.slugStatus}>{slugError}</Text>
          ) : slugStatus === 'checking' ? (
            <Text variant="caption" tone="muted" style={styles.slugStatus}>Checking availability…</Text>
          ) : slugStatus === 'taken' ? (
            <Text variant="caption" tone="danger" style={styles.slugStatus}>✗ Already taken by another store</Text>
          ) : slugStatus === 'reserved' ? (
            <Text variant="caption" tone="danger" style={styles.slugStatus}>✗ That name is reserved — pick another</Text>
          ) : slugStatus === 'free' ? (
            <Text variant="caption" tone="success" style={styles.slugStatus}>✓ Available — save to claim it</Text>
          ) : null}

          {currentSupplier.slug ? (
            <View style={styles.locBox}>
              <Text variant="bodySm" weight="bold" numberOfLines={1}>hamarmall.com/{currentSupplier.slug}</Text>
              <View style={styles.locActions}>
                <Button
                  title="📋 Copy"
                  variant="outline" size="sm"
                  onPress={() => copyToClipboard(`https://hamarmall.com/${currentSupplier.slug}`, 'Store link copied — share it anywhere')}
                />
                <Button
                  title="↗ Open"
                  variant="ghost" size="sm"
                  onPress={() => Linking.openURL(`https://hamarmall.com/${currentSupplier.slug}`)}
                />
              </View>
            </View>
          ) : null}
        </View>

        {!actingStore ? (
          <View>
            <Text variant="caption" weight="semibold" tone="muted">🧑‍💼 Field-agent code</Text>
            {currentSupplier.registeredByAgentId ? (
              <View style={styles.locBox}>
                <Text variant="bodySm">
                  ✅ A field agent is registered on your store
                  {currentSupplier.approvalStatus === 'approved'
                    ? ' and it has been approved — you now run it yourself.'
                    : currentSupplier.approvalStatus === 'pending'
                      ? ' and submitted it for review.'
                      : ' and is setting it up.'}
                </Text>
              </View>
            ) : currentSupplier.agentLinkCode ? (
              <>
                <View style={styles.codeRow}>
                  <Text variant="subheading" style={styles.codeText}>{currentSupplier.agentLinkCode}</Text>
                  <Button
                    title="📋 Copy" variant="outline" size="sm"
                    onPress={() => copyToClipboard(currentSupplier.agentLinkCode ?? '', 'Code copied — share it with your field agent')}
                  />
                </View>
                <Text variant="caption" tone="muted">
                  Optional. Give this code to a Hamar Mall field agent and they can register your store and build
                  your profile + products for you. You stay the owner.
                </Text>
              </>
            ) : (
              <Text variant="caption" tone="muted">Available after the next update.</Text>
            )}
          </View>
        ) : null}

        <Input
          label="Bio"
          value={bio}
          onChangeText={t => setBio(t.slice(0, 400))}
          placeholder="Tell customers about your business…"
          multiline
          hint={`${bio.length}/400`}
        />

        <View>
          <Text variant="caption" weight="semibold" tone="muted">
            Contact numbers ({contacts.length}/4)
          </Text>
          {contacts.map((num, i) => (
            <View key={i} style={styles.contactRow}>
              <View style={styles.contactInput}>
                <Input value={num} onChangeText={v => updateContact(i, v)} placeholder="+252 XX XXX XXXX" keyboardType="phone-pad" />
              </View>
              <Pressable onPress={() => removeContact(i)} style={styles.contactRemove}>
                <Icon name="close" size={16} color={colors.textMuted} />
              </Pressable>
            </View>
          ))}
          {contacts.length < 4 ? (
            <Button title="+ Add contact number" variant="ghost" size="sm" onPress={addContact} />
          ) : null}
        </View>

        <ToggleRow
          active={hideStock}
          onToggle={setHideStock}
          icon={hideStock ? '🔒' : '👁️'}
          title={hideStock ? 'Stock count hidden from customers' : 'Stock count visible to customers'}
          subtitle={hideStock ? 'Customers see "In stock" instead of exact quantity' : 'Customers can see exact stock numbers'}
        />
        <ToggleRow
          active={onlineOnly}
          onToggle={setOnlineOnly}
          icon={onlineOnly ? '🌐' : '🏬'}
          title={onlineOnly ? 'Online-only store' : 'Physical store'}
          subtitle={onlineOnly ? 'Delivery only — no pickup or map pin' : 'Customers can pick up and see it on the map'}
        />

        <Button title="Save profile" full size="lg" loading={saving} onPress={handleSave} />

        <View style={styles.verifSection}>
          <Text variant="subheading">🛡️ {label} verification</Text>
          {currentSupplier.verified ? (
            <AuthNote tone="success"><Text variant="bodySm" tone="success">✓ Your {label.toLowerCase()} is verified</Text></AuthNote>
          ) : verifRequest?.status === 'pending' ? (
            <AuthNote><Text variant="bodySm">⏳ Verification request pending review</Text></AuthNote>
          ) : verifRequest?.status === 'rejected' ? (
            <View style={{ gap: space[2] }}>
              <AuthNote><Text variant="bodySm" tone="danger">❌ Request rejected{verifRequest.message ? `: ${verifRequest.message}` : ''}</Text></AuthNote>
              <Button title="Re-apply for verification" variant="ghost" loading={requestingVerif} onPress={requestVerification} />
            </View>
          ) : (
            <View style={{ gap: space[2] }}>
              <Text variant="bodySm" tone="muted">Get a ✓ verified badge on your store. An admin will review your business.</Text>
              <Button title="🛡️ Request verification" variant="secondary" full loading={requestingVerif} onPress={requestVerification} />
            </View>
          )}
        </View>
      </Card>
    </View>
  );
}

function Stat({ value, label, onPress }: { value: string; label: string; onPress?: () => void }) {
  const Wrap = onPress ? Pressable : View;
  return (
    <Wrap onPress={onPress} style={styles.stat}>
      <Text variant="subheading">{value}</Text>
      <Text variant="caption" tone="muted">{label}</Text>
    </Wrap>
  );
}

function ToggleRow({
  active, onToggle, icon, title, subtitle,
}: { active: boolean; onToggle: (v: boolean) => void; icon: string; title: string; subtitle: string }) {
  return (
    <Pressable onPress={() => onToggle(!active)} style={[styles.toggleRow, active && styles.toggleRowActive]}>
      <Text style={styles.toggleIcon}>{icon}</Text>
      <View style={styles.toggleText}>
        <Text variant="bodySm" weight="semibold">{title}</Text>
        <Text variant="caption" tone="muted">{subtitle}</Text>
      </View>
      <Switch value={active} onValueChange={onToggle} trackColor={{ true: colors.primary, false: colors.border }} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { padding: layout.screenPadding, gap: space[4], paddingBottom: space[10] },

  actingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    padding: space[3],
    backgroundColor: colors.primaryLight,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  actingText: { flex: 1 },

  hero: { gap: space[3] },
  heroTop: { flexDirection: 'row', gap: space[3], alignItems: 'center' },
  heroText: { flex: 1, minWidth: 0, gap: 1 },
  statsRow: { flexDirection: 'row', gap: space[2] },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: space[2] },
  quickLinks: { flexDirection: 'row', gap: space[2] },
  quickLink: { flex: 1 },

  form: { gap: space[3] },

  logoRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  logoText: { flex: 1, gap: space[2] },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  emojiOpt: {
    width: 40, height: 40, borderRadius: radius.sm,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border,
  },
  emojiOptSelected: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  emoji: { fontSize: 20 },

  detectBtn: { marginTop: space[2] },
  locBox: {
    marginTop: space[2], padding: space[3], borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border, gap: space[2],
  },
  locRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  locActions: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  locHint: { marginTop: space[1] },
  slugStatus: { marginTop: 4, marginLeft: 2 },

  codeRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  codeText: { flex: 1, fontFamily: 'monospace', letterSpacing: 2, backgroundColor: colors.surfaceAlt, padding: space[2], borderRadius: radius.sm },

  contactRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  contactInput: { flex: 1 },
  contactRemove: { padding: space[2] },

  toggleRow: {
    flexDirection: 'row', alignItems: 'center', gap: space[3],
    padding: space[3], borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border,
  },
  toggleRowActive: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
  toggleIcon: { fontSize: 20 },
  toggleText: { flex: 1, gap: 1 },

  verifSection: { gap: space[2], marginTop: space[2] },
});

export default StoreProfile;
