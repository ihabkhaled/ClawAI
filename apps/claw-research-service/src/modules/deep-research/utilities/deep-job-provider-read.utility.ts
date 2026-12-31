import { isUsableProviderText } from '../../research/utilities/provider-content.utility';
import { runFetchBatch } from '../../research/utilities/fetch-batch.utility';
import type { DeepJobProviderReadOptions } from '../types/deep-discovery.types';
import type { DeepJobHit } from '../types/deep-research.types';

/**
 * Marks the hits whose page text the search provider already returned, so the page counts as read without a fetch
 * (`research.useProviderContent`, the same rule as a chat research run). The text must be long and real enough,
 * and the fetch itself must be allowed: a page whose domain policy or robots.txt refuses us keeps the text only
 * as its excerpt. A check that does not finish in time leaves the hit to the page phase.
 */
export async function markProviderReads(
  hits: readonly DeepJobHit[],
  options: DeepJobProviderReadOptions,
): Promise<DeepJobHit[]> {
  const candidates = hits.filter(
    (hit) =>
      hit.providerText !== undefined && isUsableProviderText(hit.providerText, options.minChars),
  );
  const checked = await runFetchBatch(candidates, {
    urlOf: (hit) => hit.url,
    worker: (hit) => options.mayUse(hit.url),
    concurrency: options.concurrency,
    deadlineMs: options.deadlineMs,
  });
  const allowed = new Set(
    checked.filter((outcome) => outcome.value === true).map((outcome) => outcome.url),
  );
  return hits.map((hit) =>
    candidates.includes(hit) && allowed.has(hit.url) ? { ...hit, providerRead: true } : hit,
  );
}
