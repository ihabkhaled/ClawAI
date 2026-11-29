import { z } from 'zod';

import {
  HIGHLIGHT_JUDGE_MAX_RAW_WHY_CHARS,
  HIGHLIGHT_JUDGE_MAX_REPLY_ITEMS,
  HIGHLIGHT_JUDGE_MAX_SECOND,
} from '../constants/highlight-judge.constants';

// Shapes of a judge's reply. A model reply is untrusted: the envelope is checked here, every item is
// checked on its own (one bad item never loses the others) and every string is cleaned before it is
// stored. No transform changes a shape: the gateway stores the parsed reply and validates it again
// on a replay, so these schemas accept their own output.

const dimension = z.number().min(0).max(10);
const shortText = z.string().max(40);
const idText = z.string().max(16);
const second = z.number().min(0).max(HIGHLIGHT_JUDGE_MAX_SECOND);

export const highlightJudgeItemSchema = z.object({
  candidateId: idText,
  hook: dimension,
  payoff: dimension,
  standalone: dimension,
  categoryFit: dimension,
  category: shortText.nullable().default(null),
  keep: z.boolean(),
  why: z.string().max(HIGHLIGHT_JUDGE_MAX_RAW_WHY_CHARS).default(''),
  flags: z.array(shortText).max(20).default([]),
  betterStartSec: second.nullable().default(null),
  betterEndSec: second.nullable().default(null),
  framesSupport: z.boolean().nullable().default(null),
  duplicateOf: idText.nullable().default(null),
  evidenceSec: z.array(second).max(20).default([]),
});

export const highlightJudgeEnvelopeSchema = z.object({
  scores: z.array(z.unknown()).max(HIGHLIGHT_JUDGE_MAX_REPLY_ITEMS),
  injectionSuspected: z.boolean().default(false),
});
