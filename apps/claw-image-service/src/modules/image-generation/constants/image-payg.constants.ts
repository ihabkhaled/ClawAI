import { type PaygReleaseReason } from '@claw/shared-entitlements';
import { BillingErrorCode } from '@claw/shared-types';

/**
 * The wire reason for a hold released because the generated image could not be
 * persisted (file store or asset row). auth-service's release DTO accepts
 * PROVIDER_ERROR | CANCELLED | TIMEOUT only, and the delivery was abandoned, so
 * CANCELLED; the log line names the cause (`reason=STORE_FAILED`).
 */
export const IMAGE_STORE_FAILED_RELEASE_REASON: PaygReleaseReason = 'CANCELLED';
/** What the settlement log line says caused that release. */
export const IMAGE_STORE_FAILED_LOG_REASON = 'STORE_FAILED';

/**
 * The output ceiling this service reserves against for one image.
 *
 * IT IS NEVER SENT TO AN IMAGE API. An image response is not token-bounded —
 * neither `POST /images/generations` nor `:generateContent` with
 * `responseModalities: ['TEXT','IMAGE']` accepts a max-output-token argument, so
 * `hold.maxOutputTokens` has no request field to land in. It exists here only so
 * `reserve` has a worst case to price the hold from.
 *
 * 8,192 is chosen against the one image family that reports tokens at all:
 * Gemini bills a generated image as a fixed block of output tokens (~1,290 for
 * 2.5 Flash Image) plus the text part. 8,192 covers several times that, so the
 * hold is never short, while staying ~4x smaller than the 30,512 text default —
 * which at any realistic output rate would hold more than a Starter plan's
 * entire daily allowance for a single picture.
 *
 * OpenAI image rows are priced PER IMAGE with an output token rate of 0, so for
 * them this ceiling adds nothing to the hold: the hold is exactly
 * `IMAGE_PAYG_IMAGES_PER_REQUEST x imagePerUnitMicroUsd`.
 */
export const IMAGE_PAYG_NOMINAL_OUTPUT_TOKENS = 8192;

/**
 * Images one generation request asks the provider for — the EXPECTED
 * `imageUnits` the hold is sized on.
 *
 * One, because that is what this service sends: the OpenAI adapter hard-codes
 * `n: 1`, Gemini and xAI return one image per call, and no request DTO carries
 * a count. If a count parameter is ever added, reserve on it instead of this.
 * Settlement never uses this number — it uses the images actually returned.
 */
export const IMAGE_PAYG_IMAGES_PER_REQUEST = 1;

/**
 * The prompt-token figure handed to `reserve` for an image request.
 *
 * Zero, deliberately. The image APIs do not report a prompt token count, and
 * inventing one from the prompt string would inflate the hold with a number no
 * provider will ever confirm at finalize. The prompt half of an image request is
 * a rounding error next to the image itself; the ceiling above is what actually
 * bounds the spend.
 */
export const IMAGE_PAYG_PROMPT_TOKENS = 0;

/**
 * Failure codes that mean "the wallet said no", as stored on
 * `ImageGeneration.errorCode`.
 *
 * A generation job is fire-and-forget (`void this.processJobWithFallback(...)`),
 * so a refused reservation has no HTTP response to surface on. It has to land in
 * the stored record or it is invisible — the user watches a spinner reach FAILED
 * with "please try again", tries again, and is refused again for a reason
 * nothing ever told them. These codes are what the SSE stream and the row carry
 * instead.
 */
export const IMAGE_CREDIT_FAILURE_CODES: readonly string[] = [
  BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
  BillingErrorCode.PAYG_PROMPT_TOO_EXPENSIVE,
  BillingErrorCode.PAYG_MODEL_UNPRICED,
  BillingErrorCode.PAYG_PRICING_UNAVAILABLE,
];

/**
 * User-facing message stored alongside a credit failure.
 *
 * Deliberately does NOT say "try again" — the retry that the generic provider
 * message invites would be refused identically, and each refusal costs the user
 * another wait. i18n for the rendered surface lives in the frontend; this string
 * is the stored fallback the SSE consumer shows when it has no key.
 */
export const IMAGE_CREDIT_FAILURE_MESSAGE =
  'Image generation needs pay-as-you-go credit. Add credit or switch to a local image model.';

/**
 * The quality every `gpt-image*` call is sent at. The per-image rates seeded
 * for `gpt-image-1` (seed v4 base row; seed v7 sized rows
 * `gpt-image-1@<size>`) are OpenAI's HIGH-quality list prices,
 * so the request must ask for exactly that tier: left unset, OpenAI's `auto`
 * picks a tier the charge does not follow, and a caller-supplied `low` would
 * be billed at the high price. The charge follows the call only when the call
 * is pinned.
 */
export const OPENAI_GPT_IMAGE_PRICED_QUALITY = 'high';

/** Model-id prefix of the OpenAI image family priced per image at a fixed quality. */
export const OPENAI_GPT_IMAGE_MODEL_PREFIX = 'gpt-image';

/**
 * OpenAI image models whose per-image price depends on the SIZE (at the pinned
 * quality). For these the hold is taken against a SIZED price row —
 * `<model>@<width>x<height>` (e.g. `gpt-image-1@1536x1024`) — seeded as its own
 * immutable `ModelCostVersion` row by routing-service (model-cost seed v7). The
 * prices themselves live only in those rows (rule 37 item 13); this service only
 * chooses WHICH row a call is metered against.
 */
export const OPENAI_SIZE_PRICED_IMAGE_MODELS: readonly string[] = ['gpt-image-1'];

/** Joins a model id and a size into the sized price key: `gpt-image-1@1024x1024`. */
export const SIZED_PRICE_KEY_SEPARATOR = '@';

/** The sizes a sized price row is seeded for (`<width>x<height>`). */
export const OPENAI_GPT_IMAGE_PRICED_SIZES: readonly string[] = [
  '1024x1024',
  '1024x1536',
  '1536x1024',
];

/**
 * The size an UNKNOWN size is metered as: the largest priced size, whose row is
 * the most expensive for the model (a bigger image never costs less at a fixed
 * quality; 1536x1024 and 1024x1536 share the top price). Never under-charge — a
 * size this service did not expect is billed as the dearest one.
 */
export const OPENAI_GPT_IMAGE_WORST_CASE_SIZE = '1536x1024';

/**
 * The OpenAI image model whose per-image price depends on the QUALITY:
 * `dall-e-3` standard is the base `dall-e-3` row (seed v4, $0.040) and `hd` is
 * `dall-e-3@hd` (routing model-cost seed v9, $0.080). The prices live only in
 * those rows (rule 37 item 13); this only names the model.
 */
export const OPENAI_QUALITY_PRICED_IMAGE_MODEL = 'dall-e-3';

/**
 * xAI Grok Imagine models that have their OWN per-image price row (routing
 * model-cost seed v8, corrected in v15: `grok-imagine-image` $0.02,
 * `grok-imagine-image-2.0` $0.04; xAI's models and pricing pages, read 2026-12-24, give the
 * same two figures and no separate 2K or edit price). The prices live only in those rows
 * (rule 37 item 13); this list only says which model ids ARE a row. Grok pictures are
 * therefore never asked for above 1K (`GROK_MAX_PRICED_SIDE`) and `quality` above `low` is
 * never sent.
 */
export const GROK_PER_IMAGE_PRICED_MODELS: readonly string[] = [
  'grok-imagine-image',
  'grok-imagine-image-2.0',
  // $0.05, the dearest Grok picture row (seed v15).
  'grok-imagine-image-quality',
];

/**
 * The row a Grok picture EDIT is metered on. xAI prints no separate edit price and says an edit
 * bills the input picture too, so the edit is held at the second-dearest generation row
 * (`grok-imagine-image-2.0`, $0.04) rather than the $0.02 base row. A Grok model id with NO row
 * is not metered on this one: it is refused (`isImageModelPriced`), never charged at a cheaper
 * row than it may really cost.
 */
export const GROK_IMAGE_EDIT_METER_MODEL = 'grok-imagine-image-2.0';

/**
 * OpenAI image-model id prefixes that belong to the gpt-image FAMILY
 * (`gpt-image-1.5`, `gpt-image-2`, `gpt-image-1-mini`, and ChatGPT's alias
 * `chatgpt-image-latest`). Only `gpt-image-1` has price rows (seed v4/v7); every
 * other id of the family is metered on the family's DEAREST row,
 * `gpt-image-1@1536x1024` ($0.25), so a newer id is never refused as unpriced and
 * never settles below its real price. Official OpenAI rates for these ids are
 * per-token only (developers.openai.com/api/docs/pricing, 2026-10-31: gpt-image-2
 * image output $30/M, gpt-image-1.5 and chatgpt-image-latest $32/M,
 * gpt-image-1-mini $8/M); a per-image figure at the pinned `high` quality is not
 * published there, so none is seeded and the family fallback applies.
 */
export const OPENAI_GPT_IMAGE_FAMILY_PREFIXES: readonly string[] = [
  OPENAI_GPT_IMAGE_MODEL_PREFIX,
  'chatgpt-image',
];

/** The price row an unseeded gpt-image-family id is metered on (dearest known tier). */
export const OPENAI_GPT_IMAGE_FAMILY_WORST_CASE_KEY = 'gpt-image-1@1536x1024';

/**
 * Gemini image models with their own seeded row (token-priced, output $/M:
 * 2.5 Flash Image $30, 3.1 Flash Image and its preview $60, 3.1 Flash-Lite Image $30,
 * Nano Banana 2.1 $30, 3 Pro Image and its `nano-banana-pro-preview` alias $120). Any other
 * Gemini image id (a future release) is metered on the dearest row below.
 * Source: ai.google.dev/gemini-api/docs/pricing, 2026-10-31 and 2026-12-24 (Nano Banana 2.1
 * 1K $0.0336, 2K $0.0504, 4K $0.113; NB2 Lite 1K about $0.0336).
 */
export const GEMINI_IMAGE_PRICED_MODELS: readonly string[] = [
  'gemini-2.5-flash-image',
  'gemini-3.1-flash-image-preview',
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-lite-image',
  'gemini-3-pro-image-preview',
  'gemini-3-pro-image',
  'gemini-nano-banana-2.1',
  'nano-banana-pro-preview',
];

/** The dearest seeded Gemini image row: what an unseeded Gemini image id is metered on. */
export const GEMINI_IMAGE_WORST_CASE_MODEL = 'gemini-3-pro-image-preview';

/**
 * The OpenAI image models of the 2.6 generation that are priced PER IMAGE at their own row
 * (routing seed v22): `gpt-image-2.6-flare` (fast) and `gpt-image-2.6-sunburst` (detail and
 * edit). The bare key is the `high` quality price and `<model>@low` the `low` one; the
 * quality sent is `resolveOpenAiImageQuality`, so the row follows the call. `medium` has no
 * price in the vendor's table (developers.openai.com/api/docs/models/gpt-image-2.6-sunburst,
 * read 2026-12-24), so it is never sent: it becomes `high`.
 */
export const OPENAI_GPT_IMAGE_26_MODELS: readonly string[] = [
  'gpt-image-2.6-flare',
  'gpt-image-2.6-sunburst',
];

/** The quality the cheap row is priced at, and the word that asks for it. */
export const OPENAI_GPT_IMAGE_LOW_QUALITY = 'low';
