'use client';

import { Share2 } from 'lucide-react';

import { DeepResearchSharePanel } from '@/components/research/deep/deep-research-share-panel';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useDeepResearchShareOffered } from '@/hooks/research/use-deep-research-share-offered';
import type { DeepResearchShareDialogProps } from '@/types/deep-research-share.types';

/** The share button of one job; the panel exists only while the dialog is open. */
export function DeepResearchShareDialog({
  t,
  jobId,
}: DeepResearchShareDialogProps): React.ReactElement | null {
  const { isOffered } = useDeepResearchShareOffered(jobId);
  if (!isOffered) {
    return null;
  }
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" data-testid="deep-detail-share">
          <Share2 className="me-1 h-4 w-4" aria-hidden="true" />
          {t('deepResearchShare.button')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('deepResearchShare.title')}</DialogTitle>
          <DialogDescription>{t('deepResearchShare.description')}</DialogDescription>
        </DialogHeader>
        <DeepResearchSharePanel t={t} jobId={jobId} />
      </DialogContent>
    </Dialog>
  );
}
