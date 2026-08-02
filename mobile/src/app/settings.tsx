/**
 * Settings.
 *
 * PORT OF: views/SettingsView.tsx
 *
 * Two web sections are deliberately dropped rather than faked:
 *   - Theme (light/dark) — the app ships light-only for now (see app.json's
 *     `userInterfaceStyle`); a toggle with no effect is worse than no toggle.
 *   - Push notifications — Web Push/VAPID has no meaning here. Native push
 *     needs Expo tokens and a server route that doesn't exist yet (see
 *     "Known gaps" in mobile/README.md), so this screen doesn't pretend it
 *     works. In-app notifications (the Alerts tab) are unaffected.
 *
 * Everything else — POS defaults and the receipt header lines a shopkeeper
 * customises — reads and writes the exact same `mogarenta_settings` blob key
 * the web app uses (`src/lib/receiptSettings.ts` on this side), so a store that
 * uses both clients sees one consistent configuration.
 */

import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';

import { Button, Card, Input, Screen, Text } from '@/ui';
import { AppHeader } from '@/components/AppHeader';
import { RouteGuard } from '@/components/RouteGuard';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { colors, layout, space } from '@/theme';

const STORAGE_KEY = 'mogarenta_settings';

const DEFAULTS = {
  defaultPayment: 'cash' as 'cash' | 'waafi' | 'card',
  requireCustomerName: false,
  autoPrint: false,
  receiptQr: true,
  merchantNumber: '',
  receiptHeader1: '',
  receiptHeader2: '',
  receiptHeader3: '',
};

type Settings = typeof DEFAULTS;

export default function SettingsScreen() {
  return (
    <RouteGuard path="/" requireAuth>
      <SettingsBody />
    </RouteGuard>
  );
}

function SettingsBody() {
  const router = useRouter();
  const {
    user, accountType, currentSupplier, accountResolving, accountError,
    refreshAccount, signOut,
  } = useAuth();
  const { toast } = useApp();

  const [s, setS] = useState<Settings>(DEFAULTS);
  // Stays false until the saved blob has been read — otherwise the save
  // effect below would fire on mount with DEFAULTS and overwrite whatever
  // was already stored (the same bug the web version's comment documents).
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        setS({
          defaultPayment: ['cash', 'waafi', 'card'].includes(saved.defaultPayment) ? saved.defaultPayment : 'cash',
          requireCustomerName: !!saved.requireCustomerName,
          autoPrint: !!saved.autoPrint,
          receiptQr: saved.receiptQr !== undefined ? !!saved.receiptQr : true,
          merchantNumber: typeof saved.merchantNumber === 'string' ? saved.merchantNumber : '',
          receiptHeader1: typeof saved.receiptHeader1 === 'string' ? saved.receiptHeader1 : '',
          receiptHeader2: typeof saved.receiptHeader2 === 'string' ? saved.receiptHeader2 : '',
          receiptHeader3: typeof saved.receiptHeader3 === 'string' ? saved.receiptHeader3 : '',
        });
      }
    } catch { /* ignore — defaults stand */ }
    setLoaded(true);
  }, []);

  // Every change saves itself — no Save button to forget.
  useEffect(() => {
    if (!loaded) return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const prev = raw ? JSON.parse(raw) : {};
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...prev, ...s }));
    } catch { /* storage full */ }
  }, [s, loaded]);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS(prev => ({ ...prev, [k]: v }));

  const isSeller = accountType === 'business' || accountType === 'supplier';

  const clearCachedData = () => {
    try {
      ['mg_c_products', 'mg_c_suppliers', 'mg_c_notifications'].forEach(k => localStorage.removeItem(k));
    } catch { /* ignore */ }
    toast('Cached data cleared', 'success');
  };

  const handleReset = () => {
    Alert.alert('Reset all settings?', 'This puts POS and receipt options back to their defaults.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: () => {
          localStorage.removeItem(STORAGE_KEY);
          setS(DEFAULTS);
          toast('Settings reset', 'default');
        },
      },
    ]);
  };

  return (
    <Screen scroll>
      <AppHeader title="⚙️ Settings" subtitle="Changes are saved automatically" back={false} />

      <View style={styles.body}>
        {/* ── Account ─────────────────────────────────────────────── */}
        <Section title="👤 Account">
          <Card padding={0}>
            {user ? (
              <>
                <Row label="Signed in as" sub={user.email ?? user.displayName ?? user.id}>
                  <Text variant="bodySm" weight="semibold">
                    {accountType === 'business' ? '🏪 Business'
                      : accountType === 'supplier' ? '🏭 Supplier'
                      : accountType === 'agent' ? '📋 Agent'
                      : '👤 Customer'}
                  </Text>
                </Row>

                {(isSeller || accountType === 'agent') ? (
                  <Row label="Store" sub="Shown on receipts and your storefront">
                    {currentSupplier ? (
                      <Text variant="bodySm" weight="semibold" numberOfLines={1}>{currentSupplier.name}</Text>
                    ) : accountResolving && !accountError ? (
                      <Text variant="bodySm" tone="light">Loading…</Text>
                    ) : (
                      <Button title="Retry" variant="secondary" size="sm" onPress={() => refreshAccount().catch(() => {})} />
                    )}
                  </Row>
                ) : null}

                <Row label="Profile" sub={`Name, photo${isSeller ? ', store details, logo' : ''}`}>
                  <Button title="Open" variant="secondary" size="sm" onPress={() => router.push('/profile')} />
                </Row>

                <Row label="Sign out" sub="Log out of this device" last>
                  <Button
                    title="Sign out"
                    variant="outline"
                    size="sm"
                    onPress={() => { signOut(); router.replace('/'); }}
                  />
                </Row>
              </>
            ) : (
              <Row label="Not signed in" sub="Sign in to sync orders, chat and wishlist" last>
                <Button title="Sign in" size="sm" onPress={() => router.push('/auth/login')} />
              </Row>
            )}
          </Card>
        </Section>

        {/* ── App info ────────────────────────────────────────────── */}
        <Section title="🌐 App">
          <Card padding={0}>
            <Row label="Currency" sub="All prices are in US Dollars">
              <Text variant="bodySm" weight="semibold">$ USD</Text>
            </Row>
            <Row label="Language" sub="Interface language">
              <Text variant="bodySm" weight="semibold">English</Text>
            </Row>
            <Row label="Notifications" sub="Orders, payments and announcements" last>
              <Button title="View" variant="secondary" size="sm" onPress={() => router.push('/notifications')} />
            </Row>
          </Card>
        </Section>

        {/* ── Point of Sale (sellers only) ────────────────────────── */}
        {isSeller ? (
          <>
            <Section title="🖥️ Point of Sale">
              <Card padding={0}>
                <Row label="Require customer name" sub="The register won't charge without a name">
                  <Switch
                    value={s.requireCustomerName}
                    onValueChange={v => set('requireCustomerName', v)}
                    trackColor={{ true: colors.primary, false: colors.border }}
                  />
                </Row>
                <Row label="Auto-print receipt" sub="Opens the share sheet after every sale" last>
                  <Switch
                    value={s.autoPrint}
                    onValueChange={v => set('autoPrint', v)}
                    trackColor={{ true: colors.primary, false: colors.border }}
                  />
                </Row>
              </Card>
            </Section>

            <Section title="🧾 Receipt">
              <Card padding={0}>
                <Row label="QR code on receipt" sub="Show the order-tracking QR">
                  <Switch
                    value={s.receiptQr}
                    onValueChange={v => set('receiptQr', v)}
                    trackColor={{ true: colors.primary, false: colors.border }}
                  />
                </Row>
                <View style={styles.fieldRow}>
                  <Input
                    label="Merchant number"
                    placeholder="e.g. 0612345678"
                    value={s.merchantNumber}
                    onChangeText={v => set('merchantNumber', v)}
                    maxLength={60}
                  />
                </View>
                <View style={styles.fieldRow}>
                  <Input
                    label="Receipt header line 1"
                    placeholder="e.g. Branch name"
                    value={s.receiptHeader1}
                    onChangeText={v => set('receiptHeader1', v)}
                    maxLength={80}
                  />
                </View>
                <View style={styles.fieldRow}>
                  <Input
                    label="Receipt header line 2"
                    placeholder="e.g. Address"
                    value={s.receiptHeader2}
                    onChangeText={v => set('receiptHeader2', v)}
                    maxLength={80}
                  />
                </View>
                <View style={[styles.fieldRow, styles.fieldRowLast]}>
                  <Input
                    label="Receipt header line 3"
                    placeholder="e.g. Phone"
                    value={s.receiptHeader3}
                    onChangeText={v => set('receiptHeader3', v)}
                    maxLength={80}
                  />
                </View>
              </Card>
            </Section>
          </>
        ) : null}

        {/* ── Data ────────────────────────────────────────────────── */}
        <Section title="🧹 Data">
          <Card padding={0}>
            <Row label="Refresh cached data" sub="Clear the local product/store cache">
              <Button title="Clear" variant="secondary" size="sm" onPress={clearCachedData} />
            </Row>
            <Row label="Reset settings" sub="Back to defaults (POS and receipt options)" last>
              <Button title="Reset" variant="outline" size="sm" onPress={handleReset} />
            </Row>
          </Card>
        </Section>

        {/* ── About ───────────────────────────────────────────────── */}
        <Section title="ℹ️ About">
          <Card padding={0}>
            <Row label="Version" sub="Current app version" last>
              <Text variant="bodySm" weight="semibold">
                {Constants.expoConfig?.version ?? '1.0.0'}
              </Text>
            </Row>
          </Card>
        </Section>

        <View style={styles.legal}>
          <Pressable onPress={() => router.push('/legal/privacy')}>
            <Text variant="bodySm" tone="primary">Privacy Policy</Text>
          </Pressable>
          <Text variant="bodySm" tone="light">·</Text>
          <Pressable onPress={() => router.push('/legal/terms')}>
            <Text variant="bodySm" tone="primary">Terms of Service</Text>
          </Pressable>
        </View>
      </View>
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="label" tone="muted" style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Row({
  label,
  sub,
  children,
  last,
}: {
  label: string;
  sub?: string;
  children: React.ReactNode;
  last?: boolean;
}) {
  return (
    <View style={[styles.row, !last && styles.rowBorder]}>
      <View style={styles.rowText}>
        <Text variant="bodySm" weight="semibold">{label}</Text>
        {sub ? <Text variant="caption" tone="muted">{sub}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: layout.screenPadding, gap: space[5], paddingBottom: space[10] },
  section: { gap: space[2] },
  sectionTitle: { marginLeft: 2 },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    padding: space[3],
  },
  rowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowText: { flex: 1, minWidth: 0, gap: 1 },

  fieldRow: {
    padding: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  fieldRowLast: { borderBottomWidth: 0 },

  legal: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: space[2],
    paddingTop: space[2],
  },
});
