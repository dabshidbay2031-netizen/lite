/**
 * Supplier look-up tables for the catalog grids.
 *
 * Explore, Search and a storefront all need the same four facts about the store
 * behind a product card — its name, whether it is verified, whether it is
 * internet-only, and which Mogadishu district it sits in. Building them once
 * per suppliers change and reading them as O(1) maps is what keeps a card
 * render free of `suppliers.find(...)`, which on a 3,000-card catalog is the
 * difference between a smooth scroll and a visibly stuttering one.
 */

import { useMemo } from 'react';
import { districtFor, MOGADISHU_DISTRICTS } from '@/lib/districts';
import type { Product, Supplier } from '@/lib/types';

export interface StoreMeta {
  /** Recognised district, falling back to the store's free-text location. */
  district:  Map<number, string | null>;
  /** Recognised district ONLY (no free-text) — what the district filter matches. */
  recognized: Map<number, string | null>;
  online:    Map<number, boolean>;
  name:      Map<number, string>;
  verified:  Map<number, boolean>;
}

export function useStoreMeta(suppliers: Supplier[]): StoreMeta {
  return useMemo(() => ({
    district:   new Map(suppliers.map(s =>
      [s.id, districtFor(s.latitude, s.longitude) ?? (s.location || null)])),
    recognized: new Map(suppliers.map(s => [s.id, districtFor(s.latitude, s.longitude)])),
    online:     new Map(suppliers.map(s => [s.id, !!s.onlineOnly])),
    name:       new Map(suppliers.map(s => [s.id, s.name])),
    verified:   new Map(suppliers.map(s => [s.id, !!s.verified])),
  }), [suppliers]);
}

/**
 * Only the districts that actually have products, in alphabetical order, so the
 * picker can never offer an option that resolves to an empty grid.
 */
export function useAvailableDistricts(
  products: Product[],
  recognized: Map<number, string | null>,
): string[] {
  return useMemo(() => {
    const present = new Set<string>();
    for (const p of products) {
      const d = p.supplierId != null ? recognized.get(p.supplierId) : null;
      if (d) present.add(d);
    }
    return MOGADISHU_DISTRICTS
      .filter(d => present.has(d.name))
      .map(d => d.name)
      .sort((a, b) => a.localeCompare(b));
  }, [products, recognized]);
}

/** The props ProductCard needs for one product, derived from the maps above. */
export function storePropsFor(meta: StoreMeta, product: Product) {
  const id = product.supplierId;
  return {
    storeDistrict:   id != null ? meta.district.get(id) ?? null : null,
    storeOnlineOnly: id != null ? meta.online.get(id) ?? false : false,
    storeName:       id != null ? meta.name.get(id) ?? null : null,
    storeVerified:   id != null ? meta.verified.get(id) ?? false : false,
  };
}
