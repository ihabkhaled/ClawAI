import { canonicalUrlKey } from '../../research/utilities/fetch-targets.utility';
import { CitationCheckStatus } from '../enums/citation-check-status.enum';
import { quoteAppearsIn } from './quote-match.utility';
import type {
  CitationCheckResult,
  CitationSourceText,
  CitationToCheck,
} from '../types/validation.types';

/** Every text the run holds per URL: the delivered bundle snippets and the stored excerpts. */
export function evidenceTextsOf(
  bundle: unknown,
  stored: ReadonlyArray<{ url: string; excerpt: string }>,
): CitationSourceText[] {
  const items: unknown =
    typeof bundle === 'object' && bundle !== null ? (bundle as { items?: unknown }).items : [];
  const delivered = (Array.isArray(items) ? (items as unknown[]) : []).flatMap(
    (item): CitationSourceText[] => {
      const { url, snippet } = (item ?? {}) as { url?: unknown; snippet?: unknown };
      return typeof url === 'string' && typeof snippet === 'string' ? [{ url, text: snippet }] : [];
    },
  );
  return [...delivered, ...stored.map(({ url, excerpt }) => ({ url, text: excerpt }))];
}

export function checkCitations(
  citations: readonly CitationToCheck[],
  evidence: readonly CitationSourceText[],
): CitationCheckResult[] {
  const byKey = new Map<string, string[]>();
  for (const { url, text } of evidence) {
    const key = canonicalUrlKey(url);
    byKey.set(key, [...(byKey.get(key) ?? []), text]);
  }
  return citations.map(({ url, quote }) => ({
    url,
    status: statusOf(byKey.get(canonicalUrlKey(url)), quote),
  }));
}

function statusOf(
  texts: readonly string[] | undefined,
  quote: string | undefined,
): CitationCheckStatus {
  if (texts === undefined) {
    return CitationCheckStatus.URL_NOT_IN_EVIDENCE;
  }
  if (quote === undefined) {
    return CitationCheckStatus.URL_ONLY;
  }
  return texts.some((text) => quoteAppearsIn(quote, text))
    ? CitationCheckStatus.VERIFIED
    : CitationCheckStatus.QUOTE_NOT_FOUND;
}
