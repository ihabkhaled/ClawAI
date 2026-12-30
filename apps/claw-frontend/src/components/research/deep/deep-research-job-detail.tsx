import { ArrowLeft, MessageSquare, Square } from 'lucide-react';
import Link from 'next/link';

import { PortalDeepResearchPriceRules } from '@/components/billing/portal-deep-research-price-rules';
import { AnswerExportMenu } from '@/components/chat/answer-export-menu';
import { DeepResearchMoneyBlock } from '@/components/research/deep/deep-research-money-block';
import { DeepResearchReportExpiry } from '@/components/research/deep/deep-research-report-expiry';
import { DeepResearchReportView } from '@/components/research/deep/deep-research-report-view';
import { DeepResearchResultCard } from '@/components/research/deep/deep-research-result-card';
import { DeepResearchSourceGroups } from '@/components/research/deep/deep-research-source-groups';
import { DeepResearchStatusBadge } from '@/components/research/deep/deep-research-status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DEEP_RESEARCH_STOP_KEYS } from '@/constants/deep-research.constants';
import { ROUTES } from '@/constants/routes.constants';
import { MarkdownRenderer } from '@/lib/markdown';
import type { DeepResearchJobDetailProps } from '@/types/deep-research-jobs.types';
import {
  deepJobDurationMs,
  deepJobEmptyReportKey,
  isCancellableDeepJob,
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
  isCancelling,
  onUseInChat,
  onCancel,
}: DeepResearchJobDetailProps): React.ReactElement {
  const markdown = job.reportMarkdown ?? '';
  const hasMarkdown = markdown.trim() !== '';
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
          <DeepResearchStatusBadge t={t} status={job.status} testId="deep-detail-status" />
          <span className="text-muted-foreground">
            {t('deepResearchJobs.detail.counters', {
              searches: job.queriesUsed,
              read: job.pagesRead,
              found: job.sourcesFound,
              duration: formatDuration(deepJobDurationMs(job), locale),
            })}
          </span>
        </div>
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
          {isCancellableDeepJob(job) && !job.cancelRequested ? (
            <Button
              variant="outline"
              size="sm"
              disabled={isCancelling}
              data-testid="deep-detail-cancel"
              onClick={() => onCancel(job.id)}
            >
              <Square className="me-1 h-4 w-4" aria-hidden="true" />
              {t('deepResearchJobs.actions.cancel')}
            </Button>
          ) : null}
        </div>
        {isCancellableDeepJob(job) && !job.cancelRequested ? (
          <PortalDeepResearchPriceRules />
        ) : null}
      </header>
      <Card data-testid="deep-detail-report">
        <CardHeader className="flex-row items-start justify-between gap-2">
          <div>
            <CardTitle>{t('deepResearchJobs.detail.report')}</CardTitle>
            <CardDescription>{t('deepResearchJobs.detail.reportNote')}</CardDescription>
          </div>
          {hasMarkdown ? <AnswerExportMenu content={markdown} t={t} /> : null}
        </CardHeader>
        <CardContent>
          {hasMarkdown ? (
            <div className="min-w-0 break-words" data-testid="deep-detail-markdown">
              <MarkdownRenderer content={markdown} />
            </div>
          ) : null}
          {!hasMarkdown && job.report ? <DeepResearchReportView t={t} report={job.report} /> : null}
          {!hasMarkdown && !job.report ? (
            <p
              role="status"
              className="text-muted-foreground text-sm"
              data-testid="deep-detail-no-report"
            >
              {t(deepJobEmptyReportKey(job.status, job.finishedAt))}
            </p>
          ) : null}
        </CardContent>
      </Card>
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
