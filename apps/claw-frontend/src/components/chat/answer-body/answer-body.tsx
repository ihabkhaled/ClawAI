import { AnswerText } from '@/components/chat/answer-body/answer-text';
import { PictureCards } from '@/components/chat/answer-body/picture-cards';
import { DeliveredFiles } from '@/components/chat/delivered-files';
import { MediaGenerationCards } from '@/components/chat/media-generation-cards';
import { QuestionsBlockView } from '@/components/chat/questions/questions-block-view';
import { ResearchTranscriptPanel } from '@/components/chat/research-transcript-panel';
import type { AnswerBodyProps } from '@/types/answer-body.types';
import { readAnswerBodyView } from '@/utilities/answer-body.utility';
import { hasWebSources } from '@/utilities/answer-pictures.utility';

/**
 * One AI answer as every chat surface shows it (rules/59): the files it delivered, its text, the media
 * it made, pictures from the pages it used and its sources, all read from what is already stored on the message.
 */
export function AnswerBody({
  content = '',
  metadata,
  message,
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
  const shownText = textSlot === undefined ? boxedText : textSlot;

  return (
    <>
      {view.deliveredFileIds.length > 0 ? (
        <DeliveredFiles
          files={view.deliveredFileIds.map((fileId) => ({ fileId, filename: null }))}
        />
      ) : null}
      {/* An answer that asks questions draws them as a block in place of its plain-text copy. */}
      {view.questions === null || textSlot === null || isRaw === true ? (
        shownText
      ) : (
        <QuestionsBlockView set={view.questions} citations={view.citations} />
      )}
      <MediaGenerationCards items={view.mediaGenerations} />
      {message !== undefined && isRaw !== true && hasWebSources(metadata) ? (
        <PictureCards message={message} metadata={metadata} />
      ) : null}
      {showSources && view.sources !== null ? (
        <ResearchTranscriptPanel transcript={view.sources} />
      ) : null}
    </>
  );
}
