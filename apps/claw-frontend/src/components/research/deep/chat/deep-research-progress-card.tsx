import { Telescope } from 'lucide-react';
import Link from 'next/link';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { DeepResearchMoneyBlock } from '@/components/research/deep/deep-research-money-block';
import { DeepResearchOwnerPauseControls } from '@/components/research/deep/deep-research-owner-pause-controls';
import { DeepResearchPauseControls } from '@/components/research/deep/deep-research-pause-controls';
import { DeepResearchWithdrawConsent } from '@/components/research/deep/deep-research-withdraw-consent';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DEEP_RESEARCH_STAGE_KEYS } from '@/constants/deep-research-chat.constants';
import { ROUTES } from '@/constants/routes.constants';
import { DeepResearchChatStatus, DeepResearchStage } from '@/enums/deep-research-chat.enum';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchProgressCardProps } from '@/types/deep-research-chat.types';
import {
  canCancelDeepJob,
  canStopDeepJob,
  isDeepJobRunning,
} from '@/utilities/deep-research-chat.utility';
import {
  deepPauseReasonKey,
  deepStatusLabelKey,
  isPausedDeepStatus,
} from '@/utilities/deep-research-status.utility';

/**
 * A running job in the chat: stage, counters, the place in line while waiting, Cancel with a
 * confirmation, and the promise that the user can leave. Also the end states that have no report.
 */
export function DeepResearchProgressCard({
  job,
  meta,
  isLoading,
  isError,
  onCancel,
  cancelOpen,
  cancelBody,
  onCancelOpenChange,
  isCancelling,
  onStop,
  isStopping,
}: DeepResearchProgressCardProps): React.ReactElement {
  const { t } = useTranslation();
  if (job === null) {
    return (
      <div className="flex w-full flex-col gap-2" data-testid="deep-research-card">
        {isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <p role="alert" className="text-sm">
            {isError ? t('deepResearchChat.card.loadFailed') : t('deepResearchChat.card.missing')}
          </p>
        )}
      </div>
    );
  }
  const running = isDeepJobRunning(job);
  const paused = isPausedDeepStatus(job.status);
  // Only a job that is researching or writing has a stage to tell; any other live state is told by its name.
  const working =
    job.status === DeepResearchChatStatus.RUNNING || job.status === DeepResearchChatStatus.WRITING;
  const pauseKey = deepPauseReasonKey(job);
  const stageKey = DEEP_RESEARCH_STAGE_KEYS[job.stage ?? DeepResearchStage.PLANNING];
  return (
    <section
      aria-label={t('deepResearchChat.card.title')}
      data-testid="deep-research-card"
      className="flex w-full min-w-0 flex-col gap-2"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Telescope className="size-4 shrink-0" aria-hidden="true" />
        {t('deepResearchChat.card.title')}
      </h3>
      <div role="status" aria-live="polite" className="flex flex-col gap-1 text-sm">
        {job.status === DeepResearchChatStatus.QUEUED ? (
          <p>
            {job.queuePosition !== null
              ? t('deepResearchChat.card.queuePosition', { position: job.queuePosition })
              : t('deepResearchJobs.status.queued')}
          </p>
        ) : null}
        {running && !working && job.status !== DeepResearchChatStatus.QUEUED ? (
          <p data-testid="deep-research-state">{t(deepStatusLabelKey(job.status))}</p>
        ) : null}
        {pauseKey === null ? null : <p data-testid="deep-research-pause">{t(pauseKey)}</p>}
        {working ? (
          <p data-testid="deep-research-narration">
            {t(meta?.narration?.key ?? stageKey)}
            {meta?.narration?.params === undefined
              ? ''
              : ` - ${t('deepResearchChat.card.sections', meta.narration.params)}`}
          </p>
        ) : null}
        {job.status === DeepResearchChatStatus.CANCELLED ? (
          <p>{t('deepResearchChat.card.cancelled')}</p>
        ) : null}
        {job.status === DeepResearchChatStatus.FAILED ? (
          <p>{t('deepResearchChat.card.failed')}</p>
        ) : null}
        {running ? (
          <p className="text-muted-foreground text-xs">
            {t('deepResearchChat.card.counters', {
              searches: job.queriesUsed,
              pages: job.pagesRead,
              sources: job.sourcesFound,
            })}
          </p>
        ) : null}
      </div>
      <DeepResearchMoneyBlock job={job} />
      <DeepResearchPauseControls job={job} />
      {running && !paused ? (
        <p className="text-muted-foreground text-xs">{t('deepResearchChat.card.canLeave')}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href={`${ROUTES.DEEP_RESEARCH}/${encodeURIComponent(job.id)}`}>
            {t('deepResearchChat.card.openPage')}
          </Link>
        </Button>
        {canCancelDeepJob(job) ? (
          <Button variant="outline" size="sm" onClick={() => onCancelOpenChange(true)}>
            {t('deepResearchChat.cancel.button')}
          </Button>
        ) : null}
        {job.consentActive === true ? <DeepResearchWithdrawConsent jobId={job.id} /> : null}
        {canStopDeepJob(job) ? (
          <Button
            variant="outline"
            size="sm"
            onClick={onStop}
            isLoading={isStopping}
            title={t('deepResearchChat.card.stopHint')}
          >
            {t('deepResearchChat.card.stopWriting')}
          </Button>
        ) : null}
        <DeepResearchOwnerPauseControls job={job} />
      </div>
      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={onCancelOpenChange}
        title={t('deepResearchChat.cancel.title')}
        description={cancelBody}
        confirmLabel={t('deepResearchChat.cancel.confirm')}
        cancelLabel={t('deepResearchChat.cancel.keep')}
        onConfirm={onCancel}
        isConfirming={isCancelling}
      />
    </section>
  );
}
