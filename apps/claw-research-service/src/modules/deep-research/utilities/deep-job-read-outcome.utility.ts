import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { isAllowanceRefusal } from '../../../common/utilities/research-allowance.utility';
import { contentHashOf } from '../../../common/utilities/content-hash.utility';
import { FetchStrategyKind, ResearchReadRoute } from '../../../generated/prisma';
import {
  DEEP_JOB_BLOCKED_FAILURES,
  DEEP_JOB_TRANSIENT_FAILURES,
  DEEP_JOB_VENDOR_STRATEGIES,
  HTTP_CLIENT_ERROR_MIN,
  HTTP_SERVER_ERROR_MIN,
} from '../constants/deep-discovery.constants';
import { DEEP_JOB_SNIPPET_MAX_CHARS } from '../constants/deep-research.constants';
import { DeepJobReadFailure } from '../enums/deep-job-read-failure.enum';
import type { FetchResult } from '../../fetch/types/fetch.types';
import type {
  DeepJobReadOutcome,
  DeepJobReadPageResult,
  PageTurns,
} from '../types/deep-discovery.types';

const HTTP_STATUS = /\bHTTP (\d{3})\b/u;
/** 408 and 429 are 4xx answers that say "try again", unlike 404 or 403. */
const RETRYABLE_CLIENT_STATUSES: ReadonlySet<number> = new Set([408, 425, 429]);

const BLOCKED_CODES: ReadonlySet<string> = new Set([
  ResearchErrorCode.DOMAIN_BLOCKED,
  ResearchErrorCode.DOMAIN_NOT_ALLOWED,
  ResearchErrorCode.UNSAFE_URL,
  ResearchErrorCode.FETCH_URL_BLOCKED,
]);

function httpFailureOf(raw: string): DeepJobReadFailure {
  const status = Number.parseInt(HTTP_STATUS.exec(raw)?.[1] ?? '', 10);
  if (Number.isNaN(status)) {
    return DeepJobReadFailure.OTHER;
  }
  const passing = status >= HTTP_SERVER_ERROR_MIN || RETRYABLE_CLIENT_STATUSES.has(status);
  if (passing) {
    return DeepJobReadFailure.HTTP_ERROR;
  }
  return status >= HTTP_CLIENT_ERROR_MIN
    ? DeepJobReadFailure.NOT_READABLE
    : DeepJobReadFailure.OTHER;
}

/**
 * Why a read threw, as one fixed label. Only the label is stored: never the error text, a URL or page content.
 * A robots refusal and a domain-policy refusal were never attempted (`isBlocked`).
 */
export function readFailureOf(error: unknown): DeepJobReadFailure {
  if (isAllowanceRefusal(error)) {
    return DeepJobReadFailure.ALLOWANCE;
  }
  if (error instanceof BusinessException) {
    if (error.code === ResearchErrorCode.FETCH_ROBOTS_DISALLOWED) {
      return DeepJobReadFailure.ROBOTS;
    }
    if (BLOCKED_CODES.has(error.code)) {
      return DeepJobReadFailure.DOMAIN_BLOCKED;
    }
    if (error.code === ResearchErrorCode.FETCH_TIMEOUT) {
      return DeepJobReadFailure.TIMEOUT;
    }
    if (error.code === ResearchErrorCode.FETCH_HOST_BUSY) {
      return DeepJobReadFailure.HTTP_ERROR;
    }
  }
  const raw = describeErrorForLog(error);
  return /timed? ?out|timeout|aborted/iu.test(raw)
    ? DeepJobReadFailure.TIMEOUT
    : httpFailureOf(raw);
}

export const isBlockedFailure = (failure: DeepJobReadFailure): boolean =>
  DEEP_JOB_BLOCKED_FAILURES.has(failure);

export const isTransientFailure = (failure: DeepJobReadFailure): boolean =>
  DEEP_JOB_TRANSIENT_FAILURES.has(failure);

/** How the text was reached, from the strategy that served it (a cache hit has none: it was read live earlier). */
export function readRouteOf(
  result: Pick<FetchResult, 'servedBy' | 'archivedAt'>,
): ResearchReadRoute {
  if (result.archivedAt !== undefined && result.archivedAt !== null) {
    return ResearchReadRoute.ARCHIVE;
  }
  const kind = result.servedBy;
  if (kind === FetchStrategyKind.ARCHIVE_SNAPSHOT) {
    return ResearchReadRoute.ARCHIVE;
  }
  if (kind === FetchStrategyKind.OFFICIAL_API) {
    return ResearchReadRoute.API;
  }
  return kind !== undefined && DEEP_JOB_VENDOR_STRATEGIES.has(kind)
    ? ResearchReadRoute.VENDOR
    : ResearchReadRoute.LIVE;
}

/**
 * A fetched page as the job keeps it: an excerpt, its hash and its route. Null when only a shell came back (the
 * page was not read). The full text is never kept past this call.
 */
/**
 * Which pages of a wave actually got their turn. No fetch starts after the pages phase ended or was stopped (the
 * owner cancelled or finished the job, or another worker has it): a page never started
 * stays unread however long it waited behind other reads. One already being fetched is left to finish (the batch waits
 * up to `DEEP_PAGES_FINISH_FACTOR` phases), so a page is not cut off for having got its turn late.
 */
export function pageTurns(phaseMs: number): PageTurns {
  const deadlineAt = Date.now() + phaseMs;
  const started = new Set<string>();
  let stopped = false;
  const over = (): boolean => stopped || Date.now() >= deadlineAt;
  const stop = (): void => {
    stopped = true;
  };
  const begin = (id: string): void => {
    if (over()) {
      throw new Error('pages phase is over: no fetch may start');
    }
    started.add(id);
  };
  return { started, over, stop, begin };
}

/**
 * What each page of a wave ended as. A page refused before any fetch (the money cap) is an answer; a page that never
 * started was never tried (DEFERRED); one that started and did not answer in time is a TIMEOUT.
 */
export function wavePageOutcomes(
  wave: ReadonlyArray<{ id: string }>,
  batch: ReadonlyArray<{ status: string; value?: DeepJobReadOutcome }>,
  started: ReadonlySet<string>,
): DeepJobReadOutcome[] {
  return wave.map(({ id }, index): DeepJobReadOutcome => {
    const settled = batch.at(index);
    const value = settled?.status === 'OK' ? settled.value : undefined;
    if (value !== undefined && (started.has(id) || value.kind === 'BLOCKED')) {
      return value;
    }
    return started.has(id)
      ? { kind: 'FAILED', id, failure: DeepJobReadFailure.TIMEOUT, attempts: 1 }
      : { kind: 'DEFERRED', id };
  });
}

export function readResultOf(result: FetchResult): DeepJobReadPageResult | null {
  const excerpt = result.content.slice(0, DEEP_JOB_SNIPPET_MAX_CHARS);
  if (result.thinContent === true || excerpt.trim().length === 0) {
    return null;
  }
  return {
    title: result.title,
    excerpt,
    contentHash: contentHashOf(result.content),
    route: readRouteOf(result),
  };
}
