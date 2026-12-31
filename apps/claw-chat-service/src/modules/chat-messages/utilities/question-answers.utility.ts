import { HttpStatus } from '@nestjs/common';
import { BusinessException } from '../../../common/errors/business.exception';
import {
  MESSAGE_CONTENT_MAX_CHARS,
  MESSAGE_CONTENT_MAX_ERROR,
} from '../constants/message-content.constants';
import {
  QUESTION_ANSWER_INVALID_CODE,
  QUESTION_SET_NOT_FOUND_CODE,
  QUESTIONS_BLOCK_KIND,
} from '../constants/question-set.constants';
import type { QuestionAnswersInput } from '../dto/question-answer-fields.dto';
import type {
  Question,
  QuestionAnswer,
  QuestionAnswersRecord,
  QuestionsBlock,
} from '../types/question-set.types';

function isQuestionsBlock(value: unknown): value is QuestionsBlock {
  if (typeof value !== 'object' || value === null) return false;
  const { kind, items } = value as { kind?: unknown; items?: unknown };
  return kind === QUESTIONS_BLOCK_KIND && Array.isArray(items);
}

/** The question set this service stored on an assistant message, or null. */
export function storedQuestionsBlock(metadata: unknown): QuestionsBlock | null {
  if (typeof metadata !== 'object' || metadata === null) return null;
  const items = (metadata as { blocks?: { items?: unknown } }).blocks?.items;
  return Array.isArray(items) ? (items.find(isQuestionsBlock) ?? null) : null;
}

function refuse(reason: string): BusinessException {
  return new BusinessException(reason, QUESTION_ANSWER_INVALID_CODE, HttpStatus.BAD_REQUEST);
}

function checkOne(question: Question, answer: QuestionAnswer, otherMaxChars: number): void {
  const known = new Set(question.options.map((option) => option.id));
  const picked = new Set(answer.optionIds);
  if (picked.size !== answer.optionIds.length || answer.optionIds.some((id) => !known.has(id))) {
    throw refuse('An answer names an option this question does not have');
  }
  if (!question.multi && answer.optionIds.length > 1) {
    throw refuse('This question takes one option');
  }
  const other = answer.otherText ?? '';
  if (other !== '' && !question.allowOther) {
    throw refuse('This question does not take a typed answer');
  }
  if (other.length > otherMaxChars) {
    throw refuse(`A typed answer may be at most ${String(otherMaxChars)} characters`);
  }
}

/** The answers that say something, each checked against the stored set. */
function checkedAnswers(
  block: QuestionsBlock,
  input: QuestionAnswersInput,
  otherMaxChars: number,
): QuestionAnswer[] {
  const questions = new Map(block.items.map((question) => [question.id, question]));
  const seen = new Set<string>();
  return input.answers.flatMap((answer) => {
    const question = questions.get(answer.questionId);
    if (question === undefined || seen.has(answer.questionId)) {
      throw refuse('An answer names an unknown or repeated question');
    }
    seen.add(answer.questionId);
    checkOne(question, answer, otherMaxChars);
    const otherText = answer.otherText ?? '';
    return answer.optionIds.length === 0 && otherText === ''
      ? []
      : [
          {
            questionId: answer.questionId,
            optionIds: answer.optionIds,
            ...(otherText === '' ? {} : { otherText }),
          },
        ];
  });
}

/** The answers as the user's own message: the question's number and name, then what was chosen or typed. */
export function composeAnswersContent(
  block: QuestionsBlock,
  record: QuestionAnswersRecord,
  typed: string,
): string {
  const answered = new Map(record.answers.map((answer) => [answer.questionId, answer]));
  const lines = block.items.flatMap((question, index) => {
    const answer = answered.get(question.id);
    if (answer === undefined) return [];
    const labels = question.options
      .filter((option) => answer.optionIds.includes(option.id))
      .map((option) => option.label);
    const value = [labels.join(', '), answer.otherText ?? ''].filter((part) => part !== '');
    return [`${String(index + 1)}. ${question.header ?? question.question}: ${value.join('; ')}`];
  });
  return [lines.join('\n'), record.note ?? '', typed.trim()]
    .filter((part) => part !== '')
    .join('\n\n');
}

/**
 * Checks a send that answers questions and writes its `content`. `source` must be an assistant message of the
 * same thread (the caller has already checked the thread is the user's), so another chat's set is a 404.
 */
export function applyQuestionAnswers<
  TDto extends { threadId: string; content: string; questionAnswers?: QuestionAnswersInput },
>(
  dto: TDto,
  source: { threadId: string; role: string; metadata: unknown } | null,
  otherMaxChars: number,
): TDto {
  const input = dto.questionAnswers;
  if (input === undefined) return dto;
  const block =
    source !== null && source.threadId === dto.threadId && source.role === 'ASSISTANT'
      ? storedQuestionsBlock(source.metadata)
      : null;
  if (block === null) {
    throw new BusinessException(
      'These questions are no longer in this conversation',
      QUESTION_SET_NOT_FOUND_CODE,
      HttpStatus.NOT_FOUND,
    );
  }
  const answers = checkedAnswers(block, input, otherMaxChars);
  const note = input.note ?? '';
  if (answers.length === 0 && note === '') throw refuse('Answer at least one question');
  if (note.length > otherMaxChars) {
    throw refuse(`A typed answer may be at most ${String(otherMaxChars)} characters`);
  }
  const record: QuestionAnswersRecord = {
    sourceMessageId: input.sourceMessageId,
    answers,
    ...(note === '' ? {} : { note }),
  };
  const content = composeAnswersContent(block, record, dto.content);
  if (content.length > MESSAGE_CONTENT_MAX_CHARS) throw refuse(MESSAGE_CONTENT_MAX_ERROR);
  return { ...dto, content, questionAnswers: { ...record, answers: record.answers } };
}
