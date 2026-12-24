import { trimTrailingSlashes } from '../../../common/utilities/trailing-slash.utility';
import { OPENROUTER_VIDEO_BUDGET_REASONS } from '../constants/openrouter-video.constants';
import type { OpenrouterVideoStartBody } from '../types/openrouter-video.types';
import type { VideoProviderConfig, VideoStartRequest } from '../types/video-generation.types';

export function openrouterVideoBase(config: VideoProviderConfig): string {
  return trimTrailingSlashes(config.baseUrl);
}

export function openrouterVideoAuthHeaders(config: VideoProviderConfig): Record<string, string> {
  return { Authorization: `Bearer ${config.apiKey}` };
}

/** The start body. The model id is the vendor's own (`author/slug`), checked by the caller against the priced list. */
export function openrouterVideoStartBody(
  request: VideoStartRequest,
  resolution: string,
): OpenrouterVideoStartBody {
  return {
    model: request.model,
    prompt: request.prompt,
    duration: request.durationSeconds,
    aspect_ratio: request.aspectRatio,
    resolution,
    ...(request.sourceImage === undefined
      ? {}
      : {
          frame_images: [
            {
              type: 'image_url',
              image_url: {
                url: `data:${request.sourceImage.mimeType};base64,${request.sourceImage.base64}`,
              },
              frame_type: 'first_frame',
            },
          ],
        }),
  };
}

/** True when a 402 body says the in-flight budget, not the balance, is the limit. */
export function isOpenrouterBudgetRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('response' in error)) {
    return false;
  }
  const response = (error as { response?: { status?: number; data?: unknown } }).response;
  if (response?.status !== 402) {
    return false;
  }
  const data = response.data as { error?: { metadata?: { reason?: unknown } } } | undefined;
  const reason = data?.error?.metadata?.reason;
  return typeof reason === 'string' && OPENROUTER_VIDEO_BUDGET_REASONS.includes(reason);
}

/** Accepts only the job's own content link on the connector's host; anything else is refused. */
export function isOpenrouterContentUrl(url: string, base: string): boolean {
  try {
    const target = new URL(url);
    const home = new URL(base);
    return (
      target.protocol === 'https:' &&
      target.host === home.host &&
      target.username === '' &&
      target.password === '' &&
      /^\/api\/v1\/videos\/[\w-]+\/content$/u.test(target.pathname)
    );
  } catch {
    return false;
  }
}
