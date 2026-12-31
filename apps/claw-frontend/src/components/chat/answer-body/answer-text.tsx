import { BidiPlainText } from '@/components/chat/bidi-plain-text';
import { MarkdownRenderer } from '@/lib/markdown';
import type { AnswerTextProps } from '@/types/answer-body.types';

/**
 * The one way a chat surface draws answer text (rules/59): markdown with per-block direction and
 * citation links, or the raw text with one direction per line. No surface imports the markdown
 * renderer itself.
 */
export function AnswerText({
  content,
  citations,
  isRaw = false,
  markdownClassName,
  rawClassName,
}: AnswerTextProps): React.ReactElement {
  if (isRaw) {
    return <BidiPlainText content={content} className={rawClassName} />;
  }
  const markdown = <MarkdownRenderer content={content} citations={citations} />;
  return markdownClassName === undefined ? (
    markdown
  ) : (
    <div className={markdownClassName}>{markdown}</div>
  );
}
