import { RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useHighlightContinue } from '@/hooks/highlights/use-highlight-continue';
import type { HighlightRetryButtonProps } from '@/types/highlight-component.types';

/** Puts the same failed job back to work; the wizard opens only when the server cannot do that. */
export function HighlightContinueButton({
  jobId,
  title,
  t,
}: HighlightRetryButtonProps): React.ReactElement {
  const { isContinuing, continueJob } = useHighlightContinue(jobId, t);
  return (
    <Button
      variant="outline"
      size="sm"
      className="touch:min-h-11"
      disabled={isContinuing}
      onClick={continueJob}
      aria-label={`${t('highlights.retry.button')}: ${title}`}
    >
      <RotateCcw className="me-2 h-4 w-4" aria-hidden="true" />
      {t('highlights.retry.button')}
    </Button>
  );
}
