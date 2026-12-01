import {
  USER_MEDIA_MAX_URLS,
  USER_MEDIA_PATH_PATTERN,
} from '../constants/user-media-url.constants';
import { detectPromptUrls } from './prompt-url.utility';

/**
 * The direct audio or video file links in the USER's own message (ADR-251). research-service
 * transcribes only links listed here, so pass the text the user typed, never a planner's, a
 * model's or a page's. research-service still decides whether a link may be downloaded at all.
 */
export function userTypedMediaUrls(userMessage: string): string[] {
  return detectPromptUrls(userMessage)
    .filter((url) => URL.canParse(url) && USER_MEDIA_PATH_PATTERN.test(new URL(url).pathname))
    .slice(0, USER_MEDIA_MAX_URLS);
}
