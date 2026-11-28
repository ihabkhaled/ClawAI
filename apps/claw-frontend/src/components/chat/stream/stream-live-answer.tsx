import { BidiPlainText } from '@/components/chat/bidi-plain-text';
import { cn } from '@/lib/utils';
import type { StreamLiveAnswerProps } from '@/types';

// Renders the live answer text as it streams. Raw text (whitespace preserved)
// during active streaming to avoid markdown re-parse flicker; the finalized
// message bubble renders rich markdown once the stream completes. A blinking
// ghost cursor signals active generation.
export function StreamLiveAnswer({
  content,
  isStreaming,
  className,
}: StreamLiveAnswerProps): React.ReactElement | null {
  if (content.length === 0) {
    return null;
  }
  return (
    <BidiPlainText
      content={content}
      className={cn('text-foreground text-sm', className)}
      trailing={
        isStreaming ? (
          <span
            className="ms-0.5 inline-block h-4 w-[2px] animate-pulse bg-sky-500 align-text-bottom"
            aria-hidden
          />
        ) : null
      }
    />
  );
}
