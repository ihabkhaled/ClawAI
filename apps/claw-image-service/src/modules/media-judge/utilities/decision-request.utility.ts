import {
  DECISION_CHOICE_OPTIONS_MAX,
  DECISION_CHOICE_OPTIONS_MIN,
  DECISION_IMAGE_MIME_TYPES,
  DECISION_INLINE_BYTES_VENDOR_MAX,
  DECISION_MAX_QUESTIONS,
  DECISION_OPTION_KEY_MAX,
  DECISION_QUESTION_KEY_PATTERN,
  DECISION_SCORE_LEVELS_MAX,
  DECISION_SCORE_LEVELS_MIN,
} from '../media-judge.constants';
import { DecisionQuestionKind } from '../media-judge.enums';
import type {
  DecisionInput,
  DecisionLimits,
  DecisionQuestion,
  DecisionWireQuestion,
  DecisionWireRequest,
} from '../media-judge.types';

export function toWireQuestion(question: DecisionQuestion): DecisionWireQuestion {
  switch (question.kind) {
    case DecisionQuestionKind.YES_NO:
      return { type: question.kind, instructions: question.instructions };
    case DecisionQuestionKind.CHOICE:
      return {
        type: question.kind,
        instructions: question.instructions,
        criteria: question.options,
      };
    case DecisionQuestionKind.SCORE:
      return {
        type: question.kind,
        instructions: question.instructions,
        criteria: question.levels,
      };
  }
}

function questionIsValid(question: DecisionQuestion): boolean {
  if (!DECISION_QUESTION_KEY_PATTERN.test(question.key)) return false;
  if (question.instructions.trim().length === 0) return false;
  if (question.kind === DecisionQuestionKind.CHOICE) {
    const keys = Object.keys(question.options);
    return (
      keys.length >= DECISION_CHOICE_OPTIONS_MIN &&
      keys.length <= DECISION_CHOICE_OPTIONS_MAX &&
      keys.every((key) => key.length > 0 && key.length <= DECISION_OPTION_KEY_MAX)
    );
  }
  return (
    question.kind !== DecisionQuestionKind.SCORE ||
    (question.levels.length >= DECISION_SCORE_LEVELS_MIN &&
      question.levels.length <= DECISION_SCORE_LEVELS_MAX &&
      question.levels.every((level) => level.trim().length > 0))
  );
}

function inputBytes(inputs: readonly DecisionInput[]): number {
  return inputs.reduce(
    (sum, input) =>
      sum + (input.kind === 'image' ? input.bytes.length : Buffer.byteLength(input.text, 'utf8')),
    0,
  );
}

export function requestIsValid(
  questions: readonly DecisionQuestion[],
  inputs: readonly DecisionInput[],
  limits: DecisionLimits,
): boolean {
  const maxQuestions = Math.min(limits.maxQuestions, DECISION_MAX_QUESTIONS);
  if (questions.length === 0 || questions.length > maxQuestions) return false;
  if (inputs.length === 0) return false;
  if (new Set(questions.map((question) => question.key)).size !== questions.length) return false;
  if (!questions.every(questionIsValid)) return false;
  const imagesOk = inputs.every((input) =>
    input.kind === 'text'
      ? input.text.trim().length > 0
      : input.bytes.length > 0 && DECISION_IMAGE_MIME_TYPES.has(input.mimeType),
  );
  if (!imagesOk) return false;
  const cap = Math.min(limits.maxInputBytes, DECISION_INLINE_BYTES_VENDOR_MAX);
  return inputBytes(inputs) <= cap;
}

export function toWireRequest(
  model: string,
  questions: readonly DecisionQuestion[],
  inputs: readonly DecisionInput[],
): DecisionWireRequest {
  return {
    model,
    input: inputs.map((input) =>
      input.kind === 'text'
        ? { type: 'text' as const, text: input.text }
        : {
            type: 'image' as const,
            data: input.bytes.toString('base64'),
            mime_type: input.mimeType,
          },
    ),
    questions: Object.fromEntries(
      questions.map((question) => [question.key, toWireQuestion(question)]),
    ),
  };
}
