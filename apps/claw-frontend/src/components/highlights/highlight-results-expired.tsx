import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import type { HighlightResultsExpiredProps } from '@/types/highlight-component.types';
import { formatHighlightDeadline } from '@/utilities/highlight-deadline.utility';

/** The download time is over: what was deleted, when, and that making it again is paid again. */
export function HighlightResultsExpired({
  deadline,
  t,
  locale,
}: HighlightResultsExpiredProps): React.ReactElement {
  return (
    <section
      aria-labelledby="highlight-results-expired-title"
      data-testid="highlight-results-expired"
      className="border-border bg-card flex flex-col items-start gap-3 rounded-lg border p-4"
    >
      <h2 id="highlight-results-expired-title" className="text-base font-semibold">
        {t('highlights.retention.expiredTitle')}
      </h2>
      <p className="text-start text-sm">
        {t('highlights.retention.expiredBody', {
          time: formatHighlightDeadline(deadline, locale),
        })}
      </p>
      <Button asChild className="touch:min-h-11">
        <Link href={ROUTES.HIGHLIGHT_NEW}>{t('highlights.list.newJob')}</Link>
      </Button>
    </section>
  );
}
