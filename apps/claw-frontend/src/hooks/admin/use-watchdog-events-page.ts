import { useWatchdogEventsTable } from '@/hooks/admin/use-watchdog-events-table';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import { useTranslation } from '@/lib/i18n';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogEventsView } from '@/types/watchdog-explorer.types';

/** Controller of `/admin/security/watchdog/events`. */
export function useWatchdogEventsPage(): { t: TranslateFunction; events: WatchdogEventsView } {
  const { t } = useTranslation();
  return { t, events: useWatchdogEventsTable(useWatchdogUrlParams()) };
}
