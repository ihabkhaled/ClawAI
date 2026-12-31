import { z } from 'zod';
import { CostClass, LocalComputeOwnership } from '../../../generated/prisma';

// A per-million micro-USD rate. Bounded so a fat-fingered admin entry cannot
// price a model at a level that overflows downstream arithmetic — the ceiling
// is $1,000 per million tokens, far above any real frontier model.
//
// Three answers, on purpose: a number sets the rate, an explicit null clears it,
// and a rate the request does not mention is carried over from the version being
// replaced. So no `.default(...)` here: a default would turn "not mentioned"
// into "clear it".
//
// Never `z.coerce`: `Number('')`, `Number('  ')`, `Number(false)` and
// `Number([])` are all 0, so a blank value published a free rate. Only a number,
// or a string of digits, is a rate; anything else is refused. A free rate is
// written as 0.
const RATE_DIGITS_PATTERN = /^\d{1,10}$/;

const rateSchema = z
  .preprocess(
    (value) =>
      typeof value === 'string' && RATE_DIGITS_PATTERN.test(value) ? Number(value) : value,
    z.number().int().min(0).max(1_000_000_000),
  )
  .nullable()
  .optional();

// A token count, read like a rate (no coercion), and never 0.
const thresholdSchema = z
  .preprocess(
    (value) =>
      typeof value === 'string' && RATE_DIGITS_PATTERN.test(value) ? Number(value) : value,
    z.number().int().min(1).max(1_000_000_000),
  )
  .nullable()
  .optional();

export const publishModelCostSchema = z
  .object({
    provider: z.string().min(1).max(64),
    modelKey: z.string().min(1).max(200),
    currency: z.string().length(3).default('USD'),
    inputPerMillionMicroUsd: rateSchema,
    outputPerMillionMicroUsd: rateSchema,
    cachedInputPerMillionMicroUsd: rateSchema,
    audioInputPerMillionMicroUsd: rateSchema,
    cachedAudioInputPerMillionMicroUsd: rateSchema,
    cacheWritePerMillionMicroUsd: rateSchema,
    reasoningPerMillionMicroUsd: rateSchema,
    imagePerUnitMicroUsd: rateSchema,
    audioPerUnitMicroUsd: rateSchema,
    videoPerUnitMicroUsd: rateSchema,
    toolCallPerUnitMicroUsd: rateSchema,
    searchCallPerUnitMicroUsd: rateSchema,
    codeRunPerUnitMicroUsd: rateSchema,
    ttsPerCharacterMicroUsd: rateSchema,
    // Long-prompt tier. The threshold is a token count (never 0); null clears.
    longContextThresholdTokens: thresholdSchema,
    longContextInputPerMillionMicroUsd: rateSchema,
    longContextCachedInputPerMillionMicroUsd: rateSchema,
    longContextOutputPerMillionMicroUsd: rateSchema,
    // Not mentioned = the replaced version's class; for a first price, the class of the price.
    // It gates plan access, so it is never reset by omission.
    costClass: z.nativeEnum(CostClass).optional(),
    localComputeOwnership: z.nativeEnum(LocalComputeOwnership).nullable().default(null),
    notes: z.string().max(1000).nullable().default(null),
  })
  // A price with only one side is not a price: cost cannot be bounded from
  // input alone, and a half-priced model would look cheap and bill wrong.
  // So the pair is mentioned together, and set or cleared together.
  .refine(
    ({ inputPerMillionMicroUsd: input, outputPerMillionMicroUsd: output }) =>
      (input === undefined) === (output === undefined) && (input === null) === (output === null),
    { message: 'input and output rates must be supplied together' },
  )
  .refine(
    ({ longContextInputPerMillionMicroUsd: input, longContextOutputPerMillionMicroUsd: output }) =>
      (input === undefined) === (output === undefined) && (input === null) === (output === null),
    { message: 'long-prompt input and output rates must be supplied together' },
  );

export type PublishModelCostDto = z.infer<typeof publishModelCostSchema>;

export const estimateModelCostSchema = z.object({
  provider: z.string().min(1).max(64),
  modelKey: z.string().min(1).max(200),
  promptTokens: z.coerce.number().int().min(0).max(10_000_000),
  maxOutputTokens: z.coerce.number().int().min(0).max(10_000_000),
});

export type EstimateModelCostDto = z.infer<typeof estimateModelCostSchema>;

export const priceModelCostSchema = z.object({
  provider: z.string().min(1).max(64),
  modelKey: z.string().min(1).max(200),
  inputTokens: z.coerce.number().int().min(0).max(100_000_000).default(0),
  cachedInputTokens: z.coerce.number().int().min(0).max(100_000_000).default(0),
  reasoningTokens: z.coerce.number().int().min(0).max(100_000_000).default(0),
  outputTokens: z.coerce.number().int().min(0).max(100_000_000).default(0),
  toolCalls: z.coerce.number().int().min(0).max(100_000).default(0),
  searchCalls: z.coerce.number().int().min(0).max(100_000).default(0),
  // Images produced. Priced per unit rather than per token — an image endpoint
  // reports no token usage at all, so this is the only signal that the call cost
  // anything. Defaults to 0 so every existing text-only caller is unchanged.
  imageUnits: z.coerce.number().int().min(0).max(1_000).default(0),
  // Seconds of input audio (speech-to-text) and characters synthesised
  // (text-to-speech). Same defaulting: text-only callers are unchanged.
  audioSeconds: z.coerce.number().int().min(0).max(7_200).default(0),
  ttsCharacters: z.coerce.number().int().min(0).max(100_000).default(0),
});

export type PriceModelCostDto = z.infer<typeof priceModelCostSchema>;
