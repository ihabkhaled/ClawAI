import { AnswerText } from '@/components/chat/answer-body/answer-text';
import { DeliveredFiles } from '@/components/chat/delivered-files';
import { MediaGenerationCards } from '@/components/chat/media-generation-cards';
import { ResearchTranscriptPanel } from '@/components/chat/research-transcript-panel';
import type { AnswerBodyProps } from '@/types/answer-body.types';
import { readAnswerBodyView } from '@/utilities/answer-body.utility';

/**
 * One AI answer as every chat surface shows it (rules/59): the files it delivered, its text, the media
 * it made and the sources it used, all read from what is already stored on the message.
 */
export function AnswerBody({
  content = '',
  metadata,
  textSlot,
  showSources = true,
  isRaw,
  textClassName,
  markdownClassName,
  rawClassName,
}: AnswerBodyProps): React.ReactElement {
  const view = readAnswerBodyView(metadata);
  const text =
    content.length > 0 ? (
      <AnswerText
        content={content}
        citations={view.citations}
        isRaw={isRaw}
        markdownClassName={markdownClassName}
        rawClassName={rawClassName}
      />
    ) : null;
  const boxedText =
    text === null || textClassName === undefined ? (
      text
    ) : (
      <div className={textClassName}>{text}</div>
    );

  return (
    <>
      {view.deliveredFileIds.length > 0 ? (
        <DeliveredFiles
          files={view.deliveredFileIds.map((fileId) => ({ fileId, filename: null }))}
        />
      ) : null}
      {textSlot === undefined ? boxedText : textSlot}
      <MediaGenerationCards items={view.mediaGenerations} />
      {showSources && view.sources !== null ? (
        <ResearchTranscriptPanel transcript={view.sources} />
      ) : null}
    </>
  );
}
