import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { trimTrailingSlashes } from '../../../common/utilities/trim-trailing-slashes.utility';
import {
  MENTAL_HEALTH_TERMS,
  PLATFORM_CHART_LINE,
  PLATFORM_IDENTITY_AGENT_LINES,
  PLATFORM_IDENTITY_LINES,
  PLATFORM_ORIGIN_LINE_PREFIX,
  SELF_INSPECT_PATTERNS,
} from '../constants/platform-identity.constants';

/**
 * The hidden self-awareness block for one request.
 *
 * The origin is read from configuration at request time, never written into the
 * text of the product, so a changed domain or address changes what every model
 * is told on the next message with no edit here.
 */
export function buildPlatformIdentityBlock(
  origin: string | undefined,
  surface?: ChatSurface,
  offerCharts = false,
): string {
  const lines = [...PLATFORM_IDENTITY_LINES];
  // A coding-agent turn is not in the web app: swap the two lines that say so.
  if (surface === ChatSurface.AGENT) lines.splice(3, 2, ...PLATFORM_IDENTITY_AGENT_LINES);
  if (origin !== undefined && origin.trim().length > 0) {
    lines.splice(3, 0, `${PLATFORM_ORIGIN_LINE_PREFIX}${trimTrailingSlashes(origin.trim())}`);
  }
  if (offerCharts) lines.push(PLATFORM_CHART_LINE);
  return lines.join('\n');
}

/** Guard clinical language only on turns where the user is discussing it. */
export function buildMentalHealthAccuracyNote(message: string): string | null {
  if (!MENTAL_HEALTH_TERMS.test(message)) return null;
  return [
    'MENTAL-HEALTH ACCURACY:',
    'Do not diagnose a person from a short anecdote or present a label as established fact.',
    'Describe observable behaviors, state uncertainty, distinguish metaphors for AI behavior from human clinical diagnoses, and avoid stereotypes.',
    'Recommend assessment by a qualified professional when the user asks for a diagnosis.',
  ].join(' ');
}

/** Whether the message asks about the app the user is in. */
export function asksAboutThisPlatform(message: string): boolean {
  return SELF_INSPECT_PATTERNS.some((pattern) => pattern.test(message));
}

/**
 * The intent to run a crawl of the platform's own site for, or null.
 *
 * "crawl <origin>" makes `classifyResearchWorkflow` pick a site crawl, and the
 * user's own words ride along so the crawl ranks the pages that answer them.
 */
export function buildSelfInspectIntent(message: string, origin: string): string | null {
  return !asksAboutThisPlatform(message) || origin.trim().length === 0
    ? null
    : `${message.trim()}\ncrawl ${trimTrailingSlashes(origin.trim())}`;
}
