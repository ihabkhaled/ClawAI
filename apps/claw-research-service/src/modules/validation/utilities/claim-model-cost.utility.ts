import {
  CLAIM_MODEL_CHARS_PER_TOKEN_UPPER,
  CLAIM_MODEL_MAX_CALLS,
  CLAIM_MODEL_MAX_INPUT_CHARS,
  CLAIM_MODEL_MAX_OUTPUT_TOKENS,
  CLAIM_MODEL_PROMPT_OVERHEAD_CHARS,
  CLAIM_MODEL_QUESTION_MAX_CHARS,
  TOKENS_PER_MILLION,
} from '../constants/claim-model.constants';
import type {
  ClaimModelChoice,
  ClaimModelReply,
  ClaimModelSpend,
  ModelPrompt,
} from '../types/claim-model.types';

export const NO_MODEL_SPEND: ClaimModelSpend = {
  calls: 0,
  inputTokens: 0,
  outputTokens: 0,
  costMicroUsd: 0,
};

/** Rounded up: the platform's cost is never recorded as less than it was. */
export function modelCostMicroUsd(
  choice: ClaimModelChoice,
  inputTokens: number,
  outputTokens: number,
): number {
  return Math.ceil(
    (inputTokens * choice.inputPerMillionMicroUsd +
      outputTokens * choice.outputPerMillionMicroUsd) /
      TOKENS_PER_MILLION,
  );
}

/** What the two calls of one run can cost at most, held before the first one. */
export function worstCaseModelCost(choice: ClaimModelChoice): number {
  const characters =
    CLAIM_MODEL_MAX_INPUT_CHARS +
    CLAIM_MODEL_PROMPT_OVERHEAD_CHARS +
    CLAIM_MODEL_QUESTION_MAX_CHARS;
  const input = Math.ceil(characters / CLAIM_MODEL_CHARS_PER_TOKEN_UPPER);
  return CLAIM_MODEL_MAX_CALLS * modelCostMicroUsd(choice, input, CLAIM_MODEL_MAX_OUTPUT_TOKENS);
}

/**
 * The spend after one more dial. A call that never reached the provider costs
 * nothing; one with no usage figures counts at its upper estimate.
 */
export function addModelCall(
  spend: ClaimModelSpend,
  choice: ClaimModelChoice,
  prompt: ModelPrompt,
  reply: ClaimModelReply,
  maxOutputTokens: number = CLAIM_MODEL_MAX_OUTPUT_TOKENS,
): ClaimModelSpend {
  if (!reply.sent) {
    return spend;
  }
  const upperInput = Math.ceil(
    (prompt.system.length + prompt.user.length) / CLAIM_MODEL_CHARS_PER_TOKEN_UPPER,
  );
  const input = reply.inputTokens ?? upperInput;
  const output = reply.outputTokens ?? maxOutputTokens;
  return {
    calls: spend.calls + 1,
    inputTokens: spend.inputTokens + input,
    outputTokens: spend.outputTokens + output,
    costMicroUsd: spend.costMicroUsd + modelCostMicroUsd(choice, input, output),
  };
}
