/**
 * Which passages a draft quotes, and from which of its sources (ADR-243). A draft has no quote field, so the quotes
 * are read from the article: a quoted run of passage length belongs to the citation markers on its line. Linear: each
 * line is read once by the shared marker and quote scanners.
 */
import {
  CITATION_QUOTE_MAX_CHARS,
  CITATION_QUOTE_MAX_PER_DRAFT,
  CITATION_QUOTE_MIN_CHARS,
  CITATION_QUOTE_MIN_WORDS,
  CITATION_QUOTE_STATUS_NOT_FOUND,
  CITATION_QUOTE_STATUS_VERIFIED,
} from '../constants/citation-quotes.constants';
import { UNSPACED_SCRIPT_PATTERN } from '../constants/accepted-gaps.constants';
import type { QuoteCheck, QuotedCitation } from '../types/citation-quotes.types';
import type { AuthorDraft } from '../types/generation-pipeline.types';
import { findCitationMarkers } from './citation-marker-scan.utility';
import { findQuotedRuns } from './quoted-run-scan.utility';
import { splitCitationIds } from './split-citation-ids.utility';

function isPassage(quote: string): boolean {
  const sized =
    quote.length >= CITATION_QUOTE_MIN_CHARS && quote.length <= CITATION_QUOTE_MAX_CHARS;
  const words = quote.split(' ').filter((word) => word.length > 0).length;
  return sized && (UNSPACED_SCRIPT_PATTERN.test(quote) || words >= CITATION_QUOTE_MIN_WORDS);
}

function citedUrls(line: string, urlById: ReadonlyMap<string, string>): string[] {
  const urls = findCitationMarkers(line).flatMap(({ body }) =>
    splitCitationIds(body).flatMap((id) => {
      const url = urlById.get(id.trim());
      return url === undefined ? [] : [url];
    }),
  );
  return [...new Set(urls)];
}

export function quotedCitationsOf(
  markdown: string,
  citations: AuthorDraft['citations'],
): QuotedCitation[] {
  const urlById = new Map(citations.map(({ evidenceId, url }) => [evidenceId, url]));
  const found = new Map<string, QuotedCitation>();
  for (const line of markdown.split('\n')) {
    const quotes = findQuotedRuns(line)
      .map((run) => run.trim())
      .filter(isPassage);
    if (quotes.length === 0) continue;
    const urls = citedUrls(line, urlById);
    if (urls.length === 0) continue;
    for (const quote of quotes) {
      if (!found.has(quote)) found.set(quote, { quote, urls });
    }
  }
  return [...found.values()].slice(0, CITATION_QUOTE_MAX_PER_DRAFT);
}

/**
 * The quotes research-service could not find in any source it was able to check. A quote one source holds, or one no
 * run could judge (another run's source, an older service, an unknown answer), is not held against the draft.
 */
export function unverifiedQuotes(
  quoted: readonly QuotedCitation[],
  checks: readonly QuoteCheck[],
): string[] {
  return quoted
    .map(({ quote }) => quote)
    .filter((quote) => {
      const statuses = checks.filter((entry) => entry.quote === quote).map((entry) => entry.status);
      return (
        statuses.includes(CITATION_QUOTE_STATUS_NOT_FOUND) &&
        !statuses.includes(CITATION_QUOTE_STATUS_VERIFIED)
      );
    });
}
