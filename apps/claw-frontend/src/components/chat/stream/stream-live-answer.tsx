import { AnswerText } from '@/components/chat/answer-body/answer-text';
import { QuestionsPreparingLine } from '@/components/chat/questions/questions-preparing-line';
import {
  LIVE_ANSWER_CURSOR_CLASSES,
  LIVE_ANSWER_TAIL_MARKDOWN_MAX_CHARS,
} from '@/constants/answer-body.constants';
import { useLiveMarkdownParts } from '@/hooks/chat/use-live-markdown-parts';
import { cn } from '@/lib/utils';
import type { StreamLiveAnswerProps } from '@/types';
import { hideStreamingQuestionBlock } from '@/utilities/question-set.utility';

// The live answer as it streams, as markdown in parts: a finished block is parsed once and kept (the
// renderer is memoised on its text), only the block still being written is read again. A blinking
// cursor after the last block signals active generation.
export function StreamLiveAnswer({
  content,
  isStreaming,
  className,
}: StreamLiveAnswerProps): React.ReactElement | null {
  const shown = hideStreamingQuestionBlock(content);
  const { settled, tail } = useLiveMarkdownParts(shown.text);
  if (content.length === 0) {
    return null;
  }
  return (
    <div
      className={cn(
        'text-foreground min-w-0 text-sm break-words',
        isStreaming && LIVE_ANSWER_CURSOR_CLASSES,
        className,
      )}
      data-testid="live-answer"
    >
      {settled.map((block) => (
        <AnswerText key={block.key} content={block.text} />
      ))}
      {tail.length > 0 ? (
        <AnswerText content={tail} isRaw={tail.length > LIVE_ANSWER_TAIL_MARKDOWN_MAX_CHARS} />
      ) : null}
      {shown.isWritingQuestions ? <QuestionsPreparingLine /> : null}
    </div>
  );
}
