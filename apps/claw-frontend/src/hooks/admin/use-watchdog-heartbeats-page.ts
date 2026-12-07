import { useCallback, useMemo } from 'react';

import { WATCHDOG_HEARTBEAT_VIEW_PARAM } from '@/constants/watchdog-explorer.constants';
import { WatchdogHeartbeatView } from '@/enums/watchdog-heartbeat-view.enum';
import { useAdminWatchdogHeartbeats } from '@/hooks/admin/use-admin-watchdog-heartbeats';
import { useWatchdogHistoryTable } from '@/hooks/admin/use-watchdog-history-table';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import { useTranslation } from '@/lib/i18n';
import type { WatchdogHeartbeatsSectionProps } from '@/types/watchdog-explorer.types';
import { parseWatchdogHeartbeatView } from '@/utilities/watchdog-explorer-url.utility';

/** Controller of `/admin/security/watchdog/heartbeats`; `?view=` picks current or history. */
export function useWatchdogHeartbeatsPage(): WatchdogHeartbeatsSectionProps {
  const { t } = useTranslation();
  const url = useWatchdogUrlParams();
  const view = useMemo(() => parseWatchdogHeartbeatView(url.params), [url.params]);
  const { update } = url;
  const setView = useCallback(
    (next: WatchdogHeartbeatView) => update((p) => p.set(WATCHDOG_HEARTBEAT_VIEW_PARAM, next)),
    [update],
  );
  return {
    t,
    heartbeats: useAdminWatchdogHeartbeats(),
    view: { view, setView },
    history: useWatchdogHistoryTable(url, view === WatchdogHeartbeatView.HISTORY),
  };
}
