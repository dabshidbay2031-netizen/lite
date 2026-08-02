import { useEffect, useState } from 'react';
import * as Location from 'expo-location';

export interface LiveLocation {
  latitude: number;
  longitude: number;
}

/**
 * Watch the device's position, for delivery addresses and the "stores near me"
 * ordering. React Native port of the web hook (which used
 * `navigator.geolocation.watchPosition`).
 *
 * Returns null until a fix arrives, or permanently if the user declines — every
 * caller already treats null as "we don't know where they are" and falls back
 * to an unsorted list, so a refusal degrades gracefully and is never fatal.
 */
export function useLiveLocation(enabled = true): LiveLocation | null {
  const [coords, setCoords] = useState<LiveLocation | null>(null);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted' || cancelled) return;

      subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          // A shopper's position only matters at street granularity here.
          // Tighter settings wake the GPS chip constantly and drain the battery
          // for no visible benefit.
          distanceInterval: 50,
          timeInterval: 15000,
        },
        position => {
          if (cancelled) return;
          setCoords({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
        },
      );

      // A watch can take a while to produce its first fix; the last known
      // position is instant and almost always good enough to sort a list.
      const last = await Location.getLastKnownPositionAsync();
      if (last && !cancelled) {
        setCoords(prev => prev ?? {
          latitude: last.coords.latitude,
          longitude: last.coords.longitude,
        });
      }
    })().catch(() => { /* location unavailable — callers handle null */ });

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [enabled]);

  return coords;
}
