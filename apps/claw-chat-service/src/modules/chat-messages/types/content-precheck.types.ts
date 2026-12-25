import type { ContentPrecheckSurface } from '../enums/content-precheck-surface.enum';

/** A user's own request, asked of the content gate before anything paid is made of it. */
export interface ContentPrecheckRequest {
  userId: string;
  surface: ContentPrecheckSurface;
  texts: readonly string[];
  pictures?: ReadonlyArray<{ base64: string; mimeType: string }>;
}
