import { TOKENS_PER_MILLION } from '../media-judge.constants';
import { DecisionQuestionKind } from '../media-judge.enums';
import type {
  DecisionAnswer,
  DecisionCost,
  DecisionQuestion,
  DecisionWireAnswer,
  DecisionWireResponse,
} from '../media-judge.types';

function isUnit(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function toAnswer(question: DecisionQuestion, wire: DecisionWireAnswer): DecisionAnswer | null {
  const confidence = wire.confidence;
  if (!isUnit(confidence) || wire.type !== question.kind) return null;
  switch (question.kind) {
    case DecisionQuestionKind.YES_NO:
      return isUnit(wire.noul)
        ? { key: question.key, kind: question.kind, yes: wire.noul, confidence }
        : null;
    case DecisionQuestionKind.CHOICE:
      return typeof wire.choice === 'string' &&
        wire.choice in question.options &&
        wire.probabilities !== undefined
        ? {
            key: question.key,
            kind: question.kind,
            choice: wire.choice,
            probabilities: wire.probabilities,
            confidence,
          }
        : null;
    case DecisionQuestionKind.SCORE:
      return typeof wire.score === 'number' &&
        Number.isFinite(wire.score) &&
        wire.score >= 0 &&
        wire.score <= question.levels.length - 1
        ? { key: question.key, kind: question.kind, score: wire.score, confidence }
        : null;
  }
}

export function parseAnswers(
  questions: readonly DecisionQuestion[],
  response: DecisionWireResponse,
): DecisionAnswer[] | null {
  const wireAnswers = response.answers;
  if (wireAnswers === undefined) return null;
  const answers: DecisionAnswer[] = [];
  for (const question of questions) {
    const wire = wireAnswers[question.key];
    const answer = wire === undefined ? null : toAnswer(question, wire);
    if (answer === null) return null;
    answers.push(answer);
  }
  return answers;
}

export function costOf(
  response: DecisionWireResponse,
  microUsdPerMillionInputTokens: number | null,
): DecisionCost {
  const raw = response.usage?.total_input_tokens;
  const inputTokens =
    typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  return {
    inputTokens,
    costMicroUsd:
      microUsdPerMillionInputTokens === null
        ? null
        : Math.ceil((inputTokens * microUsdPerMillionInputTokens) / TOKENS_PER_MILLION),
  };
}
