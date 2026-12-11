import { HighlightResultsCountdown } from '@/components/highlights/highlight-results-countdown';
import { HighlightResultsExpired } from '@/components/highlights/highlight-results-expired';
import { HighlightRetentionNotice } from '@/components/highlights/highlight-retention-notice';
import { useHighlightResultsDeadline } from '@/hooks/highlights/use-highlight-results-deadline';
import type { HighlightResultsPanelProps } from '@/types/highlight-component.types';
import { hasActiveHighlightPublication } from '@/utilities/highlight-clip.utility';
import { countMadeHighlightClips, hasHighlightResults } from '@/utilities/highlight-job.utility';
import { isHighlightJobTerminal } from '@/utilities/highlight-stream.utility';

/**
 * How long one job's results last (ADR-249): a notice while it runs, the deadline with the time
 * left once it ended, and an explanation after the deadline. Nothing for a job that made nothing.
 */
export function HighlightResultsPanel({
  job,
  clips,
  t,
  locale,
  onDeadline,
}: HighlightResultsPanelProps): React.ReactElement | null {
  const remainingMs = useHighlightResultsDeadline(job, onDeadline);
  if (!isHighlightJobTerminal(job)) {
    return <HighlightRetentionNotice hours={job.resultRetentionHours} t={t} locale={locale} />;
  }
  if (!hasHighlightResults(job, countMadeHighlightClips(clips)) || job.clipsExpireAt === null) {
    return null;
  }
  if (job.resultsExpired) {
    return <HighlightResultsExpired deadline={job.clipsExpireAt} t={t} locale={locale} />;
  }
  return (
    <HighlightResultsCountdown
      deadline={job.clipsExpireAt}
      remainingMs={remainingMs ?? 0}
      hasOpenUpload={hasActiveHighlightPublication(clips)}
      t={t}
      locale={locale}
    />
  );
}
