import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'expo-router';
import { AppState, type AppStateStatus } from 'react-native';
import { useAuth } from '@/context/AuthContext';
import { useRealtimePing } from '@/lib/useRealtimePing';

/**
 * Total number of unread chat messages across all the signed-in user's
 * conversations — powers the Chat tab badge. Refreshes live on an incoming
 * message ping and whenever the route changes (so it clears right after the
 * user reads a thread and navigates away).
 *
 * Port note: the only change from the web hook is where `usePathname` comes
 * from (expo-router rather than the hash router) and using AppState in place
 * of the window 'focus' event.
 */
export function useChatUnread(): number {
  const { user } = useAuth();
  const pathname = usePathname();
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    if (!user) { setCount(0); return; }
    try {
      const res = await fetch(`/api/conversations?userId=${user.id}`);
      const data = await res.json();
      if (Array.isArray(data)) {
        setCount(data.reduce((n, c) => n + (Number(c?.unreadCount) || 0), 0));
      }
    } catch { /* keep last known count */ }
  }, [user]);

  useEffect(() => { load(); }, [load, pathname]);
  useRealtimePing([user ? `user:${user.id}` : null], load);

  // Polling fallback: realtime broadcast isn't always available, so without
  // this the badge would only update on navigation. Poll every 20s while in the
  // foreground, and immediately on return from the background.
  useEffect(() => {
    if (!user) return;
    const id = setInterval(() => {
      if (AppState.currentState === 'active') load();
    }, 20000);

    let previous: AppStateStatus = AppState.currentState;
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active' && previous !== 'active') load();
      previous = next;
    });

    return () => { clearInterval(id); sub.remove(); };
  }, [user, load]);

  return count;
}
