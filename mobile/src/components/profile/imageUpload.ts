/**
 * Upload a single photo (a profile avatar or a store logo) to Supabase Storage
 * and return its public URL. Shared by CustomerProfile and StoreProfile rather
 * than duplicated — both need exactly the same "pick → upload → get URL" shape.
 *
 * Uses the same `product-images` bucket the web app's ProductImageUpload
 * writes to, so an avatar and a product photo are indistinguishable to
 * storage and nothing new needs provisioning.
 */

import * as ImagePicker from 'expo-image-picker';
import { getSupabase } from '@/lib/supabase';

const MAX_BYTES = 20 * 1024 * 1024;

export type PickResult =
  | { ok: true; url: string }
  | { ok: false; reason: 'cancelled' }
  | { ok: false; reason: 'too-large' | 'upload-failed'; message: string };

export interface PickOptions {
  /** Force a square crop — right for an avatar/logo, wrong for a product
   *  photo (the web app never crops those). Default true. */
  square?: boolean;
}

export async function pickAndUploadImage(pathPrefix: string, opts: PickOptions = {}): Promise<PickResult> {
  const { square = true } = opts;
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    return { ok: false, reason: 'upload-failed', message: 'Photo library access is needed.' };
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    quality: 0.85,
    allowsEditing: square,
    aspect: square ? [1, 1] : undefined,
  });
  if (result.canceled || !result.assets?.[0]) return { ok: false, reason: 'cancelled' };

  const asset = result.assets[0];
  if (asset.fileSize && asset.fileSize > MAX_BYTES) {
    return { ok: false, reason: 'too-large', message: 'Photo must be under 20 MB.' };
  }

  try {
    const sb = getSupabase();
    const ext = (asset.uri.split('.').pop() ?? 'jpg').split('?')[0];
    const path = `${pathPrefix}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

    const response = await fetch(asset.uri);
    const blob = await response.blob();

    const { error } = await sb.storage.from('product-images').upload(path, blob, {
      upsert: false,
      contentType: asset.mimeType ?? 'image/jpeg',
    });
    if (error) return { ok: false, reason: 'upload-failed', message: error.message };

    const { data } = sb.storage.from('product-images').getPublicUrl(path);
    return { ok: true, url: data.publicUrl };
  } catch (e) {
    return {
      ok: false,
      reason: 'upload-failed',
      message: e instanceof Error ? e.message : 'Upload failed.',
    };
  }
}
