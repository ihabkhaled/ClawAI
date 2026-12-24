// Gemini models that support image generation via generateContent + IMAGE modality.
// `gemini-2.5-flash-image` is left out: it shuts down 2027-03-15.
export const IMAGE_CAPABLE_MODELS = [
  'gemini-nano-banana-2.1',
  'gemini-3.1-flash-lite-image',
] as const;

/**
 * Prefix Google's ListModels puts on every id (`models/gemini-3-pro-image`).
 *
 * The connector catalog stores ids WITH it, the image adapter builds
 * `/models/<id>:generateContent` itself, so a catalog id passed straight
 * through would request `/models/models/…` and 404.
 */
export const GEMINI_MODEL_RESOURCE_PREFIX = 'models/';

/**
 * Header Google documents for API-key auth.
 *
 * The key used to travel as `?key=` in the URL, and the shared HTTP client logs
 * every request URL — so the Gemini API key was written to the image-service
 * log in plain text on every generation. A header is never logged.
 */
export const GEMINI_API_KEY_HEADER = 'x-goog-api-key';

/** A Gemini image takes 5–30 s; the ceiling covers a slow pro-image call. */
export const GEMINI_IMAGE_TIMEOUT_MS = 120_000;

/** Suffix the connector's OpenAI-compatible base URL carries and the native API does not. */
export const GEMINI_OPENAI_COMPAT_SUFFIX = '/openai';

export const GEMINI_DEFAULT_IMAGE_MIME_TYPE = 'image/png';

export const GEMINI_REPRODUCE_INSTRUCTION =
  'Look at the reference image above carefully. Generate a NEW image that closely reproduces the same visual appearance — matching the subject, composition, colors, lighting, style, textures, and mood as closely as possible.\n\nDetailed instructions:\n';

export const GEMINI_REPRODUCE_SYSTEM_INSTRUCTION =
  'You are an image generation model. When a reference image is provided, your primary goal is to generate a new image that visually matches the reference as closely as possible. Preserve the same art style, color palette, composition, lighting, and subject matter. Only deviate from the reference where the user explicitly requests changes.';

export const GEMINI_EDIT_INSTRUCTION =
  'Edit the image or images above as instructed. Change only what the instructions ask for and keep everything else exactly as it is.\n\nInstructions:\n';

export const GEMINI_EDIT_SYSTEM_INSTRUCTION =
  'You are an image editing model. Apply only the change the user asks for to the supplied picture or pictures. Keep every other part unchanged: the people, objects, text, colors, lighting and framing.';
