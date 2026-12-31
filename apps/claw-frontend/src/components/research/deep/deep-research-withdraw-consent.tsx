import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { Button } from '@/components/ui/button';
import { useDeepResearchWithdraw } from '@/hooks/research/use-deep-research-withdraw';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchWithdrawConsentProps } from '@/types/deep-research-disclosure.types';

/** Shown while a job holds a privacy consent that can still be taken back. */
export function DeepResearchWithdrawConsent({
  jobId,
}: DeepResearchWithdrawConsentProps): React.ReactElement {
  const { t } = useTranslation();
  const consent = useDeepResearchWithdraw(jobId);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="deep-research-withdraw"
        onClick={() => consent.setOpen(true)}
      >
        {t('deepResearch.disclosure.withdraw')}
      </Button>
      <ConfirmDialog
        open={consent.open}
        onOpenChange={consent.setOpen}
        title={t('deepResearch.disclosure.withdrawTitle')}
        description={t('deepResearch.disclosure.withdrawBody')}
        confirmLabel={t('deepResearch.disclosure.withdraw')}
        cancelLabel={t('common.cancel')}
        onConfirm={consent.withdraw}
        isConfirming={consent.isWithdrawing}
      />
    </>
  );
}
