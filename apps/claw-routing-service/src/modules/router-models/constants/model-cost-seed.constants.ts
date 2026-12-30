import { CostClass } from '../../../generated/prisma';
import { type ModelCostSeedEntry } from '../types/model-cost-seed.types';
import { buildAggregatorCostSeedEntries } from '../utilities/aggregator-cost-seed.utility';
import { applySeedCorrections } from '../utilities/model-cost-seed-correction.utility';
import { AGGREGATOR_COST_ROWS } from './model-cost-seed-aggregators.constants';
import {
  MODEL_COST_CORRECTIONS_V20,
  MODEL_COST_NEW_ENTRIES_V20,
} from './model-cost-seed-corrections.constants';
import {
  MODEL_COST_CORRECTIONS_V22,
  MODEL_COST_NEW_ENTRIES_V22,
} from './model-cost-seed-media.constants';
import { MODEL_COST_NEW_ENTRIES_V22_IMAGE } from './model-cost-seed-image.constants';
import { OLLAMA_CLOUD_COST_ROWS } from './model-cost-seed-ollama.constants';

/// Identity of the first-install price bootstrap. Bumping the version re-runs
/// the seed; changing the payload without bumping it is a checksum mismatch,
/// not a silent overwrite.
///
/// v4 (2026-09-25): OpenAI image models move from a fake per-token rate
/// ("$/image / 8192 tokens") to their real per-IMAGE list price, flagged
/// `supersedesSeededPrice` so an install that already ran v3 gets a NEW version
/// row for them (the v3 rows are retired, never edited).
///
/// v5 (2026-09-25): OpenAI `whisper-1` priced per SECOND of input audio
/// (`audioPerUnitMicroUsd`), so file-service's PAYG-metered transcription
/// (PaygSurface.TRANSCRIPTION) settles on real money instead of being blocked
/// as unpriced. A new model, so it FILLS a gap — no `supersedesSeededPrice`.
///
/// v6 (2026-09-25): text-to-speech ("Read aloud", PaygSurface.TTS, multimodal
/// batch 9). OpenAI `tts-1` / `tts-1-hd` priced per CHARACTER
/// (`ttsPerCharacterMicroUsd`); Gemini `gemini-2.5-flash-preview-tts` priced
/// per token (text in, audio out). New models — they fill gaps.
///
/// v7 (2026-09-25): SIZE-aware `gpt-image-1`. Sized price rows keyed
/// `gpt-image-1@<width>x<height>` (HIGH quality, which image-service pins):
/// 1024x1024 $0.167, 1024x1536 and 1536x1024 $0.25 per image. image-service
/// reserves against the row for the size it sends (an unknown size against the
/// dearest row), so a portrait/landscape image is no longer charged the square
/// price. New keys — they fill gaps; the v4 `gpt-image-1` row is untouched.
///
/// v8 (2026-09-25): xAI Grok Imagine images priced PER IMAGE
/// (`imagePerUnitMicroUsd`): `grok-imagine-image` $0.02, `grok-imagine-image-2.0`
/// $0.08 (its top tier — image-service pins neither quality nor resolution for
/// xAI). Until now neither had a row, so the provider fallback priced them at
/// `grok-4`'s TOKEN rate and a zero-token finalize settled every Grok image at
/// $0. New keys fill gaps, flagged `replacesFallbackRate` so auth's cached
/// fallback answer for them is busted by `routing.model_cost.published`.
///
/// v9 (2026-09-26): QUALITY-aware `dall-e-3`. A new key `dall-e-3@hd` at
/// OpenAI's HD list price, $0.080 per 1024x1024 image. image-service meters a
/// dall-e-3 call sent at `hd` (or an unrecognised quality) against it; standard
/// or no quality stays on the v4 `dall-e-3` row ($0.040). Before v9 an HD image
/// was charged the standard price. New key — it fills a gap; the v4 row is
/// untouched.
///
/// v10 (2026-09-29): OpenAI `gpt-4o-transcribe` ($0.006/min) and
/// `gpt-4o-mini-transcribe` ($0.003/min) priced per SECOND of input audio,
/// like whisper-1. New keys — they fill gaps. file-service still calls only
/// whisper-1; the rows exist so the day it can call these they are priced.
///
/// v11 (2026-09-30): video generation priced per SECOND (`videoPerUnitMicroUsd`):
/// Veo 3.1 Lite/Fast/Standard and grok-imagine-video(-1.5). New keys — they fill
/// gaps. OpenAI Sora is not seeded (API shut down 2026-09-24).
///
/// v12 (2026-10-02): Gemini `nano-banana-pro-preview` (an alias of Gemini 3 Pro Image) at
/// the `gemini-3-pro-image-preview` price. A new key — it fills a gap, flagged
/// `replacesFallbackRate` so auth's cached fallback answer for it is busted.
///
/// v13 (2026-10-30): official text-model prices for every exposed Anthropic, OpenAI,
/// Gemini and xAI model that was still billed at its provider's DEAREST row
/// (`PROVIDER_FALLBACK`; for example claude-sonnet-5 at $15/$75 instead of $2/$10).
/// New keys fill gaps and are flagged `replacesFallbackRate`; the three Gemini 2.5
/// cache-hit rates are corrected in place with `supersedesSeededPrice`. Sources and
/// the rows left unpriced on purpose: docs/03-architecture/model-price-ledger-2026-10-30.md.
/// v14 (2026-10-31): prices for the 474 OpenRouter, NVIDIA NIM, Hugging Face, Groq and AI Horde models that were
/// unpriced and so refused on every plan. Sources, estimates and the 37 left unpriced on purpose:
/// docs/03-architecture/model-price-ledger-2026-10-31.md. New keys fill gaps; nothing is repriced.
///
/// v15 (2026-10-31): media-generation prices checked against the providers' price cards.
/// Gemini 3.1 Flash Image output $30/M -> $60/M and the grok-imagine-image-2.0 per-image
/// price $0.08 -> $0.04 are CORRECTED in place (`supersedesSeededPrice`); the new
/// image/video keys fill gaps. Veo prices are aggregator sourced, not from Google's card.
///
/// v16 (2026-11-01): `gemini-omni-1.1-flash`, Google's replacement for the Veo 3.1 models it shut
/// down on 2026-10-22. Priced per SECOND of 720p video at the pricing page's about $0.10/s
/// ($17.50 per 1M video output tokens at 5,792 tokens/s). A new key: it fills a gap. The Veo
/// rows stay for old receipts.
///
/// v17 (2026-11-01): `gemini-nano-banana-2.1` image row (input $1.50/M, image output $30/M).
/// A new key: it fills a gap.
///
/// v18 (2026-11-29): from 2026-12-01 Google serves `gemini-2.5-pro` with `gemini-3.8-flash` and bills it at
/// 3.8 Flash rates, so its row is CORRECTED in place to the 2027 3.8 Flash price ($1.50/M in, $7.50/M out,
/// $0.15/M cached). `gemini-3.8-flash-tts` ($1/$18 per M) and `gemini-3.8-flash-lite-tts` ($1/$12 per M),
/// the replacements for the 2.5 and 3.1 preview TTS models that shut down 2026-12-18, are new keys. All at
/// the 2027 price (half price until 2026-12-31). Source: ai.google.dev/gemini-api/docs/pricing and
/// /deprecations, read 2026-11-29. `gemini-2.5-flash` already matches its replacement 3.5 Flash-Lite.
///
/// v19 (2026-11-29): AUDIO input rates for the Gemini models that charge audio apart from text
/// (`audioInputPerMillionMicroUsd`; Google's pricing page, Standard tier, read 2026-11-29):
/// 2.5 Flash-Lite $0.30 (text $0.10), 3.1 Flash-Lite $0.50 (text $0.25), 3 Flash preview $1.00 (text
/// $0.50). Before v19 their audio was billed at the text rate. Corrected in place.
///
/// v20 (2026-11-30): production price corrections from the providers' own cards, read 2026-11-30:
/// the long-prompt tier (Gemini Pro, OpenAI GPT-5.4 and later, xAI, Claude Haiku 5.5, OpenRouter's
/// `overrides`), Google's cached AUDIO rates, changed OpenRouter list prices, three Gemini image
/// input rates, and rows for three models that billed at another model's price. The list is
/// `model-cost-seed-corrections.constants.ts`; the before/after table is
/// docs/changes/2026-11-30-production-price-corrections.md.
///
/// v21 (2026-12-10): adds the missing cache-write rate to seven direct OpenAI GPT-6 rows entered by
/// an administrator (`MODEL_COST_CACHE_WRITE_FILLS_V21`). It fills an empty field only; no other rate
/// changes. docs/changes/2026-12-10-gpt6-cache-write-rate.md.
///
/// v22 (2026-12-24): video prices by size (`<model>@<height>p`: Omni 1.2 at 360p to 4K, Grok video at
/// 480p to 1080p), the bare Grok video rows corrected to their 720p price (the size the adapter sends,
/// REVIEW item 2), Grok 1.5 Lite, Lyria 4, speech through OpenRouter, transcription (Gemini, OpenAI,
/// Groq, xAI) and Gemini Decision. Sources and dates are on each row in
/// `model-cost-seed-media.constants.ts`. Pictures (`model-cost-seed-image.constants.ts`): the OpenAI 2.6 image models flare
/// and sunburst, per image at high ($0.05268) and `@low` ($0.02472), from OpenAI's model page read 2026-12-24.
///
/// v23 (2026-12-24): `gpt-5.6-sol` was seeded below OpenAI's price. Now $5 in, $0.50 cached, $6.25 cache
/// write, $30 out per M; above 272K input $10 / $1 / $45 (developers.openai.com/api/docs/pricing and
/// /models/gpt-5.6-sol, read 2026-12-24). The seeded row is superseded; an administrator's price stays.
///
/// v25 (2026-12-30): completes the OpenAI `gpt-6.3-astra`, `gpt-6.3-astra-healthcare` and
/// `gpt-6.2-astra-healthcare` rows (`MODEL_COST_ROW_FILLS_V25`): cache-write rate, long-prompt tier,
/// and the ULTRA class. docs/changes/2026-12-30-gpt6-astra-row-completion.md.
export const MODEL_COST_SEED_NAME = 'model-cost-list-prices-2026-v25';
export const MODEL_COST_SEED_VERSION = 25;

/// Next in routing-service's 740_040_00N advisory-lock block (001 = deployment
/// backfill, 002 = router chain). Distinct from payment-service's 740_018_001
/// so the locks can never collide if the two services ever share a database.
export const MODEL_COST_SEED_LOCK_ID = 740_040_003;

/// Stamped on every seeded row so an operator can tell a bootstrap price from a
/// synced or hand-entered one at a glance, without joining the seed ledger.
export const MODEL_COST_SEED_NOTES =
  'Seeded from the provider public price card. LIST price, not a negotiated rate — verify before relying on it for margin.';

// ═══════════════════════════════════════════════════════════════════════════
// PUBLIC LIST PRICES, 2026. READ THIS BEFORE CHANGING A NUMBER.
//
// WHY THIS FILE EXISTS AT ALL.
// `ModelCostVersion` had a schema, a service, a controller and a spec but no
// seeder, so on a fresh install the price table was EMPTY. Under assumption A6
// of the PAYG plan ("unpriced model on a PAYG provider = blocked, never free"),
// an empty table refuses every paid request on day one. This is the bootstrap
// that stops that happening; it is launch-blocking, not a nicety.
//
// WHAT THESE NUMBERS ARE.
// LIST prices copied from each provider's public pricing card, in integer
// micro-USD per MILLION tokens. `$1.25 / 1M tokens` is `1_250_000`, because
// MICRO_USD_PER_USD is 1_000_000. They are seeded as
// `source: SEED, confidence: ESTIMATED, isAdminOverride: false`.
//
// WHAT THESE NUMBERS ARE NOT.
// They are NOT a contract, NOT a negotiated enterprise rate, and NOT
// guaranteed current — provider price cards move and this file does not. They
// are ESTIMATES an operator is expected to verify against their own invoices
// before treating the wallet's arithmetic as a margin number. Regional
// surcharges, batch discounts and volume commitments are out of scope. A
// long-prompt tier is expressed by `longContext` (seed v20); only its first
// level is stored where a card names two.
//
// TWO INVARIANTS THAT MUST SURVIVE EVERY EDIT.
//  1. `isAdminOverride: false` and `source: SEED`, so a later automated sync
//     MAY update these rows. `ModelCostService.applySyncedRates` refuses to
//     touch a row an administrator has pinned — an admin override must NEVER
//     be clobbered, by this seed or by a nightly scrape, because losing a
//     hand-negotiated rate silently mis-bills every request on that model.
//  2. The seed only ever FILLS A GAP. A model that already has any price
//     history is skipped entirely, so re-running this can never overwrite a
//     price someone else set.
//
// REASONING TOKENS. No provider publishes a reasoning rate that differs from
// its output rate — reasoning/thinking tokens are billed as output everywhere.
// `reasoningPerMillionMicroUsd` is therefore set equal to the output rate on
// models that report a separate reasoning count, and left null on models that
// do not. Both are numerically identical, because `calculateCostMicroUsd`
// already falls back to the output rate when the reasoning rate is null; the
// explicit value documents that the equality was checked rather than assumed.
// The buckets are summed as DISJOINT quantities, so a caller must never pass
// reasoning tokens inside `outputTokens` as well.
//
// CACHE WRITES. Only Anthropic charges separately to write a cache entry
// (1.25x input for the 5-minute TTL). Everyone else folds it into the input
// rate, so `cacheWritePerMillionMicroUsd` is null for them rather than 0 —
// null means "not published", 0 would mean "free".
// ═══════════════════════════════════════════════════════════════════════════

const LISTED_COST_SEED_ENTRIES: readonly ModelCostSeedEntry[] = Object.freeze([
  // ── OpenAI ───────────────────────────────────────────────────────────────
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5',
    inputPerMillionMicroUsd: 1_250_000,
    cachedInputPerMillionMicroUsd: 125_000,
    outputPerMillionMicroUsd: 10_000_000,
    reasoningPerMillionMicroUsd: 10_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5-mini',
    inputPerMillionMicroUsd: 250_000,
    cachedInputPerMillionMicroUsd: 25_000,
    outputPerMillionMicroUsd: 2_000_000,
    reasoningPerMillionMicroUsd: 2_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4o',
    inputPerMillionMicroUsd: 2_500_000,
    cachedInputPerMillionMicroUsd: 1_250_000,
    outputPerMillionMicroUsd: 10_000_000,
    // Not a reasoning model: it reports no separate reasoning token count.
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4o-mini',
    inputPerMillionMicroUsd: 150_000,
    cachedInputPerMillionMicroUsd: 75_000,
    outputPerMillionMicroUsd: 600_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'o3',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 8_000_000,
    reasoningPerMillionMicroUsd: 8_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'o4-mini',
    inputPerMillionMicroUsd: 1_100_000,
    cachedInputPerMillionMicroUsd: 275_000,
    outputPerMillionMicroUsd: 4_400_000,
    reasoningPerMillionMicroUsd: 4_400_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),

  // ── Anthropic ────────────────────────────────────────────────────────────
  // The only provider that publishes a distinct cache-WRITE rate (1.25x input
  // for the 5-minute TTL). Cache reads are 0.1x input.
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-opus-4',
    inputPerMillionMicroUsd: 15_000_000,
    cachedInputPerMillionMicroUsd: 1_500_000,
    outputPerMillionMicroUsd: 75_000_000,
    reasoningPerMillionMicroUsd: 75_000_000,
    cacheWritePerMillionMicroUsd: 18_750_000,
    costClass: CostClass.ULTRA,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-sonnet-4',
    inputPerMillionMicroUsd: 3_000_000,
    cachedInputPerMillionMicroUsd: 300_000,
    outputPerMillionMicroUsd: 15_000_000,
    reasoningPerMillionMicroUsd: 15_000_000,
    cacheWritePerMillionMicroUsd: 3_750_000,
    costClass: CostClass.PREMIUM,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-haiku-4-5',
    inputPerMillionMicroUsd: 1_000_000,
    cachedInputPerMillionMicroUsd: 100_000,
    outputPerMillionMicroUsd: 5_000_000,
    reasoningPerMillionMicroUsd: 5_000_000,
    cacheWritePerMillionMicroUsd: 1_250_000,
    costClass: CostClass.STANDARD,
  }),

  // ── Google Gemini ────────────────────────────────────────────────────────
  // Rates are the STANDARD context tier. Gemini charges more above 200k input
  // tokens; a single per-model rate cannot express that, so long-context
  // requests are under-priced here and an operator should verify.
  // v18: from 2026-12-01 Google answers gemini-2.5-pro with gemini-3.8-flash and bills 3.8 Flash rates.
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-2.5-pro',
    inputPerMillionMicroUsd: 1_500_000,
    cachedInputPerMillionMicroUsd: 150_000,
    outputPerMillionMicroUsd: 7_500_000,
    reasoningPerMillionMicroUsd: 7_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    supersedesSeededPrice: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-2.5-flash',
    inputPerMillionMicroUsd: 300_000,
    cachedInputPerMillionMicroUsd: 30_000,
    outputPerMillionMicroUsd: 2_500_000,
    reasoningPerMillionMicroUsd: 2_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    supersedesSeededPrice: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-2.5-flash-lite',
    audioInputPerMillionMicroUsd: 300_000,
    inputPerMillionMicroUsd: 100_000,
    cachedInputPerMillionMicroUsd: 10_000,
    outputPerMillionMicroUsd: 400_000,
    reasoningPerMillionMicroUsd: 400_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    supersedesSeededPrice: true,
  }),

  // ── DeepSeek ─────────────────────────────────────────────────────────────
  // `cachedInput` here is DeepSeek's cache-HIT input price. Off-peak discounts
  // are not modelled: the rate is the peak (higher) one, so the wallet never
  // under-reserves.
  Object.freeze({
    provider: 'DEEPSEEK',
    modelKey: 'deepseek-chat',
    inputPerMillionMicroUsd: 270_000,
    cachedInputPerMillionMicroUsd: 70_000,
    outputPerMillionMicroUsd: 1_100_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  Object.freeze({
    provider: 'DEEPSEEK',
    modelKey: 'deepseek-reasoner',
    inputPerMillionMicroUsd: 550_000,
    cachedInputPerMillionMicroUsd: 140_000,
    outputPerMillionMicroUsd: 2_190_000,
    reasoningPerMillionMicroUsd: 2_190_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),

  // ── xAI Grok ─────────────────────────────────────────────────────────────
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-4',
    inputPerMillionMicroUsd: 3_000_000,
    cachedInputPerMillionMicroUsd: 750_000,
    outputPerMillionMicroUsd: 15_000_000,
    reasoningPerMillionMicroUsd: 15_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-3-mini',
    inputPerMillionMicroUsd: 300_000,
    cachedInputPerMillionMicroUsd: 75_000,
    outputPerMillionMicroUsd: 500_000,
    reasoningPerMillionMicroUsd: 500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
  }),
  // ── xAI Grok Imagine images: PER-IMAGE list price (unit metering, seed v8) ─
  //
  // Source: xAI's public model/pricing docs, as of 2026-08-07, researched and
  // approved by the owner on 2026-09-25 and NOT re-fetched here:
  //   https://docs.x.ai/developers/models/grok-imagine-image
  //   https://docs.x.ai/developers/models
  // grok-imagine-image is $0.02 per output image at both 1K and 2K.
  // grok-imagine-image-2.0 is $0.04 (low/1K) … $0.08 (medium/2K) per image.
  //
  // WHICH TIER. image-service sends xAI only `model`, `prompt`, `n: 1` and
  // `response_format` — no quality and no resolution (xAI documents neither as
  // an OpenAI-style parameter), so the tier is xAI's choice. 2.0 is priced at
  // its TOP tier ($0.08) so it is never under-charged.
  //
  // WHY PER IMAGE, TOKEN RATES 0. `/images/generations` on xAI returns no token
  // usage (only `usage.cost_in_usd_ticks`, which image-service logs next to our
  // charge for reconciliation and never bills from). Token rates are
  // published-and-zero, not unknown; the per-image column carries the money.
  //
  // WHY `replacesFallbackRate`. Both models were callable before this row
  // existed, so routing priced them by the provider fallback (grok-4, a TOKEN
  // row) and auth may hold that answer in its 300 s cache. The flag publishes
  // `routing.model_cost.published` for them when the gap is filled.
  //
  // A Grok image model with NO row here is refused by image-service (never
  // metered on a cheaper row); -quality has its own row below.
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-imagine-image',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    imagePerUnitMicroUsd: 20_000,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-imagine-image-2.0',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    // v15: official price is $0.04 per image (docs.x.ai/developers/models, checked
    // 2026-10-31); v8 had seeded the $0.08 top tier.
    imagePerUnitMicroUsd: 40_000,
    replacesFallbackRate: true,
    supersedesSeededPrice: true,
  }),
  // v15: `grok-imagine-image-quality` $0.05 per image (docs.x.ai/developers/models,
  // checked 2026-10-31). New key, fills a gap.
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-imagine-image-quality',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    imagePerUnitMicroUsd: 50_000,
    replacesFallbackRate: true,
  }),

  // ── Image generation ─────────────────────────────────────────────────────
  //
  // Without a row here `findRate` returns null and every paid image generation
  // is refused with PAYG_PRICING_UNAVAILABLE — which is exactly what it was
  // doing: no image model had a price, so image generation could not run at
  // all, on any provider.
  //
  // KEYED AS THE IMAGE SERVICE SENDS THEM — bare, not the connector catalog's
  // `models/...` form. The reservation looks the price up by the string the
  // caller passes, so a row under a different spelling is a row nobody finds.
  //
  // Gemini bills a generated image as output TOKENS, so its published output
  // rate is the real rate and the hold prices itself correctly.
  //
  // OpenAI bills PER IMAGE, not per token. The reservation has only a token
  // ceiling to price from (IMAGE_PAYG_NOMINAL_OUTPUT_TOKENS = 8192), so the
  // per-image list price is expressed as the output rate that makes that
  // ceiling come out at the price of one image. It is not a per-token rate
  // OpenAI publishes; it is the per-image price divided by the ceiling, so the
  // hold matches what the image actually costs.
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-2.5-flash-image',
    inputPerMillionMicroUsd: 300_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 30_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  Object.freeze({
    provider: 'GEMINI',
    // v15: official image output is $60/M tokens (ai.google.dev/gemini-api/docs/pricing,
    // checked 2026-10-31); it was seeded at $30/M.
    modelKey: 'gemini-3.1-flash-image-preview',
    inputPerMillionMicroUsd: 300_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 60_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    supersedesSeededPrice: true,
  }),
  // v15: Gemini image keys without the -preview suffix (pricing page, checked 2026-10-31).
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-flash-image',
    inputPerMillionMicroUsd: 300_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 60_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3-pro-image',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 120_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-flash-lite-image',
    inputPerMillionMicroUsd: 300_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 30_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3-pro-image-preview',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 120_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
  }),
  // `nano-banana-pro-preview` is Google's name for Gemini 3 Pro Image (seed v12): same
  // model, same list price as `gemini-3-pro-image-preview`. It carries no `image` in
  // its id, so without its own row an image generation pinned to it is unpriced and
  // therefore blocked (rule 37 item 5).
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'nano-banana-pro-preview',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 120_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  // v17: Gemini Nano Banana 2.1 (ai.google.dev/gemini-api/docs/pricing, 2026-11-01): input $1.50/M,
  // image output $30/M (1K image = 1,120 tokens = $0.0336; 2K $0.0504; 4K $0.113).
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-nano-banana-2.1',
    inputPerMillionMicroUsd: 1_500_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 30_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  // ── OpenAI images: PER-IMAGE list prices (unit metering, seed v4) ────────
  //
  // Source: OpenAI's public pricing page (platform.openai.com/docs/pricing,
  // "Image generation" per-image table), figures supplied by the owner on
  // 2026-09-25 and NOT re-fetched here — verify against an invoice before
  // treating them as margin numbers.
  //
  // WHY PER IMAGE. `POST /images/generations` returns no token usage, so the
  // old token rates ("$/image / 8192 nominal tokens") priced every OpenAI image
  // at $0: the finalize carried zero tokens and the whole hold was released.
  // The image is now charged by `imagePerUnitMicroUsd` x images returned.
  //
  // WHY THE OUTPUT TOKEN RATE IS 0. The per-image price IS the output-image
  // token cost, already converted. A non-zero output rate would bill the same
  // image twice the day the adapter starts forwarding `usage`, and would also
  // inflate every hold by 8,192 x rate. 0 is published-and-zero, not unknown;
  // auth-service's local-fallback check looks at the per-unit column too, so a
  // zero-token row with a per-image price is priced, not blocked.
  //
  // WHICH QUALITY. image-service sends `n: 1`, size `1024x1024` by default and,
  // from chat, NO `quality` — so gpt-image-1 runs at `auto`, whose worst case is
  // `high`. Priced at high so an `auto` that resolves high is never
  // under-charged (low $0.011 / medium $0.042 / high $0.167). dall-e-3 without
  // a quality is `standard` ($0.040; HD is $0.080 — its own `dall-e-3@hd` row
  // since seed v9). A direct API caller asking for a larger dall-e size is a
  // known under-charge — see the image-service CLAUDE.md.
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'dall-e-3',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    imagePerUnitMicroUsd: 40_000,
    supersedesSeededPrice: true,
  }),
  // ── OpenAI dall-e-3 by QUALITY (unit metering, seed v9) ──────────────────
  //
  // Source: the same OpenAI pricing page as the v4 rows
  // (platform.openai.com/docs/pricing, "Image generation"): dall-e-3 HD
  // 1024x1024 $0.080 per image. image-service keys it `dall-e-3@hd`
  // (`meteredImageModelKey`) for a call sent at `hd` or an unknown quality;
  // `standard` / no quality stays on the `dall-e-3` row above. A new key, so it
  // fills a gap — the key was never requested before v9, so no
  // `replacesFallbackRate` either.
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'dall-e-3@hd',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    imagePerUnitMicroUsd: 80_000,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'dall-e-2',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    imagePerUnitMicroUsd: 20_000,
    supersedesSeededPrice: true,
  }),
  // Text prompt input is $5/M; kept so a future adapter that forwards
  // `usage.input_tokens` prices the prompt. Image-service reserves 0 prompt
  // tokens today, so it contributes nothing yet.
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-1',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    imagePerUnitMicroUsd: 167_000,
    supersedesSeededPrice: true,
  }),
  // v15: OpenAI image models billed per image-output token (platform.openai.com/docs/pricing,
  // "Image generation", checked 2026-10-31): gpt-image-1.5 and chatgpt-image-latest $32/M,
  // gpt-image-2 $30/M, gpt-image-1-mini $8/M. The text-prompt input rate was not part of the
  // brief; text input is set to the gpt-image-1 rate ($5/M; $2/M for the mini) so the row is
  // priced in and out. image-service reserves 0 prompt tokens today.
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-1.5',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 32_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'chatgpt-image-latest',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 32_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-2',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 30_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-1-mini',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 8_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    replacesFallbackRate: true,
  }),
  // ── OpenAI gpt-image-1 by SIZE (unit metering, seed v7) ──────────────────
  //
  // Source: the same OpenAI pricing page as the v4 rows above
  // (platform.openai.com/docs/pricing, "Image generation", HIGH quality),
  // owner-supplied 2026-09-25 and NOT re-fetched here: 1024x1024 $0.167,
  // 1024x1536 / 1536x1024 $0.25 per image.
  //
  // WHY SEPARATE ROWS. One `imagePerUnitMicroUsd` cannot vary by size, and a
  // price must never live in a constant (rule 37 item 13), so each priced size
  // is its own immutable ModelCostVersion row. image-service picks the key
  // (`meteredImageModelKey`), auth-service prices reserve AND finalize from the
  // same reservation's key. The bare `gpt-image-1` row (v4, the square price)
  // stays for any hold taken before v7.
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-1@1024x1024',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    imagePerUnitMicroUsd: 167_000,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-1@1024x1536',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    imagePerUnitMicroUsd: 250_000,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-image-1@1536x1024',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    imagePerUnitMicroUsd: 250_000,
  }),
  // ── OpenAI speech-to-text: PER-SECOND list price (unit metering, seed v5) ─
  //
  // Source: OpenAI's public pricing page (platform.openai.com/docs/pricing,
  // "Transcription and speech generation"): whisper-1 is $0.006 / minute of
  // input audio, figure supplied by the owner on 2026-09-25 and NOT re-fetched
  // here. $0.006 / 60 s = $0.0001 / s = 100 micro-USD per second, exactly.
  //
  // WHY PER SECOND. `/audio/transcriptions` reports no token usage; with
  // `response_format: verbose_json` it reports the clip's `duration`, which is
  // what file-service finalizes on. Token rates are 0 because whisper bills
  // no tokens — published-and-zero, not unknown; the per-second column carries
  // the money, and auth's local-fallback check reads it (rule 37 item 17).
  //
  // gpt-4o-transcribe / gpt-4o-mini-transcribe: seeded in v10, below.
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'whisper-1',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    audioPerUnitMicroUsd: 100,
  }),
  // ── OpenAI gpt-4o transcription models (unit metering, seed v10) ────────
  //
  // Source: https://developers.openai.com/api/docs/pricing (redirect target of
  // platform.openai.com/docs/pricing), "Transcription", fetched 2026-09-29:
  //   gpt-4o-transcribe       $2.50 in / $10.00 out per 1M tokens, est. $0.006 / minute
  //   gpt-4o-mini-transcribe  $1.25 in / $5.00  out per 1M tokens, est. $0.003 / minute
  // $0.006 / 60 s = 100 micro-USD per second; $0.003 / 60 s = 50.
  //
  // WHY PER SECOND, token rates 0. file-service's transcription meter settles
  // on the clip's DURATION (`audioSeconds`), never on tokens; carrying the
  // token rates too would bill the same clip twice the day usage is forwarded.
  // The per-minute figure is OpenAI's own published estimate, not a list rate —
  // verify against an invoice before relying on it for margin. file-service
  // calls only whisper-1 today (OPENAI_TRANSCRIPTION_MODEL, not data-driven).
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4o-transcribe',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    audioPerUnitMicroUsd: 100,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4o-mini-transcribe',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    audioPerUnitMicroUsd: 50,
  }),
  // ── Video generation (per-SECOND unit metering, seed v11) ────────────────
  //
  // Sources, fetched 2026-09-30:
  //   Veo:  https://ai.google.dev/gemini-api/docs/pricing — "Veo 3.1" $0.40/s
  //         (720p/1080p), "Veo 3.1 Fast" $0.10/s at 720p, "Veo 3.1 Lite" $0.05/s at
  //         720p, all with audio. 1080p and 4K cost more; image-service generates at
  //         720p only, so 720p is the price that applies.
  //   xAI:  https://docs.x.ai/docs/models — grok-imagine-video $0.050/s,
  //         grok-imagine-video-1.5 $0.080/s (no resolution tiers stated).
  //   OpenAI Sora is NOT seeded: OpenAI shut the Sora 2 models and the Videos API
  //   down on 2026-09-24 with no replacement (developers.openai.com model pages).
  //
  // Per SECOND, token rates 0: image-service reserves and settles on the clip
  // length (`videoSeconds`), never on tokens, so carrying token rates as well would
  // bill the same clip twice. Unpriced means blocked (rule 37 item 5): a video
  // model with no row here cannot be reserved and so cannot be generated.
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'veo-3.1-lite-generate-preview',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    videoPerUnitMicroUsd: 50000,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'veo-3.1-fast-generate-preview',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    videoPerUnitMicroUsd: 100000,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'veo-3.1-generate-preview',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    videoPerUnitMicroUsd: 400000,
  }),
  // v15: the same Veo 3.1 prices under the ids without `-generate-preview` (720p, with audio).
  // AGGREGATOR sourced, not Google's own card; the -preview rows above are unchanged.
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'veo-3.1-lite',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    videoPerUnitMicroUsd: 50000,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'veo-3.1-fast',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    videoPerUnitMicroUsd: 100000,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'veo-3.1-generate',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    videoPerUnitMicroUsd: 400000,
    replacesFallbackRate: true,
  }),
  // v16: Gemini Omni Flash video, about $0.10/s at 720p (ai.google.dev/gemini-api/docs/pricing, 2026-11-01).
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-omni-1.1-flash',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    videoPerUnitMicroUsd: 100000,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-imagine-video',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    videoPerUnitMicroUsd: 50000,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-imagine-video-1.5',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    videoPerUnitMicroUsd: 80000,
  }),
  // ── Text-to-speech (unit + token metering, seed v6) ─────────────────────
  //
  // Source: OpenAI's public pricing page (platform.openai.com/docs/pricing,
  // "Transcription and speech generation") and Google's Gemini API pricing
  // page (ai.google.dev/gemini-api/docs/pricing, "Gemini 2.5 Flash Preview
  // TTS"), figures supplied by the owner on 2026-09-25 and NOT re-fetched
  // here — verify against an invoice before treating them as margin numbers.
  //
  // OpenAI tts-1 is $15 / 1M characters = 15 micro-USD per character, tts-1-hd
  // $30 / 1M = 30. `/audio/speech` returns bytes and no usage, so chat-service
  // reserves and finalizes `ttsCharacters` (the characters it sent). Token
  // rates are published-and-zero, not unknown (rule 37 item 17).
  //
  // gemini-2.5-flash-preview-tts is $0.50 / 1M input (text) tokens and $10.00 /
  // 1M output (audio) tokens; the response carries `usageMetadata`, so it
  // settles on tokens and carries no per-character rate.
  //
  // gpt-4o-mini-tts is NOT seeded: it bills audio-output tokens its speech
  // endpoint does not report, so it could not be settled exactly. Unpriced
  // means blocked (rule 37 item 5), and chat-service skips it anyway.
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'tts-1',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    ttsPerCharacterMicroUsd: 15,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'tts-1-hd',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    ttsPerCharacterMicroUsd: 30,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-2.5-flash-preview-tts',
    inputPerMillionMicroUsd: 500_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 10_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  // v15 audio generation (image-service audio-generation; PAYG_MODEL_UNPRICED otherwise).
  // Sources, verified 2026-10-31 and mirrored from image-service's AUDIO_PRICE_TABLE:
  //   ai.google.dev/gemini-api/docs/pricing (paid tier, Standard) and
  //   developers.openai.com/api/docs/models/gpt-4o-mini-tts.
  // The v6 note above that gpt-4o-mini-tts is not seeded is superseded: image-service meters
  // it on TOKENS ($0.60/M text in, $12/M audio out), not characters. tts-1, tts-1-hd and
  // gemini-2.5-flash-preview-tts were verified as already seeded.
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4o-mini-tts',
    inputPerMillionMicroUsd: 600_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 12_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-2.5-pro-preview-tts',
    inputPerMillionMicroUsd: 1_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 20_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-flash-tts-preview',
    inputPerMillionMicroUsd: 1_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 20_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  // v18: the Gemini 3.8 TTS models, at the 2027-01-01 price (audio output is half price until 2026-12-31).
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.8-flash-tts',
    inputPerMillionMicroUsd: 1_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 18_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.8-flash-lite-tts',
    inputPerMillionMicroUsd: 1_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 12_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  // Music (Lyria) is priced per SONG. PaygSurface has no per-song unit, so image-service
  // meters one song as `imageUnits: 1` on the TTS surface; the per-song price therefore
  // lives in `imagePerUnitMicroUsd`, token rates are published-and-zero.
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'lyria-3-clip-preview',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    imagePerUnitMicroUsd: 40_000,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'lyria-3-pro-preview',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    imagePerUnitMicroUsd: 80_000,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'lyria-3.5',
    inputPerMillionMicroUsd: 0,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 0,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    imagePerUnitMicroUsd: 80_000,
    replacesFallbackRate: true,
  }),

  // ── Connector presets batch 2 (ADR-116/117) ─────────────────────────────
  //
  // Checked 2026-09-24, live via WebFetch against each provider's own pricing
  // page — cited per row. NOT copied from a preset or a changelog. A provider
  // in CONNECTOR_PRESETS with NO row here (Groq, Cerebras, Qwen, OpenRouter,
  // Vercel AI Gateway) is deliberately left unpriced rather than guessed:
  //   - Groq (groq.com/pricing, console.groq.com/pricing): both pages render
  //     their price table client-side; no number could be verified.
  //   - Cerebras (cerebras.ai/pricing, inference-docs.cerebras.ai/support/pricing):
  //     same — page renders the table client-side.
  //   - Qwen/Alibaba Model Studio (alibabacloud.com/help/en/model-studio/models):
  //     lists models, no price figures on the fetched page.
  //   - OpenRouter and Vercel AI Gateway are AGGREGATORS/pass-throughs: they
  //     charge the underlying provider's own list price per model (Vercel:
  //     "AI Gateway charges no markup and no platform fee on tokens", per
  //     vercel.com/docs/ai-gateway/pricing, 2026-09-24). There is no single
  //     per-aggregator rate to seed; each underlying model needs its own row,
  //     which is exactly what `findRate` already falls through to null for.
  // Per assumption A6, an unpriced model on a metered provider is BLOCKED, not
  // free — leaving these out is the safe default, not an oversight.
  Object.freeze({
    // mistral.ai/pricing, 2026-09-24: "Mistral Large costs $0.5 /M tokens in
    // and $1.5 /M tokens out."
    provider: 'MISTRAL',
    modelKey: 'mistral-large-latest',
    inputPerMillionMicroUsd: 500_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 1_500_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  Object.freeze({
    // together.ai/pricing, 2026-09-24: Llama 3.3 70B serverless, $1.04/M
    // tokens in and out.
    provider: 'TOGETHER',
    modelKey: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    inputPerMillionMicroUsd: 1_040_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 1_040_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  Object.freeze({
    // docs.fireworks.ai/serverless/pricing, 2026-09-24: unlisted models over
    // 16B parameters are billed a flat $0.90/M tokens in and out; 70B falls in
    // that bucket.
    provider: 'FIREWORKS',
    modelKey: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
    inputPerMillionMicroUsd: 900_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 900_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  Object.freeze({
    // deepinfra.com/pricing, 2026-09-24: meta-llama/Llama-3.3-70B-Instruct-Turbo
    // is $0.10/M input, $0.32/M output.
    provider: 'DEEPINFRA',
    modelKey: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    inputPerMillionMicroUsd: 100_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 320_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
  }),
  Object.freeze({
    // cloud.sambanova.ai/plans/pricing, 2026-09-24: Meta-Llama-3.3-70B-Instruct
    // is $0.60/M input, $1.20/M output.
    provider: 'SAMBANOVA',
    modelKey: 'Meta-Llama-3.3-70B-Instruct',
    inputPerMillionMicroUsd: 600_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 1_200_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  Object.freeze({
    // developers.cloudflare.com/workers-ai/platform/pricing, 2026-09-24:
    // @cf/meta/llama-3.3-70b-instruct-fp8-fast is $0.293/M input tokens (26,668
    // neurons), $2.253/M output tokens (204,805 neurons) at $0.011/1,000 neurons.
    provider: 'CLOUDFLARE',
    modelKey: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    inputPerMillionMicroUsd: 293_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 2_253_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  Object.freeze({
    // docs.perplexity.ai/getting-started/pricing, 2026-09-24: "sonar" base
    // model is $1.00/M tokens in and out (excludes the separate per-request
    // search fee, which is not a token rate and cannot be expressed here).
    provider: 'PERPLEXITY',
    modelKey: 'sonar',
    inputPerMillionMicroUsd: 1_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 1_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  Object.freeze({
    // cohere.com/pricing, 2026-09-24: Command R+ 08-2024 is $2.50/M input,
    // $10.00/M output — Cohere's most capable Command model.
    provider: 'COHERE',
    modelKey: 'command-r-plus-08-2024',
    inputPerMillionMicroUsd: 2_500_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 10_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
  }),
  Object.freeze({
    // docs.z.ai/guides/overview/pricing, 2026-09-24: GLM-4.6 is $0.60/M
    // input, $2.20/M output.
    provider: 'ZAI',
    modelKey: 'glm-4.6',
    inputPerMillionMicroUsd: 600_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 2_200_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  Object.freeze({
    // platform.kimi.ai/docs/pricing/chat (Moonshot's pricing docs redirect
    // here), 2026-09-24: kimi-k2.6 is $0.16/M cache-hit input, $0.95/M
    // cache-miss input, $4.00/M output. cachedInput below is the cache-HIT
    // rate; the seeded input rate is the cache-MISS (peak) rate so the wallet
    // never under-reserves.
    provider: 'MOONSHOT',
    modelKey: 'kimi-k2.6',
    inputPerMillionMicroUsd: 950_000,
    cachedInputPerMillionMicroUsd: 160_000,
    outputPerMillionMicroUsd: 4_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  }),
  // ── v13: Anthropic, platform.claude.com/docs/en/about-claude/pricing (2026-10-30). Cache write = 5-minute TTL.
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-fable-5',
    inputPerMillionMicroUsd: 10_000_000,
    cachedInputPerMillionMicroUsd: 1_000_000,
    outputPerMillionMicroUsd: 50_000_000,
    reasoningPerMillionMicroUsd: 50_000_000,
    cacheWritePerMillionMicroUsd: 12_500_000,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-fable-5-1',
    inputPerMillionMicroUsd: 10_000_000,
    cachedInputPerMillionMicroUsd: 250_000,
    outputPerMillionMicroUsd: 50_000_000,
    reasoningPerMillionMicroUsd: 50_000_000,
    cacheWritePerMillionMicroUsd: 12_500_000,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-opus-5-5',
    inputPerMillionMicroUsd: 4_000_000,
    cachedInputPerMillionMicroUsd: 200_000,
    outputPerMillionMicroUsd: 20_000_000,
    reasoningPerMillionMicroUsd: 20_000_000,
    cacheWritePerMillionMicroUsd: 5_000_000,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-opus-5',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 25_000_000,
    reasoningPerMillionMicroUsd: 25_000_000,
    cacheWritePerMillionMicroUsd: 6_250_000,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-opus-4-8',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 25_000_000,
    reasoningPerMillionMicroUsd: 25_000_000,
    cacheWritePerMillionMicroUsd: 6_250_000,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-opus-4-7',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 25_000_000,
    reasoningPerMillionMicroUsd: 25_000_000,
    cacheWritePerMillionMicroUsd: 6_250_000,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-opus-4-6',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 25_000_000,
    reasoningPerMillionMicroUsd: 25_000_000,
    cacheWritePerMillionMicroUsd: 6_250_000,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-opus-4-5-20251101',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 25_000_000,
    reasoningPerMillionMicroUsd: 25_000_000,
    cacheWritePerMillionMicroUsd: 6_250_000,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-sonnet-5',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: 200_000,
    outputPerMillionMicroUsd: 10_000_000,
    reasoningPerMillionMicroUsd: 10_000_000,
    cacheWritePerMillionMicroUsd: 2_500_000,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-sonnet-4-6',
    inputPerMillionMicroUsd: 3_000_000,
    cachedInputPerMillionMicroUsd: 300_000,
    outputPerMillionMicroUsd: 15_000_000,
    reasoningPerMillionMicroUsd: 15_000_000,
    cacheWritePerMillionMicroUsd: 3_750_000,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'ANTHROPIC',
    modelKey: 'claude-sonnet-4-5-20250929',
    inputPerMillionMicroUsd: 3_000_000,
    cachedInputPerMillionMicroUsd: 300_000,
    outputPerMillionMicroUsd: 15_000_000,
    reasoningPerMillionMicroUsd: 15_000_000,
    cacheWritePerMillionMicroUsd: 3_750_000,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  // ── v13: OpenAI, developers.openai.com/api/docs/pricing, Standard tier (2026-10-30). Above 272k input tokens OpenAI bills 2x input / 1.5x output; a single rate cannot say so (see docs).
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.1',
    inputPerMillionMicroUsd: 1_250_000,
    cachedInputPerMillionMicroUsd: 125_000,
    outputPerMillionMicroUsd: 10_000_000,
    reasoningPerMillionMicroUsd: 10_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.2',
    inputPerMillionMicroUsd: 1_750_000,
    cachedInputPerMillionMicroUsd: 175_000,
    outputPerMillionMicroUsd: 14_000_000,
    reasoningPerMillionMicroUsd: 14_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.4',
    inputPerMillionMicroUsd: 2_500_000,
    cachedInputPerMillionMicroUsd: 250_000,
    outputPerMillionMicroUsd: 15_000_000,
    reasoningPerMillionMicroUsd: 15_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.4-mini',
    inputPerMillionMicroUsd: 750_000,
    cachedInputPerMillionMicroUsd: 75_000,
    outputPerMillionMicroUsd: 4_500_000,
    reasoningPerMillionMicroUsd: 4_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.4-nano',
    inputPerMillionMicroUsd: 200_000,
    cachedInputPerMillionMicroUsd: 20_000,
    outputPerMillionMicroUsd: 1_250_000,
    reasoningPerMillionMicroUsd: 1_250_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.5',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 30_000_000,
    reasoningPerMillionMicroUsd: 30_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.6-sol',
    inputPerMillionMicroUsd: 5_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 30_000_000,
    reasoningPerMillionMicroUsd: 30_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.6-terra',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: 200_000,
    outputPerMillionMicroUsd: 12_000_000,
    reasoningPerMillionMicroUsd: 12_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.6-luna',
    inputPerMillionMicroUsd: 200_000,
    cachedInputPerMillionMicroUsd: 20_000,
    outputPerMillionMicroUsd: 1_200_000,
    reasoningPerMillionMicroUsd: 1_200_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5-nano',
    inputPerMillionMicroUsd: 50_000,
    cachedInputPerMillionMicroUsd: 5_000,
    outputPerMillionMicroUsd: 400_000,
    reasoningPerMillionMicroUsd: 400_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5-pro',
    inputPerMillionMicroUsd: 15_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 120_000_000,
    reasoningPerMillionMicroUsd: 120_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.2-pro',
    inputPerMillionMicroUsd: 21_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 168_000_000,
    reasoningPerMillionMicroUsd: 168_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.4-pro',
    inputPerMillionMicroUsd: 30_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 180_000_000,
    reasoningPerMillionMicroUsd: 180_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-5.5-pro',
    inputPerMillionMicroUsd: 30_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 180_000_000,
    reasoningPerMillionMicroUsd: 180_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4.1',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 8_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4.1-mini',
    inputPerMillionMicroUsd: 400_000,
    cachedInputPerMillionMicroUsd: 100_000,
    outputPerMillionMicroUsd: 1_600_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4.1-nano',
    inputPerMillionMicroUsd: 100_000,
    cachedInputPerMillionMicroUsd: 25_000,
    outputPerMillionMicroUsd: 400_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'o1',
    inputPerMillionMicroUsd: 15_000_000,
    cachedInputPerMillionMicroUsd: 7_500_000,
    outputPerMillionMicroUsd: 60_000_000,
    reasoningPerMillionMicroUsd: 60_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'o1-pro',
    inputPerMillionMicroUsd: 150_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 600_000_000,
    reasoningPerMillionMicroUsd: 600_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'o3-pro',
    inputPerMillionMicroUsd: 20_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 80_000_000,
    reasoningPerMillionMicroUsd: 80_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'o3-mini',
    inputPerMillionMicroUsd: 1_100_000,
    cachedInputPerMillionMicroUsd: 550_000,
    outputPerMillionMicroUsd: 4_400_000,
    reasoningPerMillionMicroUsd: 4_400_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4-turbo',
    inputPerMillionMicroUsd: 10_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 30_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4',
    inputPerMillionMicroUsd: 30_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 60_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-4-0613',
    inputPerMillionMicroUsd: 30_000_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 60_000_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'OPENAI',
    modelKey: 'gpt-3.5-turbo',
    inputPerMillionMicroUsd: 500_000,
    cachedInputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: 1_500_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  // ── v13: Gemini, ai.google.dev/gemini-api/docs/pricing, Standard tier, text/image/video input (2026-10-30). gemini-3.6/3.8-flash are seeded at the 2027-01-01 price (half price until 2026-12-31) so the table never under-prices after the promotion.
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.5-flash-lite',
    inputPerMillionMicroUsd: 300_000,
    cachedInputPerMillionMicroUsd: 30_000,
    outputPerMillionMicroUsd: 2_500_000,
    reasoningPerMillionMicroUsd: 2_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-flash-lite',
    audioInputPerMillionMicroUsd: 500_000,
    inputPerMillionMicroUsd: 250_000,
    cachedInputPerMillionMicroUsd: 25_000,
    outputPerMillionMicroUsd: 1_500_000,
    reasoningPerMillionMicroUsd: 1_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
    supersedesSeededPrice: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-flash-lite-preview',
    inputPerMillionMicroUsd: 250_000,
    cachedInputPerMillionMicroUsd: 25_000,
    outputPerMillionMicroUsd: 1_500_000,
    reasoningPerMillionMicroUsd: 1_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-pro-preview',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: 200_000,
    outputPerMillionMicroUsd: 12_000_000,
    reasoningPerMillionMicroUsd: 12_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3-flash-preview',
    audioInputPerMillionMicroUsd: 1_000_000,
    inputPerMillionMicroUsd: 500_000,
    cachedInputPerMillionMicroUsd: 50_000,
    outputPerMillionMicroUsd: 3_000_000,
    reasoningPerMillionMicroUsd: 3_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
    supersedesSeededPrice: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.6-flash',
    inputPerMillionMicroUsd: 1_500_000,
    cachedInputPerMillionMicroUsd: 150_000,
    outputPerMillionMicroUsd: 7_500_000,
    reasoningPerMillionMicroUsd: 7_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GEMINI',
    modelKey: 'gemini-3.8-flash',
    inputPerMillionMicroUsd: 1_500_000,
    cachedInputPerMillionMicroUsd: 150_000,
    outputPerMillionMicroUsd: 7_500_000,
    reasoningPerMillionMicroUsd: 7_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  // ── v13: xAI, docs.x.ai/docs/models (2026-10-30), prompts below 200k tokens (2x above that).
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-4.7',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 6_000_000,
    reasoningPerMillionMicroUsd: 6_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-4.6',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: 500_000,
    outputPerMillionMicroUsd: 6_000_000,
    reasoningPerMillionMicroUsd: 6_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-4.5',
    inputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: 300_000,
    outputPerMillionMicroUsd: 6_000_000,
    reasoningPerMillionMicroUsd: 6_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.PREMIUM,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-4.3',
    inputPerMillionMicroUsd: 1_250_000,
    cachedInputPerMillionMicroUsd: 200_000,
    outputPerMillionMicroUsd: 2_500_000,
    reasoningPerMillionMicroUsd: 2_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-4.20-0309-reasoning',
    inputPerMillionMicroUsd: 1_250_000,
    cachedInputPerMillionMicroUsd: 200_000,
    outputPerMillionMicroUsd: 2_500_000,
    reasoningPerMillionMicroUsd: 2_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-4.20-0309-non-reasoning',
    inputPerMillionMicroUsd: 1_250_000,
    cachedInputPerMillionMicroUsd: 200_000,
    outputPerMillionMicroUsd: 2_500_000,
    reasoningPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-4.20-multi-agent-0309',
    inputPerMillionMicroUsd: 1_250_000,
    cachedInputPerMillionMicroUsd: 200_000,
    outputPerMillionMicroUsd: 2_500_000,
    reasoningPerMillionMicroUsd: 2_500_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
  Object.freeze({
    provider: 'GROK',
    modelKey: 'grok-build-0.1',
    inputPerMillionMicroUsd: 1_000_000,
    cachedInputPerMillionMicroUsd: 200_000,
    outputPerMillionMicroUsd: 2_000_000,
    reasoningPerMillionMicroUsd: 2_000_000,
    cacheWritePerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    replacesFallbackRate: true,
  }),
]);

export const MODEL_COST_SEED_ENTRIES: readonly ModelCostSeedEntry[] = Object.freeze([
  ...applySeedCorrections(
    [...LISTED_COST_SEED_ENTRIES, ...buildAggregatorCostSeedEntries(AGGREGATOR_COST_ROWS)],
    [...MODEL_COST_CORRECTIONS_V20, ...MODEL_COST_CORRECTIONS_V22],
  ),
  ...MODEL_COST_NEW_ENTRIES_V20,
  ...MODEL_COST_NEW_ENTRIES_V22,
  ...MODEL_COST_NEW_ENTRIES_V22_IMAGE,
  ...buildAggregatorCostSeedEntries(OLLAMA_CLOUD_COST_ROWS),
]);
