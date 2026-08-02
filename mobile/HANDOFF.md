# Hamar Mall — React Native screen build brief

You are building screens for the Hamar Mall mobile app (Expo SDK 57, expo-router,
TypeScript). The **foundation is already built and must not be changed**. Your
job is to replace placeholder screens with real ones.

Read this whole file before writing any code.

---

## 1. What this app is

Hamar Mall is a Somali marketplace with two audiences in one app:

- **Shoppers** browse a catalog, add to cart, pay with EVC Plus / ZAAD / SAHAL /
  eDahab (via Sifalo) or cash on delivery, and track orders.
- **Sellers** run a store: inventory, a point-of-sale till with barcode
  scanning, customers, staff (cashiers), and a revenue dashboard.

Prices are USD. The primary market is Mogadishu, on mid-range Android phones over
mobile data. **Assume a slow, unreliable connection and a 5-inch screen.**

The existing production web app is a Next.js SPA in the parent directory
(`../`). **Every screen you write is a port of a specific file there.** The web
view is the behavioural spec — read it first, always.

---

## 2. The one rule that matters most

> **The backend already exists. Do not write one.**

The app calls the same ~70 Next.js API routes the website runs, in `../app/api/`.
`fetch('/api/products')` works from any screen — a boot-time shim resolves the
relative path against `EXPO_PUBLIC_API_URL`. Never construct absolute URLs, never
add a new API client, never talk to Supabase tables directly for data that has an
API route.

Supabase is used **only** for auth and realtime. Everything else goes through
`/api/*`.

---

## 3. Do not touch these files

Changing anything here breaks every other screen agent working in parallel.

```
src/theme/**            design tokens
src/ui/**               the UI kit
src/lib/**              ported business logic + compat layer
src/context/**          Auth / App / Cashier providers
src/components/RouteGuard.tsx
src/components/AppHeader.tsx
src/app/_layout.tsx
src/app/(tabs)/_layout.tsx
app.json, package.json, tsconfig.json
```

If you genuinely need something added to the UI kit, **say so in your final
report** rather than editing it. Do not define a second Button.

---

## 4. Your working set

Each screen file names the web view it ports, in its header comment. Replace the
whole file.

| Route file | Ports from | Notes |
|---|---|---|
| `src/app/(tabs)/index.tsx` | `views/ExploreView.tsx` | Catalog feed. Use `FlashList`, 2 columns |
| `src/app/(tabs)/pos.tsx` | `views/PosView.tsx` | Till. Guarded `/pos`. Barcode scan |
| `src/app/(tabs)/orders.tsx` | `views/OrdersView.tsx` | |
| `src/app/(tabs)/chat.tsx` | `views/ChatListView.tsx` | |
| `src/app/(tabs)/notifications.tsx` | `views/NotificationsView.tsx` | |
| `src/app/(tabs)/profile.tsx` | `views/ProfileView.tsx` | Largest view (2057 lines). Split it |
| `src/app/search.tsx` | `views/SearchView.tsx` | |
| `src/app/wishlist.tsx` | `views/WishlistView.tsx` | |
| `src/app/cart.tsx` | `components/CartDrawer.tsx` | A full screen here, not a drawer |
| `src/app/product/[id].tsx` | `views/ProductDetailView.tsx` | Photo gallery lives here |
| `src/app/store/[id].tsx` | `views/SupplierProfileView.tsx` | |
| `src/app/orders/[id].tsx` | `views/OrderTrackingView.tsx` | |
| `src/app/chat/[id].tsx` | `views/ChatRoomView.tsx` | Inverted list, keyboard handling |
| `src/app/checkout/index.tsx` | `views/CheckoutView.tsx` | |
| `src/app/checkout/[shopId].tsx` | `views/CheckoutView.tsx` | Same screen, scoped to one store |
| `src/app/payment/sifalo-return.tsx` | `views/SifaloReturnView.tsx` | Deep-link return from payment |
| `src/app/auth/login.tsx` | `views/LoginView.tsx` | |
| `src/app/auth/signup.tsx` | `views/SignupView.tsx` | **Read §8 before writing this** |
| `src/app/auth/callback.tsx` | `views/AuthCallbackView.tsx` | OAuth deep-link return |
| `src/app/auth/reset.tsx` | `views/ResetPasswordView.tsx` | |
| `src/app/settings.tsx` | `views/SettingsView.tsx` | |
| `src/app/billing.tsx` | `views/BillingView.tsx` | |
| `src/app/cashier-login.tsx` | `views/CashierLoginView.tsx` | |
| `src/app/dashboard.tsx` | `views/DashboardView.tsx` | Guarded `/dashboard` |
| `src/app/my-dashboard.tsx` | `views/BusinessDashboardView.tsx` | Guarded `/my-dashboard` |
| `src/app/inventory.tsx` | `views/InventoryView.tsx` | Guarded `/inventory` |
| `src/app/customers.tsx` | `views/CustomersView.tsx` | Guarded `/customers` |
| `src/app/suppliers.tsx` | `views/SuppliersView.tsx` | Guarded `/suppliers` |
| `src/app/staff.tsx` | `views/StaffView.tsx` | Guarded `/staff` |
| `src/app/admin.tsx` | `components/AdminDashboard.tsx` | Lowest priority |
| `src/app/legal/[page].tsx` | `views/LegalView.tsx` | privacy/terms/refunds/about/contact |
| `src/app/signup-guide.tsx` | `views/SignupGuideView.tsx` | Lowest priority |

---

## 5. The UI kit

Import everything from `@/ui`. **Never** use React Native's `<Text>` directly —
the font silently falls back to the system face and the screen looks wrong.

```tsx
import {
  Screen, useBottomSpacing,   // layout + safe-area/tab-bar clearance
  Text, Button, Card, Input,  // primitives
  Icon,                       // ~45 named glyphs, see src/ui/Icon.tsx
  Sheet,                      // bottom sheet — this app's modal
  Avatar, Badge, Chip, QtyStepper, ProductCard,
  EmptyState, ErrorState, Spinner, Skeleton, Divider,
} from '@/ui';
import { AppHeader, HeaderAction } from '@/components/AppHeader';
import { RouteGuard } from '@/components/RouteGuard';
```

Tokens — **never hardcode a colour, size, radius or spacing value**:

```tsx
import { colors, space, radius, shadow, type, layout, formatPrice } from '@/theme';
```

`space` is a 4px scale (`space[3]` = 12). `formatPrice(12.5)` → `"$12.50"`.

### Screen skeleton

```tsx
export default function InventoryScreen() {
  return (
    <RouteGuard path="/inventory">
      <Screen>
        <AppHeader title="Inventory" actions={<HeaderAction icon="plus" label="Add" onPress={add} />} />
        <FlashList
          data={items}
          contentContainerStyle={{ padding: space[4], paddingBottom: bottom }}
          renderItem={({ item }) => <ProductRow product={item} />}
          ListEmptyComponent={<EmptyState emoji="📦" title="No products yet"
            actionLabel="Add your first product" onAction={add} />}
        />
      </Screen>
    </RouteGuard>
  );
}
```

`<Screen scroll>` wraps content in a ScrollView with pull-to-refresh. For a
screen driven by a list, use `<Screen>` (no `scroll`) and put
`paddingBottom: useBottomSpacing()` on the list's `contentContainerStyle`.
**Never nest a FlatList/FlashList inside a ScrollView** — it breaks
virtualisation and long catalogs stutter badly on Android.

---

## 6. Data

### Global state — `useApp()`

```tsx
const {
  state,            // { products, suppliers, orders, cart, wishlist, inventory,
                    //   notifications, paymentMethod, discount, loading, toasts }
  addToCart, removeFromCart, changeQty, clearCart, cartCount, cartTotal,
  toggleWishlist, getStock, adjustStock,
  markAllRead, unreadCount, clearNotifications,
  setPaymentMethod, setPaymentState, setDiscount,
  toast,            // toast('Saved ✓', 'success')
  reloadProducts, reloadSuppliers,
} = useApp();
```

Products and suppliers are already loaded, cached and live-refreshed. **Do not
re-fetch `/api/products` in a screen** — read `state.products`.

### Auth — `useAuth()`

```tsx
const {
  user,             // { id, email, phoneNumber, displayName } | null
  accountType,      // 'user' | 'business' | 'supplier' | 'agent' | null
  currentSupplier,  // the signed-in seller's store row | null
  currentProfile,   // the shopper's profile row | null
  loading, accountResolving, accountError,
  signOut, refreshAccount, updateProfile,
  actingStore, setActingStore, agentSelf,   // field-agent "acting as store"
} = useAuth();
```

### Cashier — `useCashier()`

```tsx
const { cashier, cashierLoading, loginAsCashier, updateCashierSession, logoutCashier } = useCashier();
```

### Authenticated API calls

```tsx
import { authHeaders } from '@/lib/clientAuth';

const res = await fetch('/api/products', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
  body: JSON.stringify(payload),
});
```

`authHeaders()` attaches the Supabase JWT **and** the cashier token when a staff
session is active. Any write endpoint needs it.

### Live data

```tsx
useLiveRefresh(load, { intervalMs: 15000 });        // foreground polling
useRealtimePing([`store:${storeId}`], load);        // instant server push
```

### Ported logic you should reuse rather than rewrite

`src/lib/` holds ~45 modules copied from the web app verbatim. Notable ones:
`fees.ts` (the 3% platform fee), `tierPricing.ts` (wholesale tiers),
`subscription.ts` + `trial.ts` (seller billing state), `feedRanking.ts` +
`feedTiers.ts` (Explore ordering), `affinity.ts` (on-device personalisation),
`dashboardPeriod.ts` / `dashboardCsv.ts` (reporting), `cashierPrivileges.ts`,
`districts.ts`, `demographics.ts`, `i18n.ts`, `imageFallback.ts`, `data.ts`
(category colours, `discountPct`).

**If a calculation exists in `src/lib/`, import it. Do not reimplement it** — the
web app's numbers and the app's numbers must agree exactly.

---

## 7. Navigation

expo-router, typed routes. Web hash routes map to real paths:

```tsx
import { useRouter, useLocalSearchParams } from 'expo-router';

const router = useRouter();
router.push(`/product/${id}`);
router.push('/checkout');
router.replace('/');
router.back();

const { id } = useLocalSearchParams<{ id: string }>();
```

Business screens **must** be wrapped in `<RouteGuard path="/inventory">`. Screens
needing any signed-in user use `<RouteGuard path="/" requireAuth>`. The server
authorises every write independently, but without the guard a shopper who
deep-links into `/dashboard` sees a store's takings.

---

## 8. Things that will bite you

**Signup must mark itself in flight.** Before POSTing a new store or profile row:

```tsx
import { markSignupInFlight, clearSignupInFlight } from '@/context/AuthContext';
markSignupInFlight();
try { /* create the store/profile row */ } finally { clearSignupInFlight(); }
```

Skipping this makes AuthContext race the signup and stamp a brand-new **business**
account as a plain customer. This was a real, repeatedly-reported production bug.
Read the comments in `src/context/AuthContext.tsx` before touching auth.

**OAuth returns through a deep link, not a URL.** `detectSessionInUrl` is off.
`auth/callback.tsx` must take the code from the deep link and call
`supabase.auth.exchangeCodeForSession(code)` itself. Use `expo-auth-session` +
`expo-web-browser`; the scheme is `hamarmall`.

**Sellers cannot buy from themselves.** `addToCart` already blocks it. Don't add
a second check, and don't bypass it.

**Stock is authoritative from the server.** Use `getStock(id)`, and `adjustStock`
for relative changes — it sends a delta so two cashiers can't overwrite each
other.

**The POS must work offline.** `src/lib/offlineQueue.ts` is ported and functional.
A sale rung up with no signal queues and syncs later; do not make the POS require
a network round-trip to complete a sale.

**16px minimum font size in text inputs.** `Input` enforces it. Don't override.

**Touch targets ≥ 44px.** `layout.touchTarget`.

---

## 9. Native capabilities

Installed and configured — use them instead of web equivalents:

| Need | Use |
|---|---|
| Barcode scanning (POS) | `expo-camera` `CameraView` with `barcodeScannerSettings` |
| Product / profile photos | `expo-image-picker` |
| Images | `expo-image` with `cachePolicy="memory-disk"` (never RN `Image`) |
| Location | `useLiveLocation()` from `@/lib/useLiveLocation` |
| Maps | `Linking.openURL()` to the native maps app — no map SDK is installed |
| Receipts / exports | `downloadWithAuth()` from `@/lib/downloadFile`, or `expo-print` |
| Haptics | `expo-haptics` — `Button` and `QtyStepper` already do this |
| Clipboard | `expo-clipboard` |
| Connectivity | `isOnline()` from `@/lib/compat/net` |

---

## 10. Quality bar

- **TypeScript strict. `npx tsc --noEmit` must pass.** No `any`, no `@ts-ignore`.
- Every list has a loading state (`Skeleton`, not a bare spinner where the shape
  is known), an empty state with a way forward, and an error state with a retry.
- Every async action shows progress and reports failure via `toast(msg, 'error')`.
  Silent failure is not acceptable — users are on flaky connections and need to
  know whether a sale went through.
- Comments explain **why**, not what. Match the density of the existing code.
- No dead code, no placeholder text, no `console.log` left behind.
- If a web feature genuinely does not translate to a phone, implement the closest
  sensible thing and say so in your report. Do not silently drop it.

---

## 11. Before you finish

```bash
cd mobile
npx tsc --noEmit
```

Then report: which files you wrote, anything you had to leave out, and anything
you need added to the UI kit.
