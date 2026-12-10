import { Permission } from '@/enums';
import { useWatchdogFalsePositives } from '@/hooks/admin/use-watchdog-false-positives';
import { useWatchdogSuppressionForm } from '@/hooks/admin/use-watchdog-suppression-form';
import { useWatchdogSuppressionRevoke } from '@/hooks/admin/use-watchdog-suppression-revoke';
import { useWatchdogSuppressionRules } from '@/hooks/admin/use-watchdog-suppression-rules';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import type { WatchdogSuppressionsPageController } from '@/types/watchdog-triage.types';

/** Controller of `/admin/security/watchdog/suppressions`. */
export function useWatchdogSuppressionsPage(): WatchdogSuppressionsPageController {
  const { t } = useTranslation();
  const { can } = usePermissions();
  const rules = useWatchdogSuppressionRules();
  const falsePositives = useWatchdogFalsePositives();
  const form = useWatchdogSuppressionForm();
  const revoke = useWatchdogSuppressionRevoke();
  return {
    t,
    canManage: can(Permission.ADMIN_SYSTEM_VIEW),
    rules,
    falsePositives,
    form,
    revoke,
  };
}
