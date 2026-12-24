import { CostClass } from '../../../generated/prisma';
import { type ModelCostSeedEntry } from '../types/model-cost-seed.types';

/**
 * Seed v22, pictures (2026-12-24): OpenAI's 2.6 image models, priced per image.
 *
 * Source: https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst and
 * https://developers.openai.com/api/docs/pricing, read 2026-12-24 (research file
 * `vendor-openai.md`, section 1). Image output is $30 per 1M tokens for all five ids of the
 * family. The vendor's own per-image output cost at 1024x1024 is:
 *   low  = 824 tokens   = $0.02472
 *   high = 1,756 tokens = $0.05268
 * (1536x1024 is cheaper at both tiers: $0.01992 and $0.04116, so the square figure is the dearest
 * stated one and every size is metered on it). `medium` has no figure on the page, so it is
 * never sent: image-service turns it into `high` (`resolveOpenAiImageQuality`).
 *
 * WHY PER IMAGE, TOKEN OUTPUT RATE 0. `POST /images/generations` is read by image-service
 * without its usage block (the same reason as the gpt-image-1 rows), so the per-image price
 * carries the money; the output token rate is published-and-zero, not unknown. Text input is
 * $5 per 1M; image-service reserves no prompt tokens, and a picture sent as an edit input
 * ($8 per 1M image input tokens on the page) is NOT billed separately: that is a known
 * under-charge until the adapter forwards `usage` (see the image-service CLAUDE.md).
 *
 * KEYS. `<model>` is the `high` price and `<model>@low` the `low` price. image-service
 * (`meteredImageModelKey`) picks the key from the quality it really sends. The 20 percent margin
 * is auth-service's, added once on the settled amount; no price here includes it.
 *
 * Not seeded on purpose: `gpt-image-2.5-*` (nothing calls them), medium quality, the `xhigh`
 * and `max` tiers (never sent), Grok 2K (no price on xAI's page; image-service never asks for
 * 2K), Nano Banana 3 and Grok edit inputs (no price figure found).
 */
export const MODEL_COST_NEW_ENTRIES_V22_IMAGE: readonly ModelCostSeedEntry[] = Object.freeze([
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-2.6-flare',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    imagePerUnitMicroUsd: 52_680,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-2.6-flare@low',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    imagePerUnitMicroUsd: 24_720,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-2.6-sunburst',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    imagePerUnitMicroUsd: 52_680,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-2.6-sunburst@low',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    imagePerUnitMicroUsd: 24_720,
  }),
]);
