/**
 * Order status vocabulary, shared by the orders list and the tracking screen.
 *
 * Transcribed from views/OrdersView.tsx. The colours are literal hex here
 * rather than theme tokens because they are a *status scale*, not brand colour
 * — they must stay distinguishable from each other and match the web app's
 * badges exactly, so a seller comparing the two sees the same thing.
 */

export interface StatusStyle {
  label: string;
  color: string;
  bg: string;
}

export const STATUS_MAP: Record<string, StatusStyle> = {
  completed:    { label: 'Completed',  color: '#059669', bg: '#D1FAE5' },
  pending:      { label: 'Pending',    color: '#D97706', bg: '#FEF3C7' },
  processing:   { label: 'Processing', color: '#2563EB', bg: '#DBEAFE' },
  shipped:      { label: 'Shipped',    color: '#4F46E5', bg: '#E0E7FF' },
  cancelled:    { label: 'Cancelled',  color: '#DC2626', bg: '#FEE2E2' },
  refunded:     { label: 'Refunded',   color: '#7C3AED', bg: '#EDE9FE' },
  bulk_pending: { label: 'Bulk Order', color: '#7C3AED', bg: '#EDE9FE' },
  // Soft-deleted: stays in the history forever, excluded from revenue.
  deleted:      { label: '🗑 Deleted', color: '#6B7280', bg: '#F3F4F6' },
};

export function statusStyle(status: string): StatusStyle {
  return STATUS_MAP[status] ?? STATUS_MAP.pending;
}

/**
 * An order only moves FORWARD through fulfilment — the server enforces the same
 * rule, so offering an earlier stage would just produce a rejected write and a
 * confused seller. Returns the current stage, everything after it, and a cancel
 * exit.
 */
const STAGES = ['pending', 'processing', 'shipped', 'completed'];

export function statusChoices(current: string): string[] {
  if (current === 'bulk_pending') return ['bulk_pending', ...STAGES.slice(1), 'cancelled'];
  const idx = STAGES.indexOf(current);
  if (idx === -1) return [current]; // terminal — nothing to offer
  return [...STAGES.slice(idx), 'cancelled'];
}

export const PAY_ICON: Record<string, string> = {
  waafi: '📱',
  cash: '💵',
  card: '💳',
  bulk: '📦',
  sifalo: '📱',
  invoice: '📋',
};

export function payIcon(method: string): string {
  return PAY_ICON[method] ?? '💳';
}
