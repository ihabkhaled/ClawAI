import { ArrowLeft, MessageSquare, Square } from 'lucide-react';
import Link from 'next/link';

import { PortalDeepResearchPriceRules } from '@/components/billing/portal-deep-research-price-rules';
import { DeepResearchCancelDialog } from '@/components/research/deep/deep-research-cancel-dialog';
import { DeepResearchMoneyBlock } from '@/components/research/deep/deep-research-money-block';
import { DeepResearchOwnerPauseControls } from '@/components/research/deep/deep-research-owner-pause-controls';
import { DeepResearchPauseControls } from '@/components/research/deep/deep-research-pause-controls';
import { DeepResearchReportExpiry } from '@/components/research/deep/deep-research-report-expiry';
import { DeepResearchReportPanel } from '@/components/research/deep/deep-research-report-panel';
import { DeepResearchReportView } from '@/components/research/deep/deep-research-report-view';
import { DeepResearchResultCard } from '@/components/research/deep/deep-research-result-card';
import { DeepResearchShareDialog } from '@/components/research/deep/deep-research-share-dialog';
import { DeepResearchSourceGroups } from '@/components/research/deep/deep-research-source-groups';
import { DeepResearchStatusBadge } from '@/components/research/deep/deep-research-status-badge';
import { DeepResearchWithdrawConsent } from '@/components/research/deep/deep-research-withdraw-consent';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DEEP_RESEARCH_STOP_KEYS } from '@/constants/deep-research.constants';
import { ROUTES } from '@/constants/routes.constants';
import type { DeepResearchJobDetailProps } from '@/types/deep-research-jobs.types';
import {
  deepJobDurationMs,
  deepJobEmptyReportKey,
  isCancellableDeepJob,
  pagesFromSearchOf,
} from '@/utilities/deep-research-jobs.utility';
import { deepPauseReasonKey } from '@/utilities/deep-research-status.utility';
import { formatDuration } from '@/utilities/format-duration.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** One job: its state and counters, the report, the sources by type and language, the way back to its chat. */
export function DeepResearchJobDetail({
  t,
  locale,
  job,
  isAttaching,
  isCancelOpen,
  onUseInChat,
  onAskCancel,
  onDismissCancel,
}: DeepResearchJobDetailProps): React.ReactElement {
  const markdown = job.reportMarkdown ?? '';
  const hasMarkdown = markdown.trim() !== '';
  const searchTexts = pagesFromSearchOf(job);
  const pauseKey = deepPauseReasonKey(job);
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-4" data-testid="deep-job-detail">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href={ROUTES.DEEP_RESEARCH}>
          <ArrowLeft className="me-1 h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          {t('deepResearchJobs.detail.back')}
        </Link>
      </Button>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold break-words" dir={resolveTextDirection(job.title)}>
          {job.title}
        </h1>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <DeepResearchStatusBadge
            t={t}
            status={job.status}
            cancelRequested={job.cancelRequested}
            testId="deep-detail-status"
          />
          <span className="text-muted-foreground">
            {t('deepResearchJobs.detail.counters', {
              searches: job.queriesUsed,
              read: job.pagesRead,
              found: job.sourcesFound,
              duration: formatDuration(deepJobDurationMs(job), locale),
            })}
          </span>
        </div>
        {searchTexts > 0 ? (
          <p className="text-muted-foreground text-xs" data-testid="deep-detail-search-texts">
            {t('deepResearchJobs.detail.fromSearch', {
              count: searchTexts,
              max: job.caps.maxPages,
            })}
          </p>
        ) : null}
        {pauseKey === null ? null : (
          <p className="text-sm" data-testid="deep-detail-pause">
            {t(pauseKey)}
          </p>
        )}
        <DeepResearchReportExpiry
          t={t}
          locale={locale}
          reportExpiresAt={job.reportExpiresAt}
          reportNeverExpires={job.reportNeverExpires}
        />
        <DeepResearchMoneyBlock job={job} />
        <DeepResearchPauseControls job={job} />
        {job.stopReason === null ? null : (
          <p className="text-muted-foreground text-xs">
            {t(DEEP_RESEARCH_STOP_KEYS[job.stopReason])}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {job.threadId === null ? null : (
            <Button asChild variant="outline" size="sm">
              <Link
                href={`${ROUTES.CHAT}/${encodeURIComponent(job.threadId)}`}
                data-testid="deep-detail-chat"
              >
                <MessageSquare className="me-1 h-4 w-4" aria-hidden="true" />
                {t('deepResearchJobs.detail.openChat')}
              </Link>
            </Button>
          )}
          {job.consentActive === true ? <DeepResearchWithdrawConsent jobId={job.id} /> : null}
          <DeepResearchShareDialog t={t} jobId={job.id} />
          {isCancellableDeepJob(job) && !job.cancelRequested ? (
            <Button
              variant="outline"
              size="sm"
              data-testid="deep-detail-cancel"
              onClick={onAskCancel}
            >
              <Square className="me-1 h-4 w-4" aria-hidden="true" />
              {t('deepResearchJobs.actions.cancel')}
            </Button>
          ) : null}
          <DeepResearchOwnerPauseControls job={job} />
        </div>
        {isCancelOpen ? (
          <DeepResearchCancelDialog
            t={t}
            jobId={job.id}
            money={job.money}
            onClose={onDismissCancel}
          />
        ) : null}
        {isCancellableDeepJob(job) && !job.cancelRequested ? (
          <PortalDeepResearchPriceRules />
        ) : null}
      </header>
      {hasMarkdown ? (
        <DeepResearchReportPanel
          t={t}
          jobId={job.id}
          written={markdown}
          isWritten={job.hasReport}
        />
      ) : (
        <Card data-testid="deep-detail-report">
          <CardHeader>
            <CardTitle>{t('deepResearchJobs.detail.report')}</CardTitle>
            <CardDescription>{t('deepResearchJobs.detail.reportNote')}</CardDescription>
          </CardHeader>
          <CardContent>
            {job.report ? (
              <DeepResearchReportView t={t} report={job.report} />
            ) : (
              <p
                role="status"
                className="text-muted-foreground text-sm"
                data-testid="deep-detail-no-report"
              >
                {t(deepJobEmptyReportKey(job.status, job.finishedAt))}
              </p>
            )}
          </CardContent>
        </Card>
      )}
      <DeepResearchSourceGroups t={t} sources={job.sources ?? []} />
      <DeepResearchResultCard
        t={t}
        locale={locale}
        job={hasMarkdown ? { ...job, report: null } : job}
        isAttaching={isAttaching}
        onUseInChat={() => onUseInChat(job)}
      />
    </div>
  );
}
