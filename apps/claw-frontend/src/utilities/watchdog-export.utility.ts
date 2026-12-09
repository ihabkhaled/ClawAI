import type { WatchdogExportDataset } from '@/enums/watchdog-export-dataset.enum';
import type { WatchdogExportFormat } from '@/enums/watchdog-export-format.enum';

/**
 * The name from `Content-Disposition`, only when it is a bare file name; a missing or odd header falls back
 * to `watchdog-<dataset>.<format>`. The server's text is never used as a path.
 */
export function resolveWatchdogExportFilename(
  disposition: string | null,
  dataset: WatchdogExportDataset,
  format: WatchdogExportFormat,
): string {
  const match = /filename="?([^";]+)"?/iu.exec(disposition ?? '');
  const name = (match?.[1] ?? '').trim();
  return /^\w[\w.-]{0,119}$/u.test(name) ? name : `watchdog-${dataset}.${format}`;
}
