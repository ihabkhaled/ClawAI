import { Permission } from '@/enums';
import { useWatchdogAutoBlock } from '@/hooks/admin/use-watchdog-auto-block';
import { useWatchdogBlockLists } from '@/hooks/admin/use-watchdog-block-lists';
import { useWatchdogUnblock } from '@/hooks/admin/use-watchdog-unblock';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import type { WatchdogBlocksPageController } from '@/types/watchdog-response.types';

/** Controller of `/admin/security/watchdog/blocks`. */
export function useWatchdogBlocksPage(): WatchdogBlocksPageController {
  const { t } = useTranslation();
  const { can } = usePermissions();
  const autoBlock = useWatchdogAutoBlock();
  const lists = useWatchdogBlockLists();
  const unblock = useWatchdogUnblock();
  return { t, canManage: can(Permission.ADMIN_SYSTEM_VIEW), ...autoBlock, lists, unblock };
}
