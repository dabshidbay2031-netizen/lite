/**
 * Remove several items from the cart, reliably.
 *
 * WHY THIS EXISTS
 * `removeFromCart` builds its next-cart payload from the `state.cart` it
 * captured when the current render created it. Calling it in a loop inside one
 * tick therefore dispatches N payloads all derived from the SAME starting cart,
 * and the last one wins — every item but the last stays in the cart. That is
 * exactly what checkout needs to do ("remove only this shop's items"), so it
 * cannot be papered over with a toast.
 *
 * Queueing the ids and removing ONE PER COMMIT fixes it without touching
 * AppContext: the effect re-runs after each dispatch has landed, so it always
 * holds a fresh `removeFromCart` closed over the updated cart. Filtering the id
 * out of the queue rather than slicing makes a duplicate effect run (React can
 * re-run an effect when `removeFromCart`'s identity changes for an unrelated
 * reason) a harmless no-op instead of silently dropping the next id.
 */

import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/context/AppContext';

export function useCartRemoval(): (ids: number[]) => void {
  const { removeFromCart } = useApp();
  const [queue, setQueue] = useState<number[]>([]);

  useEffect(() => {
    const next = queue[0];
    if (next == null) return;
    removeFromCart(next);
    setQueue(list => list.filter(id => id !== next));
  }, [queue, removeFromCart]);

  return useCallback((ids: number[]) => {
    if (!ids.length) return;
    setQueue(list => [...list, ...ids.filter(id => !list.includes(id))]);
  }, []);
}

export default useCartRemoval;
