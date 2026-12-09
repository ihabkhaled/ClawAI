import { CircleAlert, CircleCheck, Upload } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { HighlightUploadPhase } from '@/enums/highlight.enum';
import type { HighlightUploadBubbleProps } from '@/types/highlight-upload.types';

/** The shrunk upload: a small round button with the percent. Drag it anywhere; press it to open it. */
export function HighlightUploadBubble({
  phase,
  percent,
  label,
  onExpand,
}: HighlightUploadBubbleProps): React.ReactElement {
  const isFailed = phase === HighlightUploadPhase.FAILED;
  const isReady = phase === HighlightUploadPhase.READY;
  return (
    <Button
      type="button"
      variant="outline"
      data-drag-handle
      aria-label={label}
      title={label}
      onClick={onExpand}
      className={`bg-card size-14 cursor-grab flex-col gap-0 rounded-full border-2 p-0 text-xs tabular-nums shadow-lg ${isFailed ? 'border-destructive text-destructive' : 'border-primary'}`}
    >
      {isFailed ? <CircleAlert className="size-5" aria-hidden="true" /> : null}
      {isReady ? <CircleCheck className="size-5" aria-hidden="true" /> : null}
      {isFailed || isReady ? null : (
        <>
          <Upload className="size-4" aria-hidden="true" />
          {percent === null ? null : <span>{`${String(percent)}%`}</span>}
        </>
      )}
    </Button>
  );
}
