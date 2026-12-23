export type NormalizeImageInput = {
  filename: string;
  mimeType: string;
  buffer: Buffer;
};

export type NormalizedImageUpload = NormalizeImageInput & {
  /** True when the bytes were re-encoded; false when the input came back as it was. */
  converted: boolean;
};

/** How large a redrawn picture is: a box it fits inside, or a share of its own size. */
export type ImageSize = { width?: number; height?: number; scalePercent?: number };

export type PixelSize = { width: number; height: number };

/** What a converted picture may never exceed, from the `file.link.*` settings. */
export type ImageLimits = {
  maxSidePx: number;
  maxPixels: number;
  timeoutSeconds: number;
  /** Aborts when nobody waits for the image any more. */
  signal?: AbortSignal | undefined;
};
