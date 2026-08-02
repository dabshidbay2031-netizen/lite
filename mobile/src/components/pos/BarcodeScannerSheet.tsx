/**
 * The app's barcode scanner.
 *
 * PORT OF: components/BarcodeScanner.tsx
 *
 * The web build loads html5-qrcode and decodes frames in JavaScript, because a
 * browser has nothing better. Here the decoder is the platform's own — MLKit on
 * Android, AVFoundation on iOS — driven by `CameraView`'s
 * `barcodeScannerSettings`. That is the single biggest reason this app exists as
 * a native build: a shopkeeper scanning a shelf of goods gets a hit in a frame
 * or two instead of a second of JPEG decoding per attempt on a cheap phone.
 *
 * A scan fires a success haptic. The cashier is looking at the customer, not the
 * screen, so the confirmation has to be felt rather than read.
 *
 * Manual entry stays available: barcodes get scuffed, and a till that cannot
 * take a typed number stops the queue.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Icon, Input, Text } from '@/ui';
import { colors, layout, radius, space } from '@/theme';

/** Retail symbologies — what a product lookup actually wants. */
const RETAIL_FORMATS: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e'];

/** Everything the platform can read, for a store using its own labels. */
const ANY_FORMAT: BarcodeType[] = [
  ...RETAIL_FORMATS,
  'code128', 'code39', 'code93', 'itf14', 'codabar', 'qr', 'pdf417', 'datamatrix', 'aztec',
];

export interface BarcodeScannerSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Called with the cleaned code. The sheet does NOT close itself — the POS
   *  keeps scanning item after item, inventory closes after one hit. */
  onDetected: (code: string) => void;
  title?: string;
  /** Accept any symbology rather than numeric retail barcodes only. */
  allowAnyFormat?: boolean;
  /** Stay open and keep scanning after a hit (the till's rapid-fire mode). */
  continuous?: boolean;
}

export function BarcodeScannerSheet({
  visible,
  onClose,
  onDetected,
  title = 'Scan Barcode',
  allowAnyFormat = false,
  continuous = false,
}: BarcodeScannerSheetProps) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [manual, setManual] = useState('');
  const [lastCode, setLastCode] = useState('');

  /* The native decoder fires on EVERY frame it can read, which is ~10 a second
     on the same barcode. Gate on the code plus a cooldown rather than a plain
     "already fired" flag, so continuous mode can still take the next item. */
  const cooldown = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  useEffect(() => {
    if (!visible) return;
    cooldown.current = { code: '', at: 0 };
    setLastCode('');
    setManual('');
    setTorch(false);
  }, [visible]);

  // Asking on open rather than on mount: the prompt should follow the tap that
  // asked for the camera, not appear the first time the till screen loads.
  useEffect(() => {
    if (visible && permission && !permission.granted && permission.canAskAgain) {
      requestPermission().catch(() => {});
    }
  }, [visible, permission, requestPermission]);

  const accept = useCallback((raw: string) => {
    const code = raw.trim().replace(/\s/g, '');
    if (!code) return;
    const now = Date.now();
    if (cooldown.current.code === code && now - cooldown.current.at < 1800) return;
    cooldown.current = { code, at: now };
    setLastCode(code);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onDetected(code);
    if (!continuous) onClose();
  }, [continuous, onClose, onDetected]);

  const formats = allowAnyFormat ? ANY_FORMAT : RETAIL_FORMATS;

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + space[2] }]}>
          <Text variant="heading" tone="onPrimary" style={styles.headerTitle}>{title}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close the scanner"
            hitSlop={10}
            onPress={onClose}
            style={styles.headerBtn}
          >
            <Icon name="close" size={24} color={colors.onPrimary} />
          </Pressable>
        </View>

        <View style={styles.stage}>
          {permission?.granted ? (
            <>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                enableTorch={torch}
                barcodeScannerSettings={{ barcodeTypes: formats }}
                onBarcodeScanned={result => accept(result.data)}
              />
              {/* Aim box. Purely an affordance — the native decoder reads the
                  whole frame, so a code outside it still scans. */}
              <View pointerEvents="none" style={styles.aimWrap}>
                <View style={styles.aim} />
                <Text variant="bodySm" tone="onPrimary" align="center" style={styles.aimHint}>
                  {lastCode ? `✓ ${lastCode}` : 'Point the camera at the barcode'}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={torch ? 'Turn the light off' : 'Turn the light on'}
                onPress={() => setTorch(t => !t)}
                style={styles.torch}
              >
                <Text variant="label" tone="onPrimary">{torch ? '🔦 Light on' : '🔦 Light off'}</Text>
              </Pressable>
            </>
          ) : (
            <View style={styles.denied}>
              <Text style={styles.deniedEmoji}>📷</Text>
              <Text variant="heading" tone="onPrimary" align="center">
                {permission == null ? 'Starting the camera…' : 'Camera access is off'}
              </Text>
              <Text variant="bodySm" tone="onPrimary" align="center" style={styles.deniedBody}>
                {permission?.canAskAgain === false
                  ? 'Turn the camera on for Hamar Mall in your phone’s Settings, or type the barcode below.'
                  : 'Allow the camera to scan barcodes, or type the barcode below.'}
              </Text>
              {permission?.canAskAgain ? (
                <Button title="Allow camera" onPress={() => { requestPermission().catch(() => {}); }} />
              ) : null}
            </View>
          )}
        </View>

        {/* Manual fallback — always there, never behind a disclosure. A worn
            label at a busy counter is the moment you least want to go hunting. */}
        <View style={[styles.manual, { paddingBottom: insets.bottom + space[4] }]}>
          <Input
            placeholder="Or type the barcode…"
            value={manual}
            onChangeText={setManual}
            keyboardType={allowAnyFormat ? 'default' : 'number-pad'}
            autoCapitalize="characters"
            returnKeyType="done"
            onSubmitEditing={() => { accept(manual); setManual(''); }}
            containerStyle={styles.manualField}
          />
          <Button
            title="Enter"
            disabled={!manual.trim()}
            onPress={() => { accept(manual); setManual(''); }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: layout.screenPadding,
    paddingBottom: space[3],
  },
  headerTitle: { flex: 1, color: colors.onPrimary },
  headerBtn: {
    width: layout.touchTarget,
    height: layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },

  stage: { flex: 1, overflow: 'hidden' },
  aimWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: space[4] },
  aim: {
    width: '78%',
    height: 150,
    borderWidth: 3,
    borderColor: colors.onPrimary,
    borderRadius: radius.md,
    backgroundColor: 'transparent',
  },
  aimHint: { paddingHorizontal: space[6] },
  torch: {
    position: 'absolute',
    bottom: space[4],
    alignSelf: 'center',
    minHeight: layout.touchTarget,
    justifyContent: 'center',
    paddingHorizontal: space[5],
    borderRadius: radius.pill,
    backgroundColor: colors.overlay,
  },

  denied: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[2], padding: space[6] },
  deniedEmoji: { fontSize: 48 },
  deniedBody: { marginBottom: space[3] },

  manual: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[2],
    paddingHorizontal: layout.screenPadding,
    paddingTop: space[3],
    backgroundColor: colors.surface,
  },
  manualField: { flex: 1 },
});

export default BarcodeScannerSheet;
