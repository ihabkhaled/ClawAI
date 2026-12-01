import type { HighlightResultsCountdownProps } from '@/types/highlight-component.types';
import {
  formatHighlightDeadline,
  formatHighlightTimeLeft,
} from '@/utilities/highlight-deadline.utility';

/** The exact local deadline and the time left, above the results. */
export function HighlightResultsCountdown({
  deadline,
  remainingMs,
  hasOpenUpload,
  t,
  locale,
}: HighlightResultsCountdownProps): React.ReactElement {
  return (
    <section
      aria-labelledby="highlight-results-deadline-title"
      data-testid="highlight-results-deadline"
      className="border-warning/40 bg-warning/10 flex flex-col gap-2 rounded-lg border p-4 text-start"
    >
      <h2 id="highlight-results-deadline-title" className="text-base font-semibold">
        {t('highlights.retention.deadlineTitle')}
      </h2>
      {/* Not a live region: a clock read aloud every minute would drown the page. */}
      <p className="text-sm font-medium">
        {t('highlights.retention.deadline', {
          time: formatHighlightDeadline(deadline, locale),
          left: formatHighlightTimeLeft(
            remainingMs,
            locale,
            t('highlights.retention.lessThanMinute'),
          ),
        })}
      </p>
      <p className="text-sm">{t('highlights.retention.afterDeadline')}</p>
      {hasOpenUpload ? <p className="text-sm">{t('highlights.retention.uploadsStop')}</p> : null}
    </section>
  );
}
