import { EyeOff } from 'lucide-react';

import type { HighlightFramesNoticeProps } from '@/types/highlight-component.types';

/**
 * A plain notice, not an error: too few judges read images to double-check the pictures. With
 * automatic upload on, `uploadNote` says that nothing will upload by itself.
 */
export function HighlightFramesNotice({
  message,
  uploadNote,
}: HighlightFramesNoticeProps): React.ReactElement {
  return (
    <p
      role="note"
      data-testid="highlight-frames-notice"
      className="border-border bg-muted text-foreground flex items-start gap-2 rounded-md border px-3 py-2 text-sm"
    >
      <EyeOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">
        {message}
        {uploadNote === null ? null : <span className="mt-1 block">{uploadNote}</span>}
      </span>
    </p>
  );
}
