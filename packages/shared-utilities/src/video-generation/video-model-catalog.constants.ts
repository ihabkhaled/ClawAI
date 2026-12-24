/**
 * Which connector model ids are video-OUTPUT models, and the model AUTO picks per `VIDEO_*`
 * provider. Google shut Veo 3.1 down on 2026-10-22; `gemini-omni-*` (Interactions API) is the
 * Gemini video model now, and `veo-*` stays recognised so an old pick still routes to video
 * and falls back to Omni. These are the only copies: the older maps in
 * `video-generation.constants.ts` were unused and are gone.
 */
export const VIDEO_OUTPUT_MODEL_PATTERNS_BY_CONNECTOR: ReadonlyMap<string, RegExp> = new Map([
  ['GEMINI', /^(models\/)?(?:veo|gemini-omni)-[\w.-]+$/iu],
  ['GROK', /^grok-imagine-video[\w.-]*$/iu],
]);

/**
 * The model AUTO uses per video provider: Grok Imagine Video 1.5 Lite first, then Google Omni 1.2
 * (owner decision 2026-12-24). The prices live only in the routing seed rows (per size, v22).
 */
export const VIDEO_AUTO_MODEL_BY_PROVIDER: ReadonlyMap<string, string> = new Map([
  ['VIDEO_GEMINI', 'gemini-omni-1.2-flash'],
  ['VIDEO_GROK', 'grok-imagine-video-1.5-lite'],
]);
