# Hamar Mall — mobile app

The native iOS and Android app for Hamar Mall, built with Expo (SDK 57),
expo-router and TypeScript.

It is **not** a rewrite of the platform. It shares the backend with the website:
the same ~70 Next.js API routes in `../app/api/`, the same Supabase project, the
same data. Roughly 45 business-logic modules are copied from the web app
verbatim — pricing tiers, platform fees, feed ranking, subscription state,
cashier privileges, report generation — so the app and the website can never
disagree about a number.

---

## Running it

```bash
cd mobile
cp .env.example .env      # fill in the Supabase values from the web .env.local
npm install
npx expo start
```

Scan the QR code with **Expo Go** for UI work. Native modules (camera, barcode
scanning, push) need a development build:

```bash
npx expo run:android      # needs Android Studio + a device or emulator
npx expo run:ios          # needs a Mac with Xcode
```

### Developing against a local backend

A phone cannot reach `localhost`. Point the app at your machine's LAN address
and make sure the Next.js dev server is listening on it:

```bash
# terminal 1 — in the repo root
npx next dev -H 0.0.0.0

# mobile/.env
EXPO_PUBLIC_API_URL=http://192.168.1.5:3000
```

---

## Layout

```
src/
  app/          screens — file-based routes (expo-router)
  ui/           the design system. Import from '@/ui'
  theme/        design tokens. Import from '@/theme'
  context/      Auth / App / Cashier providers, ported from the web app
  lib/          business logic ported from ../lib, plus the compat layer
  lib/compat/   localStorage + relative-fetch shims (see below)
  components/   shared, non-design-system components
```

`@/*` maps to `src/*`, exactly as `@/*` maps to the project root on the web —
so a ported file's imports work unchanged.

## The compatibility layer

The single decision that shapes this codebase. `src/lib/compat/` installs, at
boot:

- **`localStorage`** — synchronous reads from an in-memory map, writes mirrored
  to AsyncStorage on a debounce, hydrated before first render.
- **relative `fetch`** — `fetch('/api/products')` resolves against
  `EXPO_PUBLIC_API_URL`.
- **`navigator.onLine`** — backed by NetInfo.

Because of these, files like `context/AppContext.tsx`, `lib/affinity.ts` and
`lib/offlineQueue.ts` are byte-identical to their web counterparts. A fix on the
web ports across with a copy. **Do not "clean this up" by rewriting those files
to async APIs** — the divergence costs far more than the shim does.

## Building for the stores

```bash
npm install -g eas-cli
eas login
eas build --platform android --profile preview      # APK, for testing
eas build --platform android --profile production   # AAB, for Play Store
eas build --platform ios --profile production       # needs an Apple Developer account
eas submit --platform android
```

Set the Supabase values as EAS secrets rather than committing them:

```bash
eas secret:create --name EXPO_PUBLIC_SUPABASE_URL --value "https://…"
eas secret:create --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "…"
```

## Checks

```bash
npx tsc --noEmit           # must pass
npx expo export --platform android   # must bundle
```

## Known gaps

- **Push notifications** are not wired up. The web app uses VAPID/web-push,
  which does not apply here; the app needs Expo push tokens and a server route
  to register them. `src/lib/push.ts` was deliberately not ported.
- **Maps** render as a "get directions" link into the native maps app. No map
  SDK is installed; adding `expo-maps` would require a development build and an
  API key.
- Nothing here has been run on a physical device against production yet. See the
  handover notes for what needs testing first.
