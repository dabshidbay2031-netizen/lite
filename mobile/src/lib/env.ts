/**
 * Runtime configuration.
 *
 * Everything here is read from `EXPO_PUBLIC_*` variables, which Expo inlines at
 * build time and which are safe to ship in the binary (they are the same values
 * the website already serves to every browser). Secrets — the Supabase service
 * role key, Sifalo credentials, the Anthropic key — stay on the server behind
 * the existing Next.js API routes and are never bundled here.
 *
 * Set these in `mobile/.env` for local development, and as EAS build secrets
 * for release builds.
 */

/**
 * Where the API lives. The mobile app does NOT reimplement the backend: it
 * calls the same ~70 Next.js route handlers the website already runs, so both
 * clients stay in lockstep automatically.
 *
 * Point this at a LAN address (e.g. http://192.168.1.5:3000) to develop against
 * a local `npm run dev` — a phone cannot reach `localhost`.
 */
export const API_BASE = (
  process.env.EXPO_PUBLIC_API_URL ?? 'https://hamarmall.com'
).replace(/\/$/, '');

export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

/** UIDs with platform-admin access. Mirrors NEXT_PUBLIC_ADMIN_UIDS on the web. */
export const ADMIN_UIDS: string[] = String(process.env.EXPO_PUBLIC_ADMIN_UIDS ?? '')
  .split(',')
  .map((s: string) => s.trim())
  .filter(Boolean);

/** Deep-link scheme registered in app.json — used for OAuth return trips. */
export const APP_SCHEME = 'hamarmall';

export const IS_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
