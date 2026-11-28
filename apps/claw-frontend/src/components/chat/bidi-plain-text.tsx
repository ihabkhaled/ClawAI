import { cn } from '@/lib/utils';
import type { BidiPlainTextProps } from '@/types/text-direction.types';
import { resolvePlainTextDirection, splitDirectionLines } from '@/utilities/text-direction.utility';

/**
 * Unrendered text (the user's own bubble, a streaming answer, raw reasoning)
 * with a base direction per line, so an Arabic line and an English line in the
 * same message each read their own way. Each line keeps its newline, so the
 * text content equals the input exactly. A line with no letters inherits the
 * direction of the whole message.
 */
export function BidiPlainText({
  content,
  className,
  trailing,
}: BidiPlainTextProps): React.ReactElement {
  const lines = splitDirectionLines(content);
  return (
    <div
      dir={resolvePlainTextDirection(content)}
      className={cn('text-start break-words whitespace-pre-wrap', className)}
    >
      {lines.map((line, index) => (
        <span key={line.key} dir={line.direction} className="block">
          {line.text}
          {index === lines.length - 1 ? trailing : null}
        </span>
      ))}
    </div>
  );
}
