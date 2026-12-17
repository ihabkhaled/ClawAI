'use client';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { useProviderUsage } from '@/hooks/research/use-research-provider-templates';
import { useTranslation } from '@/lib/i18n';
import type { ResearchProviderDeleteConfirmProps } from '@/types/research-provider-template.types';

/** The Delete confirmation. Delete archives on the server, so it names what else shares the key before it goes. */
export function ResearchProviderDeleteConfirm({
  provider,
  onConfirm,
  onCancel,
  isPending,
}: ResearchProviderDeleteConfirmProps): React.ReactElement {
  const { t } = useTranslation();
  const { usage } = useProviderUsage(provider?.id ?? '', provider !== null);
  const shared = usage?.sameVendorRows ?? [];
  const lines = [
    t('researchProviderEdit.deleteDescription'),
    t('researchProviderTemplates.archiveDescription'),
    shared.length > 0
      ? t('researchProviderTemplates.archiveShared', { names: shared.join(', ') })
      : '',
    usage?.onlyAskableProvider === true ? t('researchProviderTemplates.archiveOnly') : '',
  ];
  return (
    <ConfirmDialog
      open={provider !== null}
      onOpenChange={(open) => (open ? undefined : onCancel())}
      title={t('researchProviderEdit.deleteTitle', { name: provider?.name ?? '' })}
      description={lines.filter((line) => line.length > 0).join(' ')}
      confirmLabel={t('researchProviderEdit.delete')}
      cancelLabel={t('common.cancel')}
      onConfirm={onConfirm}
      isConfirming={isPending}
    />
  );
}
