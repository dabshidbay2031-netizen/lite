/**
 * Root layout — the app's entry point.
 *
 * Boot order matters and is not negotiable:
 *
 *   1. `installCompat()` runs at MODULE scope, before any other import can
 *      execute code, because the ported web modules reach for `localStorage`
 *      and relative `fetch('/api/…')` the moment they are used.
 *   2. `hydrate()` and the fonts are awaited while the native splash screen is
 *      still up. Rendering before hydration finishes would show a signed-in
 *      user an empty cart for a frame, then repopulate it — a visible flicker
 *      on every cold start.
 *   3. Providers nest in dependency order: AppProvider calls useAuth(), so it
 *      must sit inside AuthProvider.
 */

import { installCompat, hydrate, flushStorage } from '@/lib/compat/install';

installCompat();

import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, View, type AppStateStatus } from 'react-native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Rubik_600SemiBold, Rubik_700Bold } from '@expo-google-fonts/rubik';
import {
  NunitoSans_400Regular,
  NunitoSans_600SemiBold,
  NunitoSans_700Bold,
} from '@expo-google-fonts/nunito-sans';

import { AuthProvider } from '@/context/AuthContext';
import { AppProvider } from '@/context/AppContext';
import { CashierProvider } from '@/context/CashierContext';
import { ToastHost } from '@/ui';
import { colors } from '@/theme';

// Keep the native splash up until we say so. Failing is harmless — it only
// means the splash was already dismissed.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [storageReady, setStorageReady] = useState(false);

  const [fontsReady, fontError] = useFonts({
    Rubik_600SemiBold,
    Rubik_700Bold,
    NunitoSans_400Regular,
    NunitoSans_600SemiBold,
    NunitoSans_700Bold,
  });

  useEffect(() => {
    hydrate().finally(() => setStorageReady(true));
  }, []);

  /* Persist immediately when the app leaves the foreground. The storage shim
     batches writes on a 300ms debounce; without this flush, a user who places
     an order and instantly swipes the app away can lose that last write. */
  useEffect(() => {
    const onChange = (status: AppStateStatus) => {
      if (status !== 'active') void flushStorage();
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, []);

  // A font that fails to download must not hold the app hostage — RN falls back
  // to the system face, which is ugly but usable, and far better than a splash
  // screen that never goes away on a bad connection.
  const ready = storageReady && (fontsReady || !!fontError);

  const onLayout = useCallback(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={styles.root} onLayout={onLayout}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <AuthProvider>
          <CashierProvider>
            <AppProvider>
              <View style={styles.root}>
                <Stack
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: colors.bg },
                    animation: 'slide_from_right',
                  }}
                >
                  <Stack.Screen name="(tabs)" />
                  {/* Auth is presented as a modal stack: signing in interrupts
                      whatever the shopper was doing, and should return them to
                      it rather than replace the tab bar. */}
                  <Stack.Screen
                    name="auth"
                    options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
                  />
                  <Stack.Screen name="checkout" options={{ animation: 'slide_from_bottom' }} />
                </Stack>
                <ToastHost />
              </View>
            </AppProvider>
          </CashierProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
});
