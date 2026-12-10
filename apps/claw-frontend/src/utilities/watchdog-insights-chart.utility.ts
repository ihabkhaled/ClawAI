import { WATCHDOG_SEVERITY_LABEL_KEYS } from '@/constants/watchdog-explorer.constants';
import { WatchdogExplorerSeverity } from '@/enums/watchdog-explorer-severity.enum';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogInsightsBucket } from '@/types/watchdog-explorer.types';
import { formatDateTimeSafe } from '@/utilities';

/** One period in words, with its count per severity, so the bar colours are never the only carrier. */
export function getWatchdogBucketText(
  t: TranslateFunction,
  bucket: WatchdogInsightsBucket,
): string {
  const total = t('adminWatchdog.explorer.insights.bucket', {
    time: formatDateTimeSafe(bucket.bucketStart),
    count: bucket.count,
  });
  const parts = Object.values(WatchdogExplorerSeverity).flatMap((severity) => {
    const count = bucket.bySeverity?.[severity] ?? 0;
    return count === 0 ? [] : [`${t(WATCHDOG_SEVERITY_LABEL_KEYS[severity])}: ${count}`];
  });
  return parts.length === 0 ? total : `${total} (${parts.join(', ')})`;
}
