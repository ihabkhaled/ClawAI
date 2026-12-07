import { WATCHDOG_NAV_TABS } from '@/constants/watchdog-explorer.constants';
import { useAppPathname } from '@/hooks/common/use-app-pathname';
import { useTranslation } from '@/lib/i18n';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogNavTab } from '@/types/watchdog-explorer.types';

/** The shared watchdog header: translated tabs with the current route marked. */
export function useWatchdogNav(): { t: TranslateFunction; tabs: WatchdogNavTab[] } {
  const { t } = useTranslation();
  const pathname = useAppPathname();
  return {
    t,
    tabs: WATCHDOG_NAV_TABS.map(({ href, labelKey }) => ({
      href,
      label: t(labelKey),
      isCurrent: pathname === href,
    })),
  };
}
