import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { DeepResearchConsentDialogProps } from '@/types/deep-research-jobs.types';

/**
 * Asked every time a job is paid for from credit (never remembered): what it costs, then
 * "Pay and start" or "Cancel". The price comes from the server's allowance, not from this page.
 */
export function DeepResearchConsentDialog({
  t,
  open,
  price,
  isStarting,
  onConfirm,
  onClose,
}: DeepResearchConsentDialogProps): React.ReactElement {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md" data-testid="deep-research-consent">
        <DialogHeader>
          <DialogTitle>{t('deepResearchJobs.consent.title')}</DialogTitle>
          <DialogDescription>
            {price === ''
              ? t('deepResearchJobs.consent.bodyNoPrice')
              : t('deepResearchJobs.consent.body', { price })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={isStarting}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={onConfirm}
            isLoading={isStarting}
            data-testid="deep-research-consent-confirm"
          >
            {price === ''
              ? t('deepResearchJobs.consent.confirmNoPrice')
              : t('deepResearchJobs.consent.confirm', { price })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
