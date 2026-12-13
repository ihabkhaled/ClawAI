import { HighlightJobStatus } from '@claw/shared-types';
import { RotateCcw } from 'lucide-react';
import Link from 'next/link';

import { HighlightContinueButton } from '@/components/highlights/highlight-continue-button';
import { Button } from '@/components/ui/button';
import type { HighlightRetryButtonProps } from '@/types/highlight-component.types';
import { highlightRetryHref } from '@/utilities/highlight-retry.utility';

/**
 * A failed job goes on from where it stopped (ADR-270 amendment). A cancelled or partly finished
 * job opens the wizard filled in from it: nothing starts until the user confirms the price.
 */
export function HighlightRetryButton({
  jobId,
  title,
  status,
  t,
}: HighlightRetryButtonProps): React.ReactElement {
  if (status === HighlightJobStatus.FAILED) {
    return <HighlightContinueButton jobId={jobId} title={title} t={t} />;
  }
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
