export const IMAGE_PROVIDER_OPENAI = 'IMAGE_OPENAI';
export const IMAGE_PROVIDER_GEMINI = 'IMAGE_GEMINI';
export const IMAGE_PROVIDER_LOCAL = 'IMAGE_LOCAL';
export const IMAGE_PROVIDER_LOCAL_COMFYUI = 'IMAGE_LOCAL_COMFYUI';
// xAI Grok Imagine. Borrows the GROK chat connector's key, like the two above
// borrow OPENAI's and GEMINI's.
export const IMAGE_PROVIDER_GROK = 'IMAGE_GROK';

/**
 * The chat connector whose credentials each cloud image provider borrows.
 *
 * Also the list of CLOUD image providers: anything absent here and absent from
 * `IMAGE_LOCAL_PROVIDERS` is refused as unsupported.
 */
export const IMAGE_PROVIDER_CONNECTORS: ReadonlyMap<string, string> = new Map([
  [IMAGE_PROVIDER_OPENAI, 'OPENAI'],
  [IMAGE_PROVIDER_GEMINI, 'GEMINI'],
  [IMAGE_PROVIDER_GROK, 'GROK'],
]);

// OpenAI's current fast image model. NOT dall-e-3 (retired) and NOT gpt-image-1
// (closed 2026-10-23): a key answers "model does not exist" for both, which
// made the OpenAI rung of the fallback chain fail.
export const IMAGE_MODEL_OPENAI = 'gpt-image-2.6-flare';
// Gemini's default image model (Nano Banana 2.1). `gemini-2.5-flash-image`
// shuts down 2027-03-15.
export const IMAGE_MODEL_IMAGEN = 'gemini-nano-banana-2.1';
export const IMAGE_MODEL_SD_LOCAL = 'sdxl-turbo';
export const IMAGE_MODEL_COMFYUI_SD15 = 'sd_v1-5';

export const IMAGE_FALLBACK_CHAIN: Array<{ provider: string; model: string }> = [
  { provider: IMAGE_PROVIDER_GEMINI, model: IMAGE_MODEL_IMAGEN },
  { provider: IMAGE_PROVIDER_OPENAI, model: IMAGE_MODEL_OPENAI },
  { provider: IMAGE_PROVIDER_LOCAL, model: IMAGE_MODEL_SD_LOCAL },
  { provider: IMAGE_PROVIDER_LOCAL_COMFYUI, model: IMAGE_MODEL_COMFYUI_SD15 },
];

/**
 * Image providers that run on hardware the operator already owns, so a
 * generation costs no marginal money and is never metered.
 *
 * Kept as a set rather than "everything that is not OpenAI/Gemini" so that
 * adding a new CLOUD provider fails closed: an unlisted provider is treated as
 * paid and goes through the meter, which is the safe direction to be wrong in.
 */
export const IMAGE_LOCAL_PROVIDERS: readonly string[] = [
  IMAGE_PROVIDER_LOCAL,
  IMAGE_PROVIDER_LOCAL_COMFYUI,
];
