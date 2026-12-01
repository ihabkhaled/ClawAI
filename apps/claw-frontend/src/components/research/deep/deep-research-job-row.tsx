import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  DEEP_RESEARCH_STATUS_KEYS,
  DEEP_RESEARCH_STOP_KEYS,
} from '@/constants/deep-research.constants';
import { cn } from '@/lib/utils';
import type { DeepResearchJobRowProps } from '@/types/deep-research.types';
import { isActiveDeepJob } from '@/utilities/deep-research.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** One job: its state and its real counters, with Cancel while it is active. */
export function DeepResearchJobRow({
  t,
  locale,
  job,
  isSelected,
  isCancelling,
  onSelect,
  onCancel,
}: DeepResearchJobRowProps): React.ReactElement {
  const active = isActiveDeepJob(job);
  const percent = Math.min(100, Math.round((job.queriesUsed / job.caps.maxQueries) * 100));
  return (
    <li
      className={cn('flex flex-col gap-2 rounded border p-3', isSelected && 'border-primary')}
      data-testid={`deep-job-${job.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p
          className="min-w-0 flex-1 text-start text-sm font-medium break-words"
          dir={resolveTextDirection(job.topic)}
        >
          {job.topic}
        </p>
        <Badge variant="outline" data-testid={`deep-job-${job.id}-status`}>
          {t(DEEP_RESEARCH_STATUS_KEYS[job.status])}
        </Badge>
      </div>
      {active ? <Progress value={percent} aria-label={t('deepResearch.progress.label')} /> : null}
      <p className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <span>
          {t('deepResearch.progress.searches', {
            used: job.queriesUsed,
            max: job.caps.maxQueries,
          })}
        </span>
        <span>
          {t('deepResearch.progress.pages', { read: job.pagesRead, max: job.caps.maxPages })}
        </span>
        <span>{t('deepResearch.progress.sources', { count: job.sourcesFound })}</span>
        {job.failedQueries === 0 ? null : (
          <span>{t('deepResearch.progress.failed', { count: job.failedQueries })}</span>
        )}
      </p>
      {job.waitingUntil === null ? null : (
        <p className="text-muted-foreground text-xs" data-testid={`deep-job-${job.id}-waiting`}>
          {t('deepResearch.progress.waiting', {
            time: new Date(job.waitingUntil).toLocaleTimeString(locale),
          })}
        </p>
      )}
      {job.stopReason === null ? null : (
        <p className="text-muted-foreground text-xs">
          {t(DEEP_RESEARCH_STOP_KEYS[job.stopReason])}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!active && job.sourcesFound > 0 ? (
          <Button variant="outline" size="sm" onClick={() => onSelect(job.id)}>
            {t('deepResearch.actions.view')}
          </Button>
        ) : null}
        {active ? (
          <Button
            variant="ghost"
            size="sm"
            data-testid={`deep-job-${job.id}-cancel`}
            disabled={isCancelling || job.cancelRequested}
            onClick={() => onCancel(job.id)}
          >
            {job.cancelRequested || isCancelling
              ? t('deepResearch.actions.cancelling')
              : t('deepResearch.actions.cancel')}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
