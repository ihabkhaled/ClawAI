import { QUESTION_FENCE_OPENING } from '@/constants/question-set.constants';
import { MessageRole } from '@/enums';
import {
  messageBlocksSchema,
  questionsBlockSchema,
  textBlockSchema,
} from '@/lib/validation/question-set.schema';
import type { ChatMessage } from '@/types';
import type {
  OpenQuestionSet,
  QuestionAnswersRequest,
  QuestionDraft,
  QuestionDrafts,
  QuestionItem,
  QuestionSetView,
} from '@/types/question-set.types';

/** The question set stored on an answer, or null. Anything that does not fit the shape is ignored. */
export function readQuestionSet(metadata: unknown): QuestionSetView | null {
  const envelope = messageBlocksSchema.safeParse(metadata);
  if (!envelope.success) {
    return null;
  }
  const { items } = envelope.data.blocks;
  const block = items
    .map((item) => questionsBlockSchema.safeParse(item))
    .find((parsed) => parsed.success)?.data;
  if (block === undefined) {
    return null;
  }
  const intro = items
    .map((item) => textBlockSchema.safeParse(item))
    .flatMap((parsed) => (parsed.success ? [parsed.data.markdown] : []))
    .join('\n\n');
  return {
    setId: block.setId,
    intro,
    items: block.items,
    otherMaxChars: block.limits.otherMaxChars,
  };
}

/** Questions stay open while their answer is the last thing said; any later message closes them. */
export function findOpenQuestionSet(messages: readonly ChatMessage[]): OpenQuestionSet | null {
  const last = messages.findLast(
    (message) => message.role === MessageRole.USER || message.role === MessageRole.ASSISTANT,
  );
  if (last === undefined || last.role !== MessageRole.ASSISTANT) {
    return null;
  }
  const set = readQuestionSet(last.metadata);
  return set === null ? null : { messageId: last.id, set };
}

/** A streaming answer without the raw question block it is still writing. */
export function hideStreamingQuestionBlock(content: string): {
  text: string;
  isWritingQuestions: boolean;
} {
  const start = content.startsWith(QUESTION_FENCE_OPENING)
    ? 0
    : content.indexOf(`\n${QUESTION_FENCE_OPENING}`);
  return start === -1
    ? { text: content, isWritingQuestions: false }
    : { text: content.slice(0, start), isWritingQuestions: true };
}

export function emptyQuestionDraft(): QuestionDraft {
  return { optionIds: [], otherText: '' };
}

/** One pick: a single choice replaces (and clears typed text), a multiple choice adds or removes. */
export function toggleQuestionOption(
  item: QuestionItem,
  draft: QuestionDraft,
  optionId: string,
): QuestionDraft {
  const isPicked = draft.optionIds.includes(optionId);
  if (item.multi) {
    return {
      ...draft,
      optionIds: isPicked
        ? draft.optionIds.filter((id) => id !== optionId)
        : [...draft.optionIds, optionId],
    };
  }
  return { optionIds: isPicked ? [] : [optionId], otherText: '' };
}

/** Typed text on a single choice takes the place of the picked option. */
export function typeQuestionAnswer(
  item: QuestionItem,
  draft: QuestionDraft,
  text: string,
): QuestionDraft {
  return {
    optionIds: item.multi || text === '' ? draft.optionIds : [],
    otherText: text,
  };
}

/** A transcript added after what is already typed, within the length the server accepts. */
export function appendSpokenWords(current: string, words: string, maxChars: number): string {
  return [current.trim(), words.trim()]
    .filter((part) => part !== '')
    .join(' ')
    .slice(0, maxChars);
}

/** The send field, or null while nothing is answered. */
export function buildQuestionAnswers(
  openSet: OpenQuestionSet,
  drafts: QuestionDrafts,
  note: string,
): QuestionAnswersRequest | null {
  const answers = openSet.set.items.flatMap((item) => {
    const draft = drafts[item.id] ?? emptyQuestionDraft();
    const otherText = draft.otherText.trim();
    return draft.optionIds.length === 0 && otherText === ''
      ? []
      : [
          {
            questionId: item.id,
            optionIds: draft.optionIds,
            ...(otherText === '' ? {} : { otherText }),
          },
        ];
  });
  const trimmedNote = note.trim();
  if (answers.length === 0 && trimmedNote === '') {
    return null;
  }
  return {
    sourceMessageId: openSet.messageId,
    answers,
    ...(trimmedNote === '' ? {} : { note: trimmedNote }),
  };
}
