'use client';

import type { ReactElement } from 'react';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { DeepResearchRedirect } from '@/components/research/deep/deep-research-redirect';
import { Button } from '@/components/ui/button';
import { useDeepResearchOwnerPause } from '@/hooks/research/use-deep-research-owner-pause';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchOwnerPauseControlsProps } from '@/types/deep-research-owner-pause.types';
import { deepFinishConsequenceOf } from '@/utilities/deep-research-money.utility';
import { hasDeepOwnerPause } from '@/utilities/deep-research-owner-pause.utility';
import { formatShortDateTime } from '@/utilities/format.utility';

/**
 * The owner's own pause: Pause while the job searches, Resume or Finish now while it waits. Draws nothing unless
 * the server offers one of them.
 */
export function DeepResearchOwnerPauseControls({
  job,
}: DeepResearchOwnerPauseControlsProps): ReactElement | null {
  return hasDeepOwnerPause(job) ? <DeepResearchOwnerPauseActions job={job} /> : null;
}

function DeepResearchOwnerPauseActions({ job }: DeepResearchOwnerPauseControlsProps): ReactElement {
  const { t, locale } = useTranslation();
  const owner = useDeepResearchOwnerPause(job);
  const deadline = job.pause?.deadlineAt ?? null;
  return (
    <div
      className="flex w-full min-w-0 flex-wrap items-center gap-2"
      data-testid="deep-research-owner-pause"
    >
      {job.pauseRequested === true ? (
        <p role="status" className="text-sm">
          {t('deepResearchJobs.ownerPause.pausing')}
        </p>
      ) : null}
      {job.canPause === true ? (
        <Button variant="outline" size="sm" onClick={owner.pause} isLoading={owner.isPausing}>
          {t('deepResearchJobs.ownerPause.pause')}
        </Button>
      ) : null}
      {owner.ref === null ? null : (
        <>
          {deadline === null ? null : (
            <p className="text-muted-foreground w-full text-xs">
              {t('deepResearchJobs.ownerPause.until', {
                deadline: formatShortDateTime(deadline, locale),
              })}
            </p>
          )}
          <Button size="sm" onClick={owner.resume} isLoading={owner.isResuming}>
            {t('deepResearchJobs.ownerPause.resume')}
          </Button>
          {job.redirect === undefined || job.topic === undefined ? null : (
            <DeepResearchRedirect job={job} remaining={job.redirect} pauseRef={owner.ref} />
          )}
          {job.queriesUsed > 0 ? (
            <Button variant="outline" size="sm" onClick={() => owner.setFinishOpen(true)}>
              {t('deepResearchJobs.ownerPause.finish')}
            </Button>
          ) : null}
        </>
      )}
      <ConfirmDialog
        open={owner.finishOpen}
        onOpenChange={owner.setFinishOpen}
        title={t('deepResearchJobs.ownerPause.finishTitle')}
        description={`${t('deepResearchJobs.ownerPause.finishBody')} ${deepFinishConsequenceOf(job.money, t, locale)}`.trim()}
        confirmLabel={t('deepResearchJobs.ownerPause.confirm')}
        cancelLabel={t('deepResearchJobs.ownerPause.keep')}
        onConfirm={owner.finish}
        isConfirming={owner.isFinishing}
        destructive={false}
      />
    </div>
  );
}
