import { sha1Short } from '../../../common/utilities/hash.utility';
import { isThinProviderText } from '../../fetch/utilities/thin-content.utility';
import { platformFieldsOf } from './evidence-builder.utility';
import type { EvidenceItem } from '../types/evidence-bundle.types';

/** Is this text, returned by a search provider with a hit, long and real enough to count as the page? */
export function isUsableProviderText(text: string, minChars: number): boolean {
  return text.trim().length >= minChars && !isThinProviderText(text);
}

/**
 * The hit as a page that was read: the provider's own page text as the snippet, no fetch provenance (nothing was
 * fetched here, so nothing is claimed about how: the same rule as a page served from thread memory). The caller has
 * already checked the text, the domain policy and robots.txt.
 */
export function pageFromProviderText(target: EvidenceItem, text: string): EvidenceItem {
  return {
    id: sha1Short(`provider-page:${target.url}`),
    title: target.title,
    url: target.url,
    snippet: text.trim(),
    source: 'fetch',
    providerKind: null,
    publishedAt: target.publishedAt,
    fetchedAt: new Date().toISOString(),
    confidence: Math.min(1, target.confidence + 0.05),
    fetchStatus: 'OK',
    ...(target.query === undefined ? {} : { query: target.query }),
    ...platformFieldsOf(target),
  };
}
