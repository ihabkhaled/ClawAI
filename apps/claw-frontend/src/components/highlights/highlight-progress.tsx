import { HighlightJobStatus } from '@claw/shared-types';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { HighlightFailureReasons } from '@/components/highlights/highlight-failure-reasons';
import { HighlightFramesNotice } from '@/components/highlights/highlight-frames-notice';
import { HighlightPausedPanel } from '@/components/highlights/highlight-paused-panel';
import { HighlightResearchList } from '@/components/highlights/highlight-research-list';
import { HighlightRetryButton } from '@/components/highlights/highlight-retry-button';
import { HighlightStageList } from '@/components/highlights/highlight-stage-list';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { HIGHLIGHT_CANCELLABLE_JOB_STATUSES } from '@/constants/highlight.constants';
import { HighlightEnumSection, HighlightWalletScope } from '@/enums/highlight.enum';
import type { HighlightProgressProps } from '@/types/highlight-component.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import {
  highlightFailureSideNoteKey,
  highlightFailureSideOfCode,
} from '@/utilities/highlight-failure.utility';
import {
  highlightEnumKey,
  highlightErrorMessageKey,
  highlightModelName,
} from '@/utilities/highlight-format.utility';
import { isHighlightJobTerminal } from '@/utilities/highlight-stream.utility';
import { highlightWalletMessage } from '@/utilities/highlight-wallet.utility';
import { isHighlightFrameCheckMissing } from '@/utilities/highlight-wizard.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** Status, real progress, what is happening now, the wallet charge, and the job's actions. */
export function HighlightProgress({ page, job }: HighlightProgressProps): React.ReactElement {
  const { t, locale, data, actions, deletion } = page;
  const isTerminal = isHighlightJobTerminal(job);
  const latest = data.activity.at(-1);
  const framesUnchecked =
    job.models.length > 0 &&
    isHighlightFrameCheckMissing(job.models.filter((model) => model.supportsVision).length);
  return (
    <section aria-labelledby="highlight-progress-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="highlight-progress-title" className="text-base font-semibold">
          {t('highlights.job.progressTitle')}
        </h2>
        {/* Only the status is announced; counts change too often to be read aloud. */}
        <span role="status" aria-live="polite">
          <Badge variant="outline">
            {t(highlightEnumKey(HighlightEnumSection.JOB_STATUS, job.status))}
          </Badge>
        </span>
      </div>
      <Progress
        value={job.progressPercent}
        className="h-2 rtl:-scale-x-100"
        aria-label={t('highlights.job.progressLabel', { percent: job.progressPercent })}
      />
      <p className="text-muted-foreground text-xs">
        {t('highlights.job.progressLabel', { percent: job.progressPercent })}
      </p>
      {/* A paused job does nothing until the user resumes it, so it must not say work goes on. */}
      {isTerminal || job.status === HighlightJobStatus.PAUSED_CREDITS ? null : (
        <p className="text-sm">{t('highlights.job.canLeave')}</p>
      )}
      {data.isReconnecting ? (
        <p className="text-muted-foreground text-sm">{t('highlights.job.reconnecting')}</p>
      ) : null}
      {data.isLost ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <p className="text-sm">{t('highlights.job.connectionLost')}</p>
          <Button variant="outline" size="sm" onClick={data.refresh}>
            {t('highlights.job.refresh')}
          </Button>
        </div>
      ) : null}
      {job.status === HighlightJobStatus.PAUSED_CREDITS ? (
        <HighlightPausedPanel page={page} job={job} />
      ) : null}
      {job.status === HighlightJobStatus.FAILED ? (
        <div role="alert" className="text-destructive text-sm">
          <p className="font-semibold">{t('highlights.job.failedTitle')}</p>
          <p>{t(highlightErrorMessageKey(job.failureCode))}</p>
          <HighlightFailureReasons reasons={job.failureReasons} t={t} />
          <p className="mt-2">
            {t(highlightFailureSideNoteKey(highlightFailureSideOfCode(job.failureCode)))}
          </p>
        </div>
      ) : null}
      {job.status === HighlightJobStatus.COMPLETED_PARTIAL ? (
        <p className="text-sm">
          {t('highlights.job.partialNote', {
            ready: job.clipCountReady,
            requested: job.clipCountRequested,
          })}
        </p>
      ) : null}
      <HighlightStageList stages={job.stages} t={t} />
      {latest?.text === undefined || latest.text === null || isTerminal ? null : (
        <p className="text-muted-foreground text-xs">
          <span className="font-semibold">{t('highlights.job.activityTitle')} </span>
          <bdi dir={resolveTextDirection(latest.text)}>{latest.text}</bdi>
        </p>
      )}
      <HighlightResearchList notes={job.researchNotes} t={t} />
      <p className="text-muted-foreground text-xs">
        {t('highlights.job.judgedBy')}{' '}
        <bdi dir="ltr">{job.models.map((model) => highlightModelName(model.model)).join(', ')}</bdi>
      </p>
      {framesUnchecked ? (
        <HighlightFramesNotice
          message={t('highlights.job.framesNotChecked')}
          uploadNote={job.publish.autoUpload ? t('highlights.wizard.framesNoticeUpload') : null}
        />
      ) : null}
      <p className="text-sm">
        {highlightWalletMessage({ job, scope: HighlightWalletScope.JOB, t, locale })}
      </p>
      {job.approvedMaxMicroUsd === 0 ? null : (
        <p className="text-muted-foreground text-xs">
          {t('highlights.job.approvedCap', {
            cap: formatMicroUsd(job.approvedMaxMicroUsd, locale),
          })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {job.retryable && page.access.canCreate ? (
          <HighlightRetryButton
            jobId={job.id}
            title={job.title ?? t('highlights.list.untitled')}
            status={job.status}
            t={t}
          />
        ) : null}
        {HIGHLIGHT_CANCELLABLE_JOB_STATUSES.has(job.status) ? (
          <Button variant="outline" onClick={actions.askCancel}>
            {t('highlights.job.cancel')}
          </Button>
        ) : null}
        <Button variant="ghost" onClick={() => deletion.ask(job.id)}>
          {t('common.delete')}
        </Button>
      </div>
      <ConfirmDialog
        open={actions.confirmingCancel}
        onOpenChange={(open) => (open ? undefined : actions.dismissCancel())}
        title={t('highlights.job.cancelTitle')}
        description={t('highlights.job.cancelDescription')}
        confirmLabel={t('highlights.job.cancelConfirm')}
        cancelLabel={t('common.back')}
        onConfirm={actions.confirmCancel}
        isConfirming={actions.isCancelling}
      />
      <ConfirmDialog
        open={deletion.pendingId !== null}
        onOpenChange={(open) => (open ? undefined : deletion.dismiss())}
        title={t('highlights.list.deleteTitle')}
        description={t('highlights.list.deleteDescription')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onConfirm={deletion.confirm}
        isConfirming={deletion.isDeleting}
      />
    </section>
  );
}
