import { SEARCH_PAYMENT_REQUIRED_STATUS } from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { GenericHttpFailure, GenericHttpSearchError } from '../errors/generic-http-search.error';
import { readReplyText } from './provider-reply.utility';

/** How one vendor says its account is empty: the statuses, and (when the status alone is not enough) a text of the body. */
type OutOfCreditRule = { statuses: readonly number[]; bodyPattern?: RegExp };

// invariant(vendor-contract): these are each vendor's documented answers, not tunables. Sources (read 2026-12-17):
// SerpAPI api-status-and-error-codes (429 "Your account has run out of searches."; plain 429 is the hourly throughput limit),
// Brave rate-limiting guide (429 with error.code QUOTA_LIMITED is the monthly quota, RATE_LIMITED is per second),
// Tavily (432 plan limit, 433 pay-as-you-go limit; 429 is only speed), Exa error codes (402 NO_MORE_CREDITS and the budget tags;
// 429 is only speed), Firecrawl (402 Payment required; 429 is only speed). Ollama documents no quota status for web search;
// 402 is the only candidate (third-party reports), 429 stays a rate limit that falls back to the free engines.
const OUT_OF_CREDIT_RULES: ReadonlyMap<SearchProviderKind, OutOfCreditRule> = new Map([
  [SearchProviderKind.SERPAPI, { statuses: [429], bodyPattern: /run out of searches/iu }],
  [SearchProviderKind.BRAVE, { statuses: [402, 429], bodyPattern: /QUOTA_LIMITED/u }],
  [SearchProviderKind.TAVILY, { statuses: [432, 433] }],
  [SearchProviderKind.EXA, { statuses: [402] }],
  [SearchProviderKind.FIRECRAWL, { statuses: [402] }],
  [SearchProviderKind.OLLAMA_WEB, { statuses: [402] }],
]);

/** True when the status (and, for the vendors that need it, the body text) is this vendor's own out-of-credit answer. */
export function isOutOfCreditAnswer(
  kind: SearchProviderKind,
  status: number,
  bodyText: string | null,
): boolean {
  const rule = OUT_OF_CREDIT_RULES.get(kind);
  if (rule?.statuses.includes(status) !== true) {
    return false;
  }
  if (rule.bodyPattern === undefined) {
    return true;
  }
  // Brave answers 402 plainly; only its 429 needs the body to tell quota from speed.
  return (
    (kind === SearchProviderKind.BRAVE && status === SEARCH_PAYMENT_REQUIRED_STATUS) ||
    (bodyText !== null && rule.bodyPattern.test(bodyText))
  );
}

/** Whether this status could be an out-of-credit answer for the kind, so the body is worth reading. */
function mayBeOutOfCredit(kind: SearchProviderKind, status: number): boolean {
  return OUT_OF_CREDIT_RULES.get(kind)?.statuses.includes(status) === true;
}

/** The typed out-of-credit error, reported as HTTP 402 whatever the vendor's own status was. */
export function outOfCreditError(label: string, status: number | null = null): Error {
  return new GenericHttpSearchError(
    GenericHttpFailure.OUT_OF_CREDIT,
    `${label} search failed: HTTP ${String(SEARCH_PAYMENT_REQUIRED_STATUS)}`,
    status,
  );
}

/**
 * The error an adapter throws for a non-2xx answer. An out-of-credit answer becomes the typed error (reported as
 * HTTP 402, so the breaker takes its long cool-down and the credit service marks the row); anything else keeps the
 * adapter's own sentence, unchanged. The body is read only for a status that can mean out of credit, and none of it
 * leaves here.
 */
export async function failedSearchError(
  kind: SearchProviderKind,
  label: string,
  response: Response,
): Promise<Error> {
  const status = response.status;
  if (mayBeOutOfCredit(kind, status)) {
    let text: string | null = null;
    try {
      text = await readReplyText(response);
    } catch {
      text = null;
    }
    if (isOutOfCreditAnswer(kind, status, text)) {
      return outOfCreditError(label, status);
    }
  }
  return new Error(`${label} search failed: HTTP ${String(status)}`);
}
