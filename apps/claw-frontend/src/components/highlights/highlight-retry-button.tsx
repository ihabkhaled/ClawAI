import { RotateCcw } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import type { HighlightRetryButtonProps } from '@/types/highlight-component.types';
import { highlightRetryHref } from '@/utilities/highlight-retry.utility';

/** Opens the wizard filled in from this job. Nothing starts until the user confirms the price. */
export function HighlightRetryButton({
  jobId,
  title,
  t,
}: HighlightRetryButtonProps): React.ReactElement {
  return (
    <Button asChild variant="outline" size="sm" className="touch:min-h-11">
      <Link
        href={highlightRetryHref(jobId)}
        aria-label={`${t('highlights.retry.button')}: ${title}`}
      >
        <RotateCcw className="me-2 h-4 w-4" aria-hidden="true" />
        {t('highlights.retry.button')}
      </Link>
    </Button>
  );
}
