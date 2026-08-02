/**
 * Information pages — Privacy, Terms, Returns & Refunds, About, Contact.
 *
 * PORT OF: views/LegalView.tsx
 *
 * One screen switched on the `page` param, exactly as the web view is one
 * component switched on the pathname. Keeping them together is what stops the
 * five documents drifting apart in tone, and means the cross-link footer is
 * written once.
 *
 * Every number in the copy is imported, never retyped: subscription prices and
 * the trial length from lib/subscription, the platform fee from lib/fees, the
 * phone numbers and socials from lib/contactInfo. A price change is then a
 * one-line edit in one file that both clients pick up.
 */

import React from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { AppHeader } from '@/components/AppHeader';
import { useApp } from '@/context/AppContext';
import {
  PHONES, SOCIALS, SUPPORT_EMAIL, WHATSAPP_GREETING, telHref, whatsappHref,
} from '@/lib/contactInfo';
import { PLATFORM_FEE_RATE } from '@/lib/fees';
import {
  SUBSCRIPTION_CURRENCY, SUBSCRIPTION_PERIOD_DAYS, SUBSCRIPTION_PRICES,
  SUBSCRIPTION_TRIAL_DAYS,
} from '@/lib/subscription';
import { Button, Divider, Icon, Screen, Text, useBottomSpacing } from '@/ui';
import { colors, layout, radius, shadow, space } from '@/theme';

const COMPANY = 'Hamar Mall';
const UPDATED = 'July 2026';
const BIZ = `$${SUBSCRIPTION_PRICES.business.toFixed(2)}`;
const SUP = `$${SUBSCRIPTION_PRICES.supplier.toFixed(2)}`;
const FEE_PCT = `${Math.round(PLATFORM_FEE_RATE * 100)}%`;

type PageKey = 'about' | 'contact' | 'refunds' | 'privacy' | 'terms';

const NAV: { key: PageKey; label: string }[] = [
  { key: 'about',   label: 'About Us' },
  { key: 'contact', label: 'Contact' },
  { key: 'refunds', label: 'Returns & Refunds' },
  { key: 'privacy', label: 'Privacy Policy' },
  { key: 'terms',   label: 'Terms of Use' },
];

interface Section { heading: string; body: string[] }
interface Doc {
  eyebrow:  string;
  title:    string;
  sub:      string;
  /** Policy documents carry a revision date; About and Contact do not. */
  updated?: boolean;
  sections: Section[];
}

const DOCS: Record<PageKey, Doc> = {
  about: {
    eyebrow: COMPANY,
    title: `About ${COMPANY}`,
    sub: 'Somalia’s marketplace — shop from local stores, or run your own with a full point-of-sale and online storefront.',
    sections: [
      { heading: 'Who we are', body: [
        `${COMPANY} is an online marketplace for Somalia, connecting shoppers with local shops, pharmacies, wholesalers and suppliers — from electronics and clothing to medicine, food and construction materials.`,
      ] },
      { heading: 'For shoppers', body: [
        'Browse products from stores near you, compare prices across shops selling the same item, and pay the way you already do — with EVC Plus, ZAAD, SAHAL, eDahab or Premier Wallet through Sifalo Pay, or with cash on delivery. Filter by district to find what’s closest to you.',
      ] },
      { heading: 'For sellers', body: [
        `A ${COMPANY} store is a complete shop system: an online storefront, a point-of-sale register for in-person sales (which keeps working offline), inventory and barcode scanning, a customer book with credit invoicing, staff accounts with per-permission access, and a dashboard covering sales, costs and profit.`,
      ] },
      { heading: 'For wholesalers', body: [
        'Suppliers sell in bulk to businesses, with tiered pricing so the unit price drops automatically as the order quantity rises.',
      ] },
      { heading: 'Verified stores', body: [
        'Stores displaying a ✓ have had their business details reviewed by our team. Verification is a check of identity and legitimacy — it is not a guarantee of any particular product or transaction.',
      ] },
      { heading: 'Get in touch', body: [
        `Questions, partnership enquiries, or want to sell on ${COMPANY}? Open the Contact page from the links below.`,
      ] },
    ],
  },

  contact: {
    eyebrow: 'Support',
    title: 'Contact us',
    sub: 'We’re here to help — whether you’re a shopper with a question about an order or a business wanting to sell on Hamar Mall.',
    sections: [
      { heading: 'Order problems', body: [
        'For anything about a specific order — delivery, a wrong or missing item, or a refund — please contact the store you bought from first, as they handle fulfilment. Their contact details are on their store page and your order page. If you can’t reach them, email us and include your order number.',
      ] },
      { heading: 'Reporting', body: [
        'To report a listing, a store, or suspected fraud, email us with the store or product link. See also our Terms of Use.',
      ] },
    ],
  },

  refunds: {
    eyebrow: 'Policy',
    title: 'Returns & Refunds',
    sub: 'How returns, exchanges and refunds work on Hamar Mall — and who handles them.',
    updated: true,
    sections: [
      { heading: '1. Who handles your refund', body: [
        `Each order is sold and fulfilled by an independent store on ${COMPANY}. Returns, exchanges and refunds for an order are handled by that store, under the policy shown on its store page. ${COMPANY} operates the marketplace and is not the merchant of record for order payments unless expressly stated.`,
      ] },
      { heading: '2. How to request a refund', body: [
        `Contact the store directly from your order page or its store page, with your order number and the reason. If the store does not respond within a reasonable time, email ${SUPPORT_EMAIL} and we will try to help resolve it.`,
      ] },
      { heading: '3. Damaged, wrong or missing items', body: [
        'Please check your order on delivery. Report a damaged, incorrect or missing item to the store as soon as possible, with photos where relevant.',
      ] },
      { heading: '4. Non-returnable items', body: [
        'For health and safety reasons, some goods cannot be returned once supplied or once the seal is broken — including medicines, and perishable food. This does not affect your rights where an item is faulty, expired, or not what was ordered.',
      ] },
      { heading: '5. Transaction fee', body: [
        `A ${FEE_PCT} transaction fee applies to orders paid online, unless the store has chosen to cover it. Where a full refund is issued for an order, the transaction fee is refunded with it.`,
      ] },
      { heading: '6. How refunds are returned', body: [
        'Refunds are returned to the wallet or payment method used for the order. Processing time depends on the payment provider. Cash-on-delivery orders are refunded by the store directly.',
      ] },
      { heading: '7. Seller subscriptions', body: [
        `Seller subscriptions have their own ${SUBSCRIPTION_TRIAL_DAYS}-day money-back guarantee, described in section 4 of our Terms of Use. That guarantee covers the subscription fee only, not orders.`,
      ] },
      { heading: '8. Contact', body: [
        `Questions about this policy: ${SUPPORT_EMAIL}`,
      ] },
    ],
  },

  terms: {
    eyebrow: 'Legal',
    title: 'Terms of Use & Agreement',
    sub: `The terms for using ${COMPANY} — accounts, seller subscriptions, orders, and more.`,
    updated: true,
    sections: [
      { heading: '1. Acceptance', body: [
        `By creating an account or using ${COMPANY} (the “Service”) you agree to these Terms of Use. If you do not agree, do not use the Service. If you use the Service on behalf of a business, you confirm you are authorised to bind that business to these Terms.`,
      ] },
      { heading: '2. Accounts', body: [
        'You are responsible for your account credentials and all activity under your account. Business and supplier accounts must provide accurate store, contact, and payout information and keep it up to date.',
      ] },
      { heading: '3. Seller subscription & fees', body: [
        'Business and supplier accounts require a paid subscription to access the store dashboard and selling tools. The subscription fees are:',
        `•  Business account — ${BIZ} ${SUBSCRIPTION_CURRENCY} per month.`,
        `•  Supplier account — ${SUP} ${SUBSCRIPTION_CURRENCY} per month.`,
        `The fee is charged when you activate your store, through the displayed mobile-money payment method (Sifalo Pay — EVC Plus / ZAAD / SAHAL, eDahab, or Premier Wallet). Customer (“shopper”) and field-agent accounts are free. Fees are stated in ${SUBSCRIPTION_CURRENCY} and exclude any charges levied by your wallet provider. We may change fees on notice; changes apply to your next billing cycle.`,
        `Each payment covers a ${SUBSCRIPTION_PERIOD_DAYS}-day billing period. Subscriptions do not auto-renew — we never charge your wallet without you starting the payment. Your Billing page shows when the current month ends and warns you in the final days. If it ends without a renewal, the store dashboard is locked until you pay again; your data is kept. Renewing early adds ${SUBSCRIPTION_PERIOD_DAYS} days to the time you already have rather than replacing it.`,
      ] },
      { heading: `4. ${SUBSCRIPTION_TRIAL_DAYS}-day money-back guarantee`, body: [
        `Every seller subscription includes a ${SUBSCRIPTION_TRIAL_DAYS}-day money-back guarantee. You may request a full refund of your subscription fee at any time within ${SUBSCRIPTION_TRIAL_DAYS} days of payment, directly from the Billing page — no reason required. After ${SUBSCRIPTION_TRIAL_DAYS} days the payment is non-refundable. When a refund is issued, your subscription is cancelled and store-dashboard access is locked until you pay again. Refunds are returned to the wallet used for payment; processing times depend on the payment provider. This guarantee applies to the subscription fee only and not to any other charges, order payments, or third-party fees.`,
      ] },
      { heading: '5. Non-payment & suspension', body: [
        'If a subscription is unpaid, expired, or refunded, the store dashboard, point-of-sale, and selling features are locked until payment is made. Your public storefront may also be hidden while inactive. Data is retained per Section 9 during any locked period.',
      ] },
      { heading: '6. Orders & payments', body: [
        `Prices and availability are set by sellers and may change. Orders are confirmed once placed and are priced server-side. Order payments are handled by the displayed payment method/processor; ${COMPANY} is not the merchant of record for order transactions unless expressly stated.`,
      ] },
      { heading: '7. Seller responsibilities', body: [
        'Sellers are responsible for their listings, stock accuracy, fulfilment and delivery, customer service, taxes (including any VAT), and compliance with applicable law.',
      ] },
      { heading: '8. Prohibited use', body: [
        'No unlawful, fraudulent, infringing, or abusive activity; no manipulation of pricing, balances, reviews, referrals, or fees; and no attempts to disrupt or gain unauthorised access to the Service.',
      ] },
      { heading: '9. Data & privacy', body: [
        'Your use of the Service is also governed by our Privacy Policy. We retain account and transaction records as required for accounting and legal obligations.',
      ] },
      { heading: '10. Liability', body: [
        `The Service is provided “as is”. To the extent permitted by law, ${COMPANY} is not liable for indirect, incidental, or consequential damages, and our total liability for any claim relating to the subscription is limited to the fees you paid in the ${SUBSCRIPTION_TRIAL_DAYS} days before the claim.`,
      ] },
      { heading: '11. Changes', body: [
        'We may update these Terms; we will post the updated date above, and continued use after changes take effect constitutes acceptance.',
      ] },
      { heading: '12. Contact', body: [
        `Questions about these Terms or billing: ${SUPPORT_EMAIL}`,
      ] },
    ],
  },

  privacy: {
    eyebrow: 'Legal',
    title: 'Privacy Policy',
    sub: `What ${COMPANY} collects, how we use it, and the choices you have.`,
    updated: true,
    sections: [
      { heading: '1. What we collect', body: [
        'Account details (name, email, phone), profile and store information, orders and transaction history, messages you send, optional delivery location (GPS) you choose to share, and basic device/log data.',
        `Optional gender and year of birth. Shoppers may give these when signing up or in their profile. They are never required, you can change or remove them at any time from Profile → Edit, and leaving them blank does not limit your use of ${COMPANY} in any way.`,
      ] },
      { heading: '2. How we use it', body: [
        'To operate the marketplace: authenticate you, process and track orders, enable buyer–seller messaging, show store locations/directions you opt into, prevent abuse, and improve the service.',
        'If you provided gender or year of birth, we also use them to decide which products, offers and advertising to show you, and to understand our audience in aggregate (for example “how many shoppers are 25–34”). We do not sell this data, and we do not share it with advertisers in a form that identifies you.',
      ] },
      { heading: '3. Sharing', body: [
        'Order and contact details are shared with the relevant seller to fulfil your order. We use processors (e.g. Supabase for database/auth/storage, the payment provider, and hosting) under their respective terms. We do not sell your personal data.',
      ] },
      { heading: '4. Location', body: [
        'Location is captured only when you tap to share it (a checkout delivery point, or a store’s map pin) and is used to show addresses and routes. You can decline at the permission prompt, and change your mind later in your device settings.',
      ] },
      { heading: '5. Retention & your rights', body: [
        'We keep data while your account is active and as required for records/legal obligations. You may request access, correction, or deletion by contacting us.',
      ] },
      { heading: '6. Security', body: [
        'Passwords are hashed; access to data is restricted. No method is 100% secure, but we take reasonable measures to protect your information.',
      ] },
      { heading: '7. Contact', body: [
        `Privacy questions: ${SUPPORT_EMAIL}`,
      ] },
    ],
  },
};

function isPageKey(v: string | undefined): v is PageKey {
  return v === 'about' || v === 'contact' || v === 'refunds' || v === 'privacy' || v === 'terms';
}

export default function LegalScreen() {
  const { page } = useLocalSearchParams<{ page: string }>();
  const router = useRouter();
  const { toast } = useApp();
  const bottom = useBottomSpacing(false);

  // An unknown slug falls through to Privacy, mirroring the web view's final
  // `else` branch rather than showing a dead end.
  const key: PageKey = isPageKey(page) ? page : 'privacy';
  const doc = DOCS[key];

  /** Anything that leaves the app. A silently dead tap reads as a broken link. */
  const open = async (url: string, label: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      toast(`Couldn't open ${label} on this device.`, 'error');
    }
  };

  return (
    <Screen>
      <AppHeader title={doc.title} subtitle={doc.eyebrow} />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottom }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.hero}>
          <Text variant="caption" weight="bold" tone="primary">{doc.eyebrow.toUpperCase()}</Text>
          <Text variant="title">{doc.title}</Text>
          <Text variant="bodySm" tone="muted">{doc.sub}</Text>
          {doc.updated ? (
            <Text variant="caption" tone="light">Last updated: {UPDATED}</Text>
          ) : null}
        </View>

        {/* Contact is the only page with anything to tap, so its live blocks sit
            above the shared prose sections. */}
        {key === 'contact' ? (
          <>
            <Block title="Call or WhatsApp" note="The fastest way to reach us — same numbers for both.">
              {PHONES.map(p => (
                <View key={p.e164} style={styles.phoneRow}>
                  <View style={styles.phoneText}>
                    <Text variant="subheading">{p.display}</Text>
                    <Text variant="caption" tone="muted">{p.label}</Text>
                  </View>
                  <Button
                    title="Call"
                    variant="outline"
                    size="sm"
                    icon={<Icon name="phone" size={15} color={colors.primary} />}
                    onPress={() => open(telHref(p), 'the dialer')}
                  />
                  <Button
                    title="WhatsApp"
                    size="sm"
                    onPress={() => open(whatsappHref(p, WHATSAPP_GREETING), 'WhatsApp')}
                  />
                </View>
              ))}
            </Block>

            <Block title="Follow us" note="New stores, offers and updates.">
              {SOCIALS.map(s => (
                <Pressable
                  key={s.name}
                  accessibilityRole="link"
                  accessibilityLabel={`Open ${s.name}`}
                  onPress={() => open(s.url, s.name)}
                  style={({ pressed }) => [styles.linkRow, pressed && styles.linkRowPressed]}
                >
                  <View style={styles.phoneText}>
                    <Text variant="subheading">{s.name}</Text>
                    <Text variant="caption" tone="muted">@{s.handle}</Text>
                  </View>
                  <Icon name="chevron-right" size={18} color={colors.textLight} />
                </Pressable>
              ))}
            </Block>

            <Block title="Email" note="We aim to reply within one business day.">
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`Email ${SUPPORT_EMAIL}`}
                onPress={() => open(`mailto:${SUPPORT_EMAIL}`, 'your mail app')}
                style={({ pressed }) => [styles.linkRow, pressed && styles.linkRowPressed]}
              >
                <Text variant="body" tone="primary" weight="semibold" style={styles.grow}>
                  {SUPPORT_EMAIL}
                </Text>
                <Icon name="chevron-right" size={18} color={colors.textLight} />
              </Pressable>
            </Block>

            <Block title="In the app">
              <Text variant="bodySm" tone="muted">
                Signed in? Message a store directly from its page, or open the Chat tab to
                continue a conversation.
              </Text>
              <Button
                title="Open Chat"
                variant="outline"
                size="sm"
                onPress={() => router.push('/chat')}
              />
            </Block>
          </>
        ) : null}

        {doc.sections.map(s => (
          <Block key={s.heading} title={s.heading}>
            {s.body.map((para, i) => (
              <Text key={i} variant="bodySm" tone="muted">{para}</Text>
            ))}
          </Block>
        ))}

        <Divider style={styles.rule} />

        <View style={styles.footNav}>
          {NAV.map(item => (
            <Pressable
              key={item.key}
              accessibilityRole="link"
              accessibilityState={{ selected: item.key === key }}
              disabled={item.key === key}
              onPress={() => router.push(`/legal/${item.key}`)}
              style={styles.footNavItem}
            >
              <Text
                variant="bodySm"
                weight={item.key === key ? 'bold' : 'regular'}
                tone={item.key === key ? 'muted' : 'primary'}
              >
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </Screen>
  );
}

/** One titled prose block — the port of `.legal-card`. */
function Block({
  title, note, children,
}: {
  title: string;
  note?: string;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.block}>
      <Text variant="heading">{title}</Text>
      {note ? <Text variant="bodySm" tone="muted">{note}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: space[10] },

  hero: {
    marginHorizontal: layout.screenPadding,
    marginTop: space[4],
    padding: space[5],
    gap: space[1],
    borderRadius: radius.lg,
    backgroundColor: colors.primaryLight,
  },

  block: {
    marginHorizontal: layout.screenPadding,
    marginTop: space[3],
    padding: space[4],
    gap: space[2],
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    ...shadow.sm,
  },

  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space[2],
    paddingVertical: space[1],
  },
  phoneText: { flex: 1, minWidth: 130 },
  grow: { flex: 1 },

  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: layout.touchTarget,
    paddingHorizontal: space[2],
    marginHorizontal: -space[2],
    borderRadius: radius.sm,
  },
  linkRowPressed: { backgroundColor: colors.surfaceAlt },

  rule: { marginTop: space[6], marginHorizontal: layout.screenPadding },

  footNav: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: space[4],
    paddingHorizontal: layout.screenPadding,
    paddingTop: space[3],
  },
  footNavItem: { minHeight: layout.touchTarget, justifyContent: 'center' },
});
