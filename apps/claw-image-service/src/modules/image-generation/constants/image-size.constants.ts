/**
 * Aspect ratios Gemini's `generationConfig.imageConfig.aspectRatio` accepts.
 * Source: aistudio.google.com/api-reference/generate-content, 2026-12-24.
 */
export const GEMINI_ASPECT_RATIOS: readonly string[] = [
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9',
  '1:4',
  '4:1',
  '1:8',
  '8:1',
];

/**
 * Aspect ratios xAI's `aspect_ratio` accepts (`auto` excluded: it is the default).
 * Source: docs.grok.com/developers/model-capabilities/images/generation, 2026-12-24.
 */
export const GROK_ASPECT_RATIOS: readonly string[] = [
  '1:1',
  '16:9',
  '9:16',
  '4:3',
  '3:4',
  '3:2',
  '2:3',
  '2:1',
  '1:2',
  '19.5:9',
  '9:19.5',
  '20:9',
  '9:20',
  '21:9',
  '5:2',
];

// invariant(provider-limit): both vendors answer a 1K picture when no size is sent, so a
// request up to this longest side adds no size field.
// invariant(provider-limit): the side every vendor draws when no size is sent
export const IMAGE_DEFAULT_MAX_SIDE = 1024;

// invariant(provider-limit): the longest side up to which Gemini's `2K` step is asked for.
export const GEMINI_2K_MAX_SIDE = 2048;

export const GEMINI_IMAGE_SIZE_2K = '2K';
export const GEMINI_IMAGE_SIZE_4K = '4K';
export const GROK_RESOLUTION_2K = '2k';

// invariant(provider-limit): `quality` exists only on this xAI image model.
export const GROK_QUALITY_MODELS: readonly string[] = ['grok-imagine-image-2.0'];

/**
 * Caller quality words to the one `quality` value xAI is asked for. xAI also takes `medium`,
 * but the vendor page gives no price for it apart from the per-image list price the seed row
 * carries, so `medium` is never sent: a word above `low` sends nothing and xAI draws at its
 * own default (`auto`, which is `low` for a new picture). Source: docs.grok.com
 * /developers/model-capabilities/images/generation, read 2026-12-24.
 */
export const GROK_QUALITY_BY_WORD: ReadonlyMap<string, string> = new Map([
  ['low', 'low'],
  ['standard', 'low'],
]);

/** What a reference without a stated type is sent as when its bytes are not recognised either. */
export const FALLBACK_REFERENCE_MIME = 'image/png';

// invariant(provider-limit): Gemini image models take at most 14 reference pictures.
export const GEMINI_MAX_REFERENCE_IMAGES = 14;

// invariant(provider-limit): xAI edits take at most 5 source pictures; this adapter sends one.
export const XAI_EDIT_MAX_SOURCE_IMAGES = 1;

// invariant(provider-limit): xAI is priced here for a 1K picture only. The price rows
// (`grok-imagine-image` $0.02, `grok-imagine-image-2.0` $0.04) are the vendor's per-image
// list price, and the vendor page gives no separate 2K price. So a Grok picture is never
// asked for above this longest side until a 2K price row exists. Source:
// docs.grok.com/developers/pricing and /models, read 2026-12-24.
// invariant(provider-limit): xAI publishes a price only up to this side
export const GROK_MAX_PRICED_SIDE = 1024;

// invariant(provider-limit): the three sizes OpenAI's gpt-image family is metered for (one price
// row covers all of them). A request is snapped to the nearest of these, so the size
// sent is always one the price row was written for.
export const OPENAI_IMAGE_SIZE_SQUARE = { width: 1024, height: 1024 } as const;
export const OPENAI_IMAGE_SIZE_LANDSCAPE = { width: 1536, height: 1024 } as const;
export const OPENAI_IMAGE_SIZE_PORTRAIT = { width: 1024, height: 1536 } as const;
