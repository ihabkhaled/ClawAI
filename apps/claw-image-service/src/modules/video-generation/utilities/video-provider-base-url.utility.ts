import { VIDEO_PROVIDER_GEMINI, VIDEO_PROVIDER_OPENROUTER } from '../../../common/constants';
import { OPENROUTER_VIDEO_DEFAULT_BASE_URL } from '../constants/openrouter-video.constants';
import {
  GEMINI_DEFAULT_BASE_URL,
  XAI_DEFAULT_BASE_URL,
} from '../constants/video-generation.constants';

/** The vendor's own address, used when the connector row names none. */
export function defaultVideoBaseUrl(provider: string): string {
  if (provider === VIDEO_PROVIDER_GEMINI) {
    return GEMINI_DEFAULT_BASE_URL;
  }
  return provider === VIDEO_PROVIDER_OPENROUTER
    ? OPENROUTER_VIDEO_DEFAULT_BASE_URL
    : XAI_DEFAULT_BASE_URL;
}
