import { USER_LINK_MAX_URL_CHARS, USER_LINK_MAX_URLS } from '../constants/user-link-url.constants';
import { detectPromptUrls } from './prompt-url.utility';

/**
 * The links in the USER's own message. research-service reads exactly these even when the site's
 * robots.txt disallows bots (under a per-site speed limit), so pass the text the user typed, never
 * a planner's, a model's or a page's.
 */
export function userTypedLinkUrls(userMessage: string): string[] {
  return detectPromptUrls(userMessage)
    .filter((url) => URL.canParse(url) && url.length <= USER_LINK_MAX_URL_CHARS)
    .slice(0, USER_LINK_MAX_URLS);
}
