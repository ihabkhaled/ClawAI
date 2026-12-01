import { z } from 'zod';

import {
  CLAIM_MODEL_PAIR_ID_PATTERN,
  CLAIM_MODEL_SENTENCE_ID_PATTERN,
} from '../constants/claim-model.constants';
import { ClaimModelVerdict } from '../enums/claim-model-verdict.enum';

/*
 * A model may answer with sentence ids and one of two or three words, nothing else. Any other field
 * is dropped by the schema, so no text a model wrote can reach a claim, a warning or the answer.
 */
export const claimProposalListSchema = z.object({ pairs: z.array(z.unknown()).max(100) });

export const claimProposalSchema = z.object({
  a: z.string().regex(CLAIM_MODEL_SENTENCE_ID_PATTERN),
  b: z.string().regex(CLAIM_MODEL_SENTENCE_ID_PATTERN),
  relation: z.enum([ClaimModelVerdict.SAME, ClaimModelVerdict.OPPOSITE]),
});

export const claimVerdictListSchema = z.object({ verdicts: z.array(z.unknown()).max(100) });

export const claimVerdictSchema = z.object({
  pair: z.string().regex(CLAIM_MODEL_PAIR_ID_PATTERN),
  verdict: z.nativeEnum(ClaimModelVerdict),
});

/** routing-service `GET /internal/assistant-models/:role/candidates`. */
export const claimModelCandidatesSchema = z.array(
  z.object({ provider: z.string().min(1).max(40), modelAlias: z.string().min(1).max(200) }),
);

/** routing-service model rates. A stand-in rate is another model's price and is refused. */
export const claimModelRateSchema = z.object({
  isPriced: z.boolean(),
  isFallbackRate: z.boolean().optional(),
  inputPerMillionMicroUsd: z.number().int().min(0).nullable(),
  outputPerMillionMicroUsd: z.number().int().min(0).nullable(),
});

export const claimModelConnectionSchema = z.object({
  apiKey: z.string().min(1),
  baseUrl: z.string().nullable().optional(),
});

export const claimModelOpenAiReplySchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }).optional() })),
  usage: z
    .object({
      prompt_tokens: z.number().int().min(0).optional(),
      completion_tokens: z.number().int().min(0).optional(),
      total_tokens: z.number().int().min(0).optional(),
    })
    .optional(),
});

export const claimModelOllamaReplySchema = z.object({
  message: z.object({ content: z.string() }),
  prompt_eval_count: z.number().int().min(0).optional(),
  eval_count: z.number().int().min(0).optional(),
});
