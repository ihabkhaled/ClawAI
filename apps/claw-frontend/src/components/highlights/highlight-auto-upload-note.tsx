import type { HighlightErrorCode } from '@claw/shared-types';

import type { TranslateFunction } from '@/types';
import { highlightErrorMessageKey } from '@/utilities/highlight-format.utility';

/**
 * Said on the finished job page when the auto-upload chosen at creation sent nothing, for example
 * because the video is not on the connected channel (ADR-260). The server keeps only an error code and
 * the page uses the message that code already has.
 */
export function HighlightAutoUploadNote({
  code,
  t,
}: {
  code: HighlightErrorCode;
  t: TranslateFunction;
}): React.ReactElement {
  return (
    <p
      role="status"
      className="text-muted-foreground text-sm"
      data-testid="highlight-auto-upload-note"
    >
      {t(highlightErrorMessageKey(code))}
    </p>
  );
}
