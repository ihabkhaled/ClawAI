import type {
  HighlightAdminSourceFetchUpdateRequest,
  HighlightAdminSourceFetchView,
} from '@claw/shared-types';

import {
  HIGHLIGHT_SOURCE_FETCH_BOUNDS,
  HIGHLIGHT_SOURCE_FETCH_PLACEHOLDER_QUALITY,
} from '@/constants/highlight-source-fetch.constants';
import type {
  HighlightSourceFetchForm,
  HighlightSourceFetchNumberKey,
  HighlightSourceFetchProblem,
  HighlightSourceFetchProblems,
} from '@/types/highlight-source-fetch.types';

const WHOLE_NUMBER = /^\d+$/;

/** The form a stored view starts from. */
export function highlightSourceFetchForm(
  view: HighlightAdminSourceFetchView | null,
): HighlightSourceFetchForm {
  return {
    enabled: view?.enabled ?? false,
    quality: view?.quality ?? HIGHLIGHT_SOURCE_FETCH_PLACEHOLDER_QUALITY,
    maxAttemptsPerJob: view === null ? '' : String(view.maxAttemptsPerJob),
    maxCallsPerDay: view === null ? '' : String(view.maxCallsPerDay),
    requestTimeoutSeconds: view === null ? '' : String(view.requestTimeoutSeconds),
  };
}

function numberProblem(
  key: HighlightSourceFetchNumberKey,
  text: string,
): HighlightSourceFetchProblem | null {
  const { min, max } = HIGHLIGHT_SOURCE_FETCH_BOUNDS[key];
  const value = text.trim();
  if (WHOLE_NUMBER.test(value)) {
    const parsed = Number(value);
    if (parsed >= min && parsed <= max) {
      return null;
    }
  }
  return {
    messageKey: 'highlights.admin.outOfRange',
    params: { min: String(min), max: String(max) },
  };
}

/** Why the server would refuse a number, found while the admin types. The server stays the authority. */
export function highlightSourceFetchProblems(
  form: HighlightSourceFetchForm,
): HighlightSourceFetchProblems {
  return {
    maxAttemptsPerJob: numberProblem('maxAttemptsPerJob', form.maxAttemptsPerJob),
    maxCallsPerDay: numberProblem('maxCallsPerDay', form.maxCallsPerDay),
    requestTimeoutSeconds: numberProblem('requestTimeoutSeconds', form.requestTimeoutSeconds),
  };
}

export function hasHighlightSourceFetchProblem(problems: HighlightSourceFetchProblems): boolean {
  return Object.values(problems).some((problem) => problem !== null);
}

/** The quality the pipeline uses: never above the policy's highest source height. */
export function highlightSourceFetchQualityInForce(
  quality: number,
  maxSourceHeight: number | null,
): number {
  return maxSourceHeight === null ? quality : Math.min(quality, maxSourceHeight);
}

/**
 * The save request. A new token is sent only when one was typed, and removal never travels with a
 * token; with neither, the stored token is kept.
 */
export function highlightSourceFetchRequest(
  form: HighlightSourceFetchForm,
  apiToken: string,
  isRemovingToken: boolean,
): HighlightAdminSourceFetchUpdateRequest {
  const token = apiToken.trim();
  let tokenPart: Pick<HighlightAdminSourceFetchUpdateRequest, 'apiToken' | 'clearToken'> = {};
  if (isRemovingToken) {
    tokenPart = { clearToken: true };
  } else if (token.length > 0) {
    tokenPart = { apiToken: token };
  }
  return {
    enabled: form.enabled,
    quality: form.quality,
    maxAttemptsPerJob: Number(form.maxAttemptsPerJob.trim()),
    maxCallsPerDay: Number(form.maxCallsPerDay.trim()),
    requestTimeoutSeconds: Number(form.requestTimeoutSeconds.trim()),
    ...tokenPart,
  };
}
