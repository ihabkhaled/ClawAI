import { Permission } from '@/enums';
import { useAdminWatchdogActions } from '@/hooks/admin/use-admin-watchdog-actions';
import { useAdminWatchdogAlerts } from '@/hooks/admin/use-admin-watchdog-alerts';
import { useAdminWatchdogHeartbeats } from '@/hooks/admin/use-admin-watchdog-heartbeats';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import type { UseAdminSecurityWatchdogPageResult } from '@/types/security-watchdog.types';

/**
 * Controller of `/admin/security/watchdog`. Composes the three independent sections — heartbeat strip,
 * unread alerts, recent actions — each behind its own query so one failing section never blanks the
 * other two. Gated on ADMIN_SYSTEM_VIEW, same as every other admin security read page.
 */
export function useAdminSecurityWatchdogPage(): UseAdminSecurityWatchdogPageResult {
  const { t } = useTranslation();
  const { can } = usePermissions();

  return {
    t,
    canAcknowledge: can(Permission.ADMIN_SYSTEM_VIEW),
    alerts: useAdminWatchdogAlerts(),
    heartbeats: useAdminWatchdogHeartbeats(),
    actions: useAdminWatchdogActions(),
  };
}
