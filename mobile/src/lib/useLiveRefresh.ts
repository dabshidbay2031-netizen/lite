import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

interface Options {
  /** Poll cadence in ms while the app is in the foreground. Default 12s. */
  intervalMs?: number;
  /** Turn the whole thing off (e.g. until an id is known). Default true. */
  enabled?: boolean;
}

/**
 * Keep a screen live without a manual refresh. React Native port of the web
 * hook — same contract, same call sites.
 *
 * Calls `fn` again:
 *   • on a steady interval, but ONLY while the app is in the FOREGROUND (no
 *     background polling — saves battery and mobile data, which matters a lot
 *     more on a phone than it did on the web),
 *   • the moment the app returns to the foreground, so switching back from
 *     WhatsApp shows fresh data instantly.
 *
 * It does NOT fire on mount — screens already do their own initial fetch — so
 * it layers cleanly on top of existing load logic.
 *
 * `document.hidden` and the window 'focus' event have no equivalent here; the
 * AppState 'active' status is the direct analogue and covers both cases.
 */
export function useLiveRefresh(fn: () => void | Promise<void>, opts: Options = {}) {
  const { intervalMs = 12000, enabled = true } = opts;
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled) return;

    const isActive = () => AppState.currentState === 'active';
    const run = () => { if (isActive()) fnRef.current(); };

    let timer: ReturnType<typeof setInterval> | null = setInterval(run, intervalMs);

    // Fire on the transition INTO the foreground only. AppState also emits
    // 'inactive' on iOS for transient interruptions (the control centre, an
    // incoming call banner); refreshing on those would double-fire for a user
    // who never actually left.
    let previous: AppStateStatus = AppState.currentState;
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active' && previous !== 'active') fnRef.current();
      previous = next;
    });

    return () => {
      if (timer) clearInterval(timer);
      timer = null;
      sub.remove();
    };
  }, [intervalMs, enabled]);
}
