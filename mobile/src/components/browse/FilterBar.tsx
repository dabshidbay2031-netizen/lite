/**
 * The filter controls shared by Explore, Search and a storefront: a scrolling
 * chip row for categories/subcategories, and the Mogadishu district picker.
 *
 * The web app renders the district filter as a native `<select>`. There is no
 * such control in React Native, and a wheel picker hides its options behind a
 * tap either way — so it becomes a summary row that opens the app's bottom
 * sheet. Same information, one extra tap, and the current selection stays
 * readable on a 5-inch screen.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Chip, Icon, Sheet, Text } from '@/ui';
import { colors, layout, radius, space } from '@/theme';
import type { Category, SubCategory } from '@/lib/types';

/* ── Chip rows ────────────────────────────────────────────────────── */

export interface ChipRowProps {
  children: React.ReactNode;
  /** Tighter vertical padding for a second (subcategory) row. */
  dense?: boolean;
}

/** Horizontally scrolling rail of chips. */
export function ChipRow({ children, dense }: ChipRowProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.chipRow, dense && styles.chipRowDense]}
      // Chips are small targets in a scroll view; without this the first tap
      // after a fling is swallowed as a "stop scrolling" gesture.
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export interface CategoryChipsProps {
  categories: Category[];
  active: string;
  onChange: (id: string) => void;
}

export function CategoryChips({ categories, active, onChange }: CategoryChipsProps) {
  return (
    <ChipRow>
      <Chip label="All" active={active === 'all'} onPress={() => onChange('all')} />
      {categories.map(cat => (
        <Chip
          key={cat.id}
          label={`${cat.icon} ${cat.name}`}
          active={active === cat.id}
          onPress={() => onChange(cat.id)}
        />
      ))}
    </ChipRow>
  );
}

export interface SubCategoryChipsProps {
  subs: SubCategory[];
  active: string;
  onChange: (id: string) => void;
  /** "All" by default; a storefront says "All Electronics". */
  allLabel?: string;
}

export function SubCategoryChips({ subs, active, onChange, allLabel = 'All' }: SubCategoryChipsProps) {
  if (subs.length === 0) return null;
  return (
    <ChipRow dense>
      <Chip label={allLabel} active={active === 'all'} onPress={() => onChange('all')} />
      {subs.map(s => (
        <Chip
          key={s.id}
          label={`${s.icon} ${s.name}`}
          active={active === s.id}
          onPress={() => onChange(s.id)}
        />
      ))}
    </ChipRow>
  );
}

/* ── District filter ──────────────────────────────────────────────── */

export interface DistrictFilterProps {
  /** 'all' or a district name. */
  value: string;
  districts: string[];
  onChange: (value: string) => void;
}

export function DistrictFilter({ value, districts, onChange }: DistrictFilterProps) {
  const [open, setOpen] = useState(false);
  if (districts.length === 0) return null;

  const pick = (next: string) => { onChange(next); setOpen(false); };

  return (
    <>
      <View style={styles.districtRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Filter by district. Currently ${value === 'all' ? 'all Mogadishu' : value}`}
          onPress={() => setOpen(true)}
          style={({ pressed }) => [styles.districtButton, pressed && { opacity: 0.85 }]}
        >
          <Icon name="map-pin" size={15} color={colors.primary} />
          <Text variant="bodySm" weight="semibold" truncate style={styles.districtLabel}>
            {value === 'all' ? 'All Mogadishu' : value}
          </Text>
          <Icon name="chevron-down" size={15} color={colors.textMuted} />
        </Pressable>

        {value !== 'all' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear district filter"
            hitSlop={8}
            onPress={() => onChange('all')}
            style={styles.districtClear}
          >
            <Icon name="close" size={16} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <Sheet visible={open} onClose={() => setOpen(false)} title="District">
        <DistrictOption label="All Mogadishu" selected={value === 'all'} onPress={() => pick('all')} />
        {districts.map(name => (
          <DistrictOption
            key={name}
            label={name}
            selected={value === name}
            onPress={() => pick(name)}
          />
        ))}
      </Sheet>
    </>
  );
}

function DistrictOption({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.surfaceAlt }]}
    >
      <Text variant="body" weight={selected ? 'bold' : 'regular'} tone={selected ? 'primary' : 'default'}>
        {label}
      </Text>
      {selected ? <Icon name="check" size={18} color={colors.primary} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    gap: space[2],
    paddingHorizontal: layout.screenPadding,
    paddingVertical: space[2],
  },
  chipRowDense: { paddingTop: 0 },

  districtRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: layout.screenPadding,
    paddingVertical: space[2],
  },
  districtButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: layout.touchTarget,
    paddingHorizontal: space[3],
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  districtLabel: { flex: 1 },
  districtClear: {
    width: layout.touchTarget,
    height: layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },

  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: layout.touchTarget,
    paddingHorizontal: space[2],
    borderRadius: radius.sm,
  },
});
