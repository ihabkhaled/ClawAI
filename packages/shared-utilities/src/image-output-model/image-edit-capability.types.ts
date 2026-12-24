/**
 * What one `IMAGE_*` provider can do with an attached image.
 *
 * `reference` — it really uses the attachment (Gemini inline image, OpenAI
 * `/images/edits`, xAI `/images/edits`, SD WebUI img2img). A provider without it would
 * silently turn an edit into an unrelated new picture.
 * `mask` — it accepts an alpha mask that limits WHERE the edit applies.
 * `maxReferences` — the most pictures one call carries (the adapter's own limit, not the
 * vendor's; the admin setting `media.image.referenceMax` can only lower it).
 * `editModel` — the model an edit runs on when the picked model of that
 * provider cannot edit (OpenAI dall-e-3 → gpt-image-2.6-flare).
 * `editModelPattern` — which of the provider's models can edit; absent = all.
 */
export type ImageEditCapability = {
  provider: string;
  reference: boolean;
  mask: boolean;
  maxReferences: number;
  editModel: string;
  editModelPattern?: RegExp;
};
