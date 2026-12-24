/**
 * `POST https://api.x.ai/v1/images/generations` request, as documented at
 * https://docs.x.ai/docs/guides/image-generations and verified live on
 * 2026-09-23 against grok-imagine-image, grok-imagine-image-2.0 and
 * grok-imagine-image-quality.
 *
 * `size` and `style` are OpenAI parameters xAI does not document, so they are
 * never sent. Size goes as `aspect_ratio` and `resolution`; `quality` exists only
 * on `grok-imagine-image-2.0` (docs.grok.com images/generation, 2026-12-24).
 */
export type XaiImageRequest = {
  model: string;
  prompt: string;
  n: number;
  response_format: 'b64_json';
  aspect_ratio?: string;
  resolution?: string;
  quality?: string;
};

/**
 * `POST /v1/images/edits`: JSON, never multipart. `image` is `{ type: 'image_url',
 * url }`; the url is a public link or a base64 data URI. The REST body for a data
 * URI is not verified (the vendor page shows only the link form).
 */
export type XaiImageEditRequest = {
  model: string;
  prompt: string;
  image: { type: 'image_url'; url: string };
  aspect_ratio?: string;
};

export type XaiImageData = {
  b64_json?: string;
  url?: string;
  mime_type?: string;
  revised_prompt?: string;
};

/**
 * The live response: `{ data: [{ b64_json, mime_type: "image/jpeg" }],
 * usage: { cost_in_usd_ticks } }`. The usage block is a price, not tokens.
 */
export type XaiImageResponse = {
  data?: XaiImageData[];
  usage?: { cost_in_usd_ticks?: number };
};
