/**
 * How to sign up — the illustrated walkthrough.
 *
 * PORT OF: views/SignupGuideView.tsx
 *
 * Reached from the AI assistant when someone asks how to register; there is no
 * nav entry, by design. Captions stay bilingual (English heading, Somali
 * underneath) exactly as on the web — most of this audience reads Somali more
 * comfortably, and the screenshots carry the rest.
 *
 * The screenshots are static assets served by the website, not API data, so
 * `resolveUrl` points them at the same origin the API lives on rather than a
 * host hardcoded here.
 */

import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';

import { AppHeader } from '@/components/AppHeader';
import { resolveUrl } from '@/lib/compat/net';
import { Button, Screen, Text, useBottomSpacing } from '@/ui';
import { colors, layout, radius, shadow, space } from '@/theme';

interface Step {
  img: string;
  /** Somali caption — the first language of most of these readers. */
  so: string;
  en: string;
}

const STEPS: Step[] = [
  { img: '01-signup-method.png',     so: 'Tag bogga signup-ka oo dooro "Email & Password".',
                                     en: 'Go to the signup page and choose “Email & Password”.' },
  { img: '02-account-type.png',      so: 'Dooro nooca akoonka. Tusaale ahaan, dooro "Business".',
                                     en: 'Pick an account type — for a shop, choose “Business”.' },
  { img: '03-business-selected.png', so: 'Markaad "Business" doorato, riix "Continue".',
                                     en: 'After selecting Business, press “Continue”.' },
  { img: '04-business-name.png',     so: 'Geli magaca ganacsigaaga.',
                                     en: 'Enter your business name.' },
  { img: '05-email.png',             so: 'Geli ciwaanka email-kaaga saxda ah.',
                                     en: 'Enter a valid email address.' },
  { img: '06-password.png',          so: 'Abuuro password adag oo geli laba jeer si aad u xaqiijiso.',
                                     en: 'Create a strong password and type it twice to confirm.' },
  { img: '07-agree-terms.png',       so: 'Sax box-ka "I agree to the Terms".',
                                     en: 'Tick the “I agree to the Terms” box.' },
  { img: '08-create-account.png',    so: 'Riix "Create Account" si aad u dhameeyso.',
                                     en: 'Press “Create Account” to finish.' },
  { img: '09-success-billing.png',   so: 'Akoonka waa la abuuray! Waxaa lagu geeyay bogga billing-ka.',
                                     en: 'Your account is created! You’ll land on the billing page.' },
];

/** Every screenshot is a 780×1688 phone capture. */
const SHOT_ASPECT = 780 / 1688;

export default function SignupGuideScreen() {
  const router = useRouter();
  const bottom = useBottomSpacing(false);

  return (
    <Screen>
      <AppHeader title="Hanuunka signup-ka" subtitle="Step-by-step signup guide" />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottom }]}
        showsVerticalScrollIndicator={false}
      >
        <Text variant="bodySm" tone="muted" align="center" style={styles.intro}>
          Raac fallaadha cas ee sawir kasta — follow the red arrow in each picture.
        </Text>

        {STEPS.map((s, i) => (
          <View key={s.img} style={styles.card}>
            <Text variant="subheading">{i + 1}. {s.en}</Text>
            <Text variant="bodySm" tone="muted">{s.so}</Text>
            <Image
              source={{ uri: resolveUrl(`/signup-guide/${s.img}`) }}
              style={styles.shot}
              contentFit="contain"
              cachePolicy="memory-disk"
              transition={150}
              accessibilityLabel={`Tallaabada ${i + 1}: ${s.en}`}
            />
          </View>
        ))}

        <Button
          title="Bilow hadda — Start now"
          full
          style={styles.cta}
          onPress={() => router.push('/auth/signup')}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: space[4] },
  intro: { paddingHorizontal: layout.screenPadding },

  card: {
    marginHorizontal: layout.screenPadding,
    marginTop: space[4],
    padding: space[4],
    gap: space[2],
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    ...shadow.sm,
  },
  // A fixed aspect ratio stops the page reflowing as each screenshot decodes —
  // on a slow connection they arrive one at a time.
  shot: {
    width: '100%',
    aspectRatio: SHOT_ASPECT,
    marginTop: space[1],
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },

  cta: { marginHorizontal: layout.screenPadding, marginTop: space[6] },
});
