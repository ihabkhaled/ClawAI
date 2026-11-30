import { ProductFeature } from '@claw/shared-types';

import { useToggle } from '@/hooks/common/use-toggle';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useTranslation } from '@/lib/i18n';
import type { UseThreadsPageResult } from '@/types/thread-publication.types';

/**
 * Controller for /threads, the owner's list. The list stays for everyone (managing and answering
 * readers is never switched off); only "create" follows Thread creation access (ADR-242).
 */
export function useThreadsPage(): UseThreadsPageResult {
  const { t } = useTranslation();
  const access = useFeatureAccess(ProductFeature.THREAD_GENERATION);
  const createDialog = useToggle(false);
  const upgradeDialog = useToggle(false);

  return {
    t,
    access,
    isCreateOpen: createDialog.isOpen,
    openCreate: createDialog.open,
    setCreateOpen: (open) => (open ? createDialog.open() : createDialog.close()),
    isUpgradeOpen: upgradeDialog.isOpen,
    openUpgrade: upgradeDialog.open,
    setUpgradeOpen: (open) => (open ? upgradeDialog.open() : upgradeDialog.close()),
  };
}
