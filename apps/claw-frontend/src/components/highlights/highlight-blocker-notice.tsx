import type { HighlightBlockerNoticeProps } from '@/types/highlight-component.types';
import { highlightBlockerKey } from '@/utilities/highlight-format.utility';

/** The one thing still missing before a clip can be uploaded. */
export function HighlightBlockerNotice({
  blocker,
  t,
}: HighlightBlockerNoticeProps): React.ReactElement | null {
  if (blocker === null) {
    return null;
  }
  return (
    <p role="status" className="text-muted-foreground text-sm" data-testid="highlight-blocker">
      {t(highlightBlockerKey(blocker))}
    </p>
  );
}
