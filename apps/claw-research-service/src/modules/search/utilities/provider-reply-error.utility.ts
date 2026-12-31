import { z } from 'zod';

import {
  SEARCH_TOO_MANY_REQUESTS_STATUS,
  SERPAPI_NO_RESULTS_PATTERN,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import type { ProviderHealthResult } from '../types/search.types';
import { isOutOfCreditAnswer, outOfCreditError } from './provider-out-of-credit.utility';
import { readReplyBody, refusedReply, replyCarriesError } from './provider-reply.utility';

const serpApiErrorSchema = z.looseObject({
  error: z.string(),
  search_metadata: z
    .looseObject({ status: z.string().optional().catch(undefined) })
    .optional()
    .catch(undefined),
});

/**
 * The failure inside a SerpAPI 200 that gave no rows, or null when the search simply found nothing. SerpAPI writes
 * both in `error`: "Google hasn't returned any results for this query." beside a status of Success is an empty answer.
 */
export function serpApiReplyFailure(body: unknown): Error | null {
  if (!replyCarriesError(body)) {
    return null;
  }
  const reply = serpApiErrorSchema.safeParse(body);
  if (!reply.success) {
    return refusedReply('SerpApi');
  }
  const { error, search_metadata: metadata } = reply.data;
  // The words are SerpAPI's own 429 text, wherever it is written.
  if (isOutOfCreditAnswer(SearchProviderKind.SERPAPI, SEARCH_TOO_MANY_REQUESTS_STATUS, error)) {
    return outOfCreditError('SerpApi');
  }
  return metadata?.status === 'Success' || SERPAPI_NO_RESULTS_PATTERN.test(error)
    ? null
    : refusedReply('SerpApi');
}

/** The health of a provider that answered: a 200 whose body says the call failed is not healthy. */
export async function healthOfReply(
  provider: string,
  response: Response,
  startedAt: number,
  failureOf: (body: unknown) => Error | null = (body) =>
    replyCarriesError(body) ? refusedReply(provider) : null,
): Promise<ProviderHealthResult> {
  if (!response.ok) {
    return {
      healthy: false,
      latencyMs: Date.now() - startedAt,
      errorMessage: `HTTP ${String(response.status)}`,
    };
  }
  const failure = failureOf(await readReplyBody(response));
  const latencyMs = Date.now() - startedAt;
  return failure === null
    ? { healthy: true, latencyMs }
    : { healthy: false, latencyMs, errorMessage: failure.message };
}
