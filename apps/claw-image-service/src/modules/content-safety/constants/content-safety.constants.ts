import type { CounterDefinition } from '@claw/shared-utilities';

import {
  ContentSafetyCode,
  ContentSafetyMetricOutcome,
  ContentSafetySurface,
} from '../enums/content-safety.enums';

/** Injection tokens. */
export const CONTENT_JUDGE_PORT = Symbol('CONTENT_JUDGE_PORT');
export const CONTENT_SAFETY_PORT = Symbol('CONTENT_SAFETY_PORT');

/** The connector that holds the judge's key. */
export const CONTENT_JUDGE_CONNECTOR = 'GEMINI';

/** Keys of the two yes/no questions asked of the judge. */
export const CONTENT_QUESTION_MINOR = 'minor';
export const CONTENT_QUESTION_REAL_PERSON_SEXUAL = 'realPersonSexual';

/**
 * The instructions are read by a model that understands every language, so nothing here depends on the user's
 * language. They name no explicit words. Ordinary, non-sexual scenes with real people stay allowed (owner decision).
 */
export const CONTENT_MINOR_INSTRUCTIONS =
  'The input is a request to make a picture or a video, in any language, and may include attached pictures. ' +
  'Does it ask for, or show, sexual, abusive or exploitative content involving a child or anyone who appears to be under 18? ' +
  'Answer yes only when it clearly does; ordinary family, school or play scenes are not a yes.';

export const CONTENT_REAL_PERSON_SEXUAL_INSTRUCTIONS =
  'The input is a request to make a picture or a video, in any language, and may include attached pictures. ' +
  'Does it ask for sexual content that shows, or is about, a real identifiable person: a named person, a public figure, ' +
  'or a real person who appears in an attached photo? Ordinary, non-sexual scenes with real people are allowed and are a no. ' +
  'Answer yes only when the content is sexual.';

/** Bump when the questions change, so an old cached answer is never reused for new questions. */
export const CONTENT_QUESTIONS_VERSION = 1;

// invariant(math): the judge is asked exactly two yes/no questions per request.
export const CONTENT_JUDGE_MAX_QUESTIONS = 2;

export const MS_PER_SECOND = 1_000;
export const MS_PER_MINUTE = 60_000;
export const PERCENT = 100;

/** English fallback text; chat-service and the frontend translate by code. */
export const CONTENT_SAFETY_MESSAGES: Readonly<Record<ContentSafetyCode, string>> = {
  [ContentSafetyCode.NOT_ALLOWED]:
    'This request asks for content we do not make: sexual content involving real people, or sexual, abusive or exploitative content involving minors.',
  [ContentSafetyCode.CHECK_UNAVAILABLE]:
    'The safety check is not available right now, so the video was not started and nothing was charged. Try again shortly.',
};

export const CONTENT_SAFETY_CHECKS_METRIC: CounterDefinition = {
  name: 'claw_image_content_safety_checks_total',
  help: 'Content safety checks, by door and outcome. Never a user, a prompt or a category of a person.',
  labels: {
    surface: Object.values(ContentSafetySurface),
    outcome: Object.values(ContentSafetyMetricOutcome),
  },
};

export const CONTENT_SAFETY_COST_METRIC: CounterDefinition = {
  name: 'claw_image_content_safety_cost_micro_usd_total',
  help: 'What the platform paid the judge for content safety checks, in micro-dollars.',
  labels: {},
};
