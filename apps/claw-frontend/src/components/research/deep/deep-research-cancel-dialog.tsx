import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { useDeepResearchCancel } from '@/hooks/research/use-deep-research-cancel';
import type { DeepResearchCancelDialogProps } from '@/types/deep-research-jobs.types';

/** Asks before a job is cancelled, with what the cancel costs. Drawn only while the question is open. */
export function DeepResearchCancelDialog({
  t,
  jobId,
  money,
  onClose,
}: DeepResearchCancelDialogProps): React.ReactElement {
  const cancel = useDeepResearchCancel(jobId, money, onClose);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('deepResearchChat.cancel.title')}
      description={cancel.body}
      confirmLabel={t('deepResearchChat.cancel.confirm')}
      cancelLabel={t('deepResearchChat.cancel.keep')}
      onConfirm={cancel.cancel}
      isConfirming={cancel.isCancelling}
    />
  );
}
