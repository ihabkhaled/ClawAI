import { HighlightSourceKind } from '@claw/shared-types';
import { Trash2 } from 'lucide-react';
import Link from 'next/link';

import { HighlightRetryButton } from '@/components/highlights/highlight-retry-button';
import { RelativeTime } from '@/components/shared/relative-time';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { HighlightEnumSection, HighlightWalletScope } from '@/enums/highlight.enum';
import { useHighlightCountdown } from '@/hooks/highlights/use-highlight-countdown';
import type { HighlightJobRowProps } from '@/types/highlight-component.types';
import {
  formatHighlightDeadline,
  formatHighlightTimeLeft,
} from '@/utilities/highlight-deadline.utility';
import {
  formatHighlightTime,
  highlightEnumKey,
  highlightPlatformName,
} from '@/utilities/highlight-format.utility';
import { hasHighlightResults } from '@/utilities/highlight-job.utility';
import { highlightWalletMessage } from '@/utilities/highlight-wallet.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** One job in the history list. */
export function HighlightJobRow({
  job,
  t,
  locale,
  canRetry,
  onDelete,
}: HighlightJobRowProps): React.ReactElement {
  const title = job.title ?? t('highlights.list.untitled');
  const remainingMs = useHighlightCountdown(job.resultsExpired ? null : job.clipsExpireAt);
  const hasResults = hasHighlightResults(job, job.clipCountReady);
  return (
    <li
      className="border-border bg-card flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between"
      data-testid="highlight-job-row"
    >
      <div className="min-w-0 space-y-1">
        <p
          dir={resolveTextDirection(title)}
          className="text-foreground truncate text-start text-sm font-semibold"
        >
          {title}
        </p>
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <Badge variant="outline">
            {t(highlightEnumKey(HighlightEnumSection.JOB_STATUS, job.status))}
          </Badge>
          <bdi>
            {job.sourceKind === HighlightSourceKind.UPLOAD
              ? t('highlights.upload.platformName')
              : highlightPlatformName(job.platform, t)}
          </bdi>
          <bdi dir="ltr">{formatHighlightTime(job.durationMs)}</bdi>
          <RelativeTime value={job.createdAt} />
          {/* A wiped job counts no ready clip; "0 of 5 ready" would read as a failure. */}
          {job.resultsExpired ? null : (
            <span>
              {t('highlights.list.clipsReady', {
                ready: job.clipCountReady,
                requested: job.clipCountRequested,
              })}
            </span>
          )}
          <span>
            {highlightWalletMessage({ job, scope: HighlightWalletScope.LIST, t, locale })}
          </span>
          {job.resultsExpired && hasResults ? (
            <span className="font-medium">{t('highlights.retention.listExpired')}</span>
          ) : null}
          {remainingMs !== null && job.clipsExpireAt !== null && hasResults ? (
            <span className="font-medium">
              {t('highlights.retention.listDeadline', {
                time: formatHighlightDeadline(job.clipsExpireAt, locale),
                left: formatHighlightTimeLeft(
                  remainingMs,
                  locale,
                  t('highlights.retention.lessThanMinute'),
                ),
              })}
            </span>
          ) : null}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {canRetry && job.retryable ? (
          <HighlightRetryButton jobId={job.id} title={title} status={job.status} t={t} />
        ) : null}
        <Button asChild size="sm" className="touch:min-h-11">
          <Link href={ROUTES.HIGHLIGHT_JOB(job.id)}>{t('highlights.list.open')}</Link>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="touch:min-h-11 touch:min-w-11"
          onClick={() => onDelete(job.id)}
          aria-label={`${t('common.delete')}: ${title}`}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
