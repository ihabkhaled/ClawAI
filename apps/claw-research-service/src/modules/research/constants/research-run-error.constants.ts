import { ResearchRunErrorCode } from '../enums/research-run-error-code.enum';

/**
 * Reading a run's already-safe `errorMessage` (see `toSafeRunView`) as a code. The sentences are the fixed ones
 * `common/constants/failure-sentence.constants.ts` and `stored-failure-text.constants.ts` produce, so these rules
 * match fixed text, never a provider's own words. The first match wins; nothing matching is `UNKNOWN`.
 */
export const RESEARCH_RUN_ERROR_RULES: ReadonlyArray<readonly [RegExp, ResearchRunErrorCode]> = [
  [/allowance of your plan|PLAN_FEATURE_DISABLED/u, ResearchRunErrorCode.PLAN_ALLOWANCE],
  [/^Provider .{1,200}? (?:failed|skipped): /u, ResearchRunErrorCode.PROVIDER_FAILED],
  [/^The web search /u, ResearchRunErrorCode.SEARCH_FAILED],
  [/^The server answered HTTP \d{3}/u, ResearchRunErrorCode.HTTP_ERROR],
  [/human check/u, ResearchRunErrorCode.HUMAN_CHECK],
  [/robots/iu, ResearchRunErrorCode.BLOCKED_BY_ROBOTS],
  [/not allowed|not a valid/u, ResearchRunErrorCode.ADDRESS_NOT_ALLOWED],
  [/too large/u, ResearchRunErrorCode.TOO_LARGE],
  [/did not answer in time|time limit|TIMEOUT/u, ResearchRunErrorCode.TIMEOUT],
  [/could not be reached|ROBOTS_UNREACHABLE/u, ResearchRunErrorCode.UNREACHABLE],
];

/** The i18n key a client translates for a code. Keys only: no text is returned for them. */
export const RESEARCH_RUN_ERROR_MESSAGE_KEY_PREFIX = 'research.runError.';
