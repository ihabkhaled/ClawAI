import { HighlightClipEditStatus } from '@claw/shared-types';
import { Loader2 } from 'lucide-react';

import type { HighlightClipSectionProps } from '@/types/highlight-component.types';
import { highlightErrorMessageKey } from '@/utilities/highlight-format.utility';
import { isHighlightClipRecutting } from '@/utilities/highlight-recut.utility';

/** What happened to the last new cut asked for: being made, or why it was not. */
export function HighlightClipRecutStatus({
  clip,
  t,
}: HighlightClipSectionProps): React.ReactElement | null {
  if (isHighlightClipRecutting(clip)) {
    return (
      <p role="status" className="text-muted-foreground flex items-center gap-2 text-xs">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        {t('highlights.recut.running')}
      </p>
    );
  }
  if (clip.latestEdit?.status !== HighlightClipEditStatus.FAILED) {
    return null;
  }
  return (
    <p role="status" className="text-destructive text-xs">
      {t('highlights.recut.failed', {
        reason: t(highlightErrorMessageKey(clip.latestEdit.errorCode)),
      })}
    </p>
  );
}
