// Video generation providers (ADR-137). Each borrows the credentials of the chat
// connector of the same vendor, exactly like the IMAGE_* providers do.
export const VIDEO_PROVIDER_GEMINI = 'VIDEO_GEMINI';
export const VIDEO_PROVIDER_GROK = 'VIDEO_GROK';
/** OpenRouter video models through the OpenRouter chat connector. Off until `media.openrouterVideo.enabled` is on. */
export const VIDEO_PROVIDER_OPENROUTER = 'VIDEO_OPENROUTER';

/**
 * The chat connector whose credentials each video provider borrows. Anything
 * absent here is refused as unsupported: there is no local video provider, so
 * every video generation is paid and goes through the meter.
 *
 * OpenAI is deliberately absent: it shut the Sora 2 models and the Videos API
 * down on 2026-09-24 with no replacement.
 */
export const VIDEO_PROVIDER_CONNECTORS: ReadonlyMap<string, string> = new Map([
  [VIDEO_PROVIDER_GEMINI, 'GEMINI'],
  [VIDEO_PROVIDER_GROK, 'GROK'],
  [VIDEO_PROVIDER_OPENROUTER, 'OPENROUTER'],
]);

// The film models AUTO tries first (PLAN-V2 section 2.2, "Normal": Grok Lite, then Omni 1.2;
// the owner's first decision: filmed video, Grok first). Prices are the routing seed rows
// `grok-imagine-video-1.5-lite@<height>p` and `gemini-omni-1.2-flash@<height>p`.
// Veo 3.1 was shut down by Google on 2026-10-22.
export const VIDEO_MODEL_GEMINI_AUTO = 'gemini-omni-1.2-flash';
export const VIDEO_MODEL_GROK_AUTO = 'grok-imagine-video-1.5-lite';

/** The order AUTO tries providers in; a failure falls through to the next one. */
export const VIDEO_FALLBACK_CHAIN: ReadonlyArray<{ provider: string; model: string }> = [
  { provider: VIDEO_PROVIDER_GROK, model: VIDEO_MODEL_GROK_AUTO },
  { provider: VIDEO_PROVIDER_GEMINI, model: VIDEO_MODEL_GEMINI_AUTO },
];

/**
 * The Gemini video models tried, in order, when the one asked for is refused for a reason
 * specific to that model (retired, or "not supported by this model"). Cheapest
 * first, so a fallback never costs more than the clip the user was already
 * willing to pay for. Credit exhaustion is account-wide and never walks this list.
 */
export const VEO_MODEL_FALLBACK_CHAIN: readonly string[] = ['gemini-omni-1.2-flash'];
