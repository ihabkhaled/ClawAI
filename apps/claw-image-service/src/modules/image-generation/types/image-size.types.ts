export type GeminiImageConfig = {
  aspectRatio?: string;
  imageSize?: string;
};

export type GrokImageSizeOptions = {
  aspect_ratio?: string;
  resolution?: string;
};

export type ImageSizeInput = {
  width?: number;
  height?: number;
};

/** One picture sent along with the prompt. */
export type ImageReferenceInput = {
  base64: string;
  mimeType: string;
};

/** `reproduce` draws a new picture like the reference; `edit` changes it and keeps the rest. */
export type GeminiImageIntent = 'reproduce' | 'edit';

export type GeminiImageOptions = ImageSizeInput & {
  references?: readonly ImageReferenceInput[];
  intent?: GeminiImageIntent;
};

export type XaiImageOptions = ImageSizeInput & {
  quality?: string;
};

export type XaiImageEditInput = ImageSizeInput & {
  baseUrl: string;
  apiKey: string;
  prompt: string;
  model: string;
  references: readonly ImageReferenceInput[];
};
