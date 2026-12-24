import { type DecisionAnswer, DecisionQuestionKind } from '../../media-judge';

/** The "yes" share (0 to 1) of one yes/no answer, or null when that question has no yes/no answer. */
export function yesOf(answers: readonly DecisionAnswer[], key: string): number | null {
  const answer = answers.find((item) => item.key === key);
  return answer?.kind === DecisionQuestionKind.YES_NO ? answer.yes : null;
}
