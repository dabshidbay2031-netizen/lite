/**
 * PORTED FROM THE WEB APP — lib/useHeroBanner.ts.
 *
 * Lives under components/browse rather than src/lib because src/lib is frozen
 * for this batch; the behaviour is a byte-for-byte port of the web hook, so it
 * can be moved down into src/lib unchanged later.
 *
 * The banner copy/photo is admin-configurable (Admin → Storefront). We render
 * the last banner THIS device saw before the fetch resolves, so a cold start
 * never flashes the hardcoded default over a live campaign.
 */

import { useCallback, useEffect, useState } from 'react';
import { useRealtimePing } from '@/lib/useRealtimePing';

export interface HeroBanner {
  enabled:  boolean;
  imageUrl: string;
  tag:      string;
  title:    string;
  subtitle: string;
  ctaLabel: string;
}

/** Matches the server-side fallback in app/api/settings/hero/route.ts. */
const DEFAULT_HERO: HeroBanner = {
  enabled:  true,
  imageUrl: '',
  tag:      '🔥 Hot Deals',
  title:    'Up to 30% Off This Week',
  subtitle: 'Limited time offers on top products',
  ctaLabel: 'Shop Now',
};

const CACHE_KEY = 'mg_c_hero';

function readCachedHero(): HeroBanner | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as HeroBanner) : null;
  } catch { return null; }
}

export function useHeroBanner(): HeroBanner {
  const [hero, setHero] = useState<HeroBanner>(DEFAULT_HERO);

  useEffect(() => { const c = readCachedHero(); if (c) setHero(c); }, []);

  const load = useCallback(() => {
    fetch('/api/settings/hero')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!d) return;
        setHero(d as HeroBanner);
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch { /* storage full */ }
      })
      .catch(() => { /* keep last-known / defaults */ });
  }, []);

  useEffect(() => { load(); }, [load]);
  // An admin saving a new banner swaps it live on every open storefront.
  useRealtimePing(['settings'], load);

  return hero;
}
