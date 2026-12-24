import { type ImageEditCapability } from './image-edit-capability.types';

/**
 * The image providers' edit capabilities, in the order an EDIT prefers them
 * (pack §10/§81). Selection is capability-driven: routing, chat-service and
 * image-service read this table instead of `provider === ...` checks.
 *
 * - IMAGE_GEMINI — reference pictures inline in `:generateContent`, up to 14 (Google's
 *   image page, 2026-12-24). Live. `gemini-2.5-flash-image` is not the edit model any
 *   more: it shuts down 2027-03-15.
 * - IMAGE_OPENAI — `POST /v1/images/edits` (gpt-image family) with an optional
 *   PNG alpha mask; one source picture in the adapter. The 2.6 ids are `-flare` (fast)
 *   and `-sunburst` (detail and edit); `gpt-image-1` closed 2026-10-23.
 * - IMAGE_GROK — `POST /v1/images/edits`, JSON, one source picture (the adapter sends
 *   one although xAI takes up to five: the multi-picture field is not verified). An edit
 *   always runs on the plain `grok-imagine-image` model, which has no `quality` field.
 * - IMAGE_LOCAL — SD WebUI img2img (`init_images`); last resort, after every cloud provider.
 * - IMAGE_LOCAL_COMFYUI — text-to-image only: the sd15-minimal ComfyUI workflow takes no
 *   input image.
 */
export const IMAGE_EDIT_CAPABILITIES: readonly ImageEditCapability[] = [
  {
    provider: 'IMAGE_GEMINI',
    reference: true,
    mask: false,
    maxReferences: 14,
    editModel: 'gemini-nano-banana-2.1',
  },
  {
    provider: 'IMAGE_OPENAI',
    reference: true,
    mask: true,
    maxReferences: 1,
    editModel: 'gpt-image-2.6-flare',
    editModelPattern: /^gpt-image-2\.[56]-/iu,
  },
  {
    provider: 'IMAGE_GROK',
    reference: true,
    mask: false,
    maxReferences: 1,
    editModel: 'grok-imagine-image',
    editModelPattern: /^grok-imagine-image$/iu,
  },
  {
    provider: 'IMAGE_LOCAL',
    reference: true,
    mask: false,
    maxReferences: 1,
    editModel: 'sdxl-turbo',
  },
  {
    provider: 'IMAGE_LOCAL_COMFYUI',
    reference: false,
    mask: false,
    maxReferences: 0,
    editModel: 'sd_v1-5',
  },
];
