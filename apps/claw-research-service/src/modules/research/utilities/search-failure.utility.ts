import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { SearchProviderRunStatus } from '../../../common/enums/search-provider-run-status.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import {
  SEARCH_FAILED_WARNING,
  SEARCH_TIMED_OUT_WARNING,
} from '../constants/search-failure.constants';

/**
 * Whether a search step ended because EVERY provider it asked failed or timed out
 * (`SearchExecutionService.failAllProviders`). A plan refusal, a bad request or a bug is not that:
 * those still end the run. The providers were each asked once; nothing here asks again (ADR-210).
 */
export function isTotalSearchFailure(error: unknown): error is BusinessException {
  return error instanceof BusinessException && error.code === ResearchErrorCode.SEARCH_FAILED;
}

/** The run-level warning for a total search failure: fixed text, never the error's own message. */
export function searchFailureWarning(failure: BusinessException): string {
  const providers = failure.details?.['providers'];
  const timedOut =
    Array.isArray(providers) &&
    providers.some(
      (provider: unknown) =>
        typeof provider === 'object' &&
        provider !== null &&
        (provider as { status?: unknown }).status === SearchProviderRunStatus.TIMEOUT,
    );
  return timedOut ? SEARCH_TIMED_OUT_WARNING : SEARCH_FAILED_WARNING;
}
