import { AnswerText } from '@/components/chat/answer-body/answer-text';
import { cn } from '@/lib/utils';
import type { AnswerSegmentsProps } from '@/types/answer-segment.types';

// What the model said between tool calls, one bubble each, above the final answer. Deliberately
// outside the answer's quote source: copy, quote, speech and export act on the final answer only.
export function AnswerSegments({
  segments,
  className,
}: AnswerSegmentsProps): React.ReactElement | null {
  if (segments.length === 0) {
    return null;
  }
  return (
    <div className={cn('flex w-full min-w-0 flex-col items-start gap-1', className)}>
      {segments.map((segment) => (
        <div
          key={segment.index}
          data-testid="answer-segment"
          // shrink-0: a height-capped list must scroll, not squash its bubbles.
          className="bg-muted text-foreground max-w-full min-w-0 shrink-0 overflow-hidden rounded-lg px-4 py-2.5 text-sm"
        >
          <AnswerText content={segment.text} />
        </div>
      ))}
    </div>
  );
}
