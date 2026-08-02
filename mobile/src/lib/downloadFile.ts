// The `legacy` entry point, deliberately. SDK 54 replaced the string-path API
// with `File`/`Paths` objects; the legacy surface is still shipped and
// supported, and it is the one that takes a base64 write in a single call.
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { authHeaders } from '@/lib/clientAuth';

/**
 * Save a file from an authenticated API route and hand it to the OS share
 * sheet, which is how "download" works on a phone: there is no Downloads folder
 * the user browses, so the file goes straight to whatever they pick — Files,
 * Drive, WhatsApp, email.
 *
 * Every export endpoint is gated on `Authorization: Bearer <jwt>`, so this
 * cannot be a plain link — the request has to carry credentials.
 *
 * Same exported name and signature as the web helper, so callers port over
 * unchanged.
 */
export async function downloadWithAuth(url: string, fallbackName: string): Promise<void> {
  const res = await fetch(url, { headers: await authHeaders() });

  if (!res.ok) {
    // The route returns JSON on failure — surface its message rather than
    // saving an error document as if it were the export.
    let message = `Download failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error) message = String(body.error);
    } catch { /* non-JSON body — keep the status message */ }
    throw new Error(message);
  }

  // Prefer the server's filename: it already encodes the store and date range.
  const name = filenameFromDisposition(res.headers.get('Content-Disposition')) ?? fallbackName;

  // Base64 via FileReader, because RN's fetch has no `Buffer` and writing raw
  // bytes is not supported by the file API. Exports here are spreadsheets and
  // CSVs measured in tens of KB, so holding one in memory is fine.
  const blob = await res.blob();
  const base64 = await blobToBase64(blob);

  const target = `${FileSystem.cacheDirectory}${sanitize(name)}`;
  await FileSystem.writeAsStringAsync(target, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(target, {
      mimeType: res.headers.get('Content-Type') ?? 'application/octet-stream',
      dialogTitle: name,
      UTI: 'public.data',
    });
  }
  // If sharing is unavailable the file still sits in the cache directory, which
  // is the best that can be done without a share target.
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the downloaded file'));
    reader.onload = () => {
      const result = String(reader.result);
      // Strip the `data:<mime>;base64,` prefix FileReader prepends.
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(blob);
  });
}

/** Filenames reach the filesystem here, so strip anything a path could use. */
function sanitize(name: string): string {
  return name.replace(/[/\\?%*:|"<>]/g, '-');
}

/** Pull `filename="…"` out of a Content-Disposition header, if present. */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star) { try { return decodeURIComponent(star[1]); } catch { /* fall through */ } }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1] : null;
}
