/**
 * Hand a CSV the app built itself to the OS share sheet.
 *
 * `downloadWithAuth` covers every export the SERVER generates (the credit
 * ledger, the admin archive). The dashboard report has no server route — on the
 * web it is `window.print()` of an HTML document, which has no phone
 * equivalent — so that one file is composed on-device by `lib/dashboardCsv.ts`
 * and lands here. The CSV text itself is never written in this file: escaping
 * and money rounding stay in the shared module, so the app's numbers and the
 * website's numbers cannot drift.
 *
 * Same "there is no Downloads folder" reasoning as `lib/downloadFile.ts`: the
 * file is written to the cache directory and immediately offered to whatever
 * the user picks — Files, Drive, WhatsApp.
 */

// The `legacy` entry point, deliberately — see the note in lib/downloadFile.ts.
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

/** Save `csv` under `filename` and open the share sheet. */
export async function shareCsv(filename: string, csv: string): Promise<void> {
  const safe = filename.replace(/[/\\?%*:|"<>]/g, '-');
  const target = `${FileSystem.cacheDirectory}${safe}`;

  await FileSystem.writeAsStringAsync(target, csv, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(target, {
      mimeType: 'text/csv',
      dialogTitle: safe,
      UTI: 'public.comma-separated-values-text',
    });
  }
}
