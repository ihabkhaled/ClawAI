import {
  BRAVE_LLM_CONTEXT_CONFIG_KEY,
  BRAVE_SOURCE_AGE_SUFFIX,
  BRAVE_SOURCE_DATE_PATTERN,
} from '../../../common/constants/search.constants';

/** LLM Context unless the row says `llmContext: false`. */
export function usesLlmContext(publicConfig: unknown): boolean {
  return (
    typeof publicConfig !== 'object' ||
    publicConfig === null ||
    new Map(Object.entries(publicConfig)).get(BRAVE_LLM_CONTEXT_CONFIG_KEY) !== false
  );
}

/** A hit's passages as one text; anything that is not text is left out. */
export function bravePassages(snippets: readonly unknown[] | undefined): string {
  return (snippets ?? [])
    .flatMap((snippet) => (typeof snippet === 'string' && snippet.trim() !== '' ? [snippet] : []))
    .join('\n');
}

/** The page's date and its "N days ago" wording from a source's `age` array. */
export function braveSourceAge(age: readonly unknown[] | undefined): {
  publishedAt: string | null;
  freshness: string | null;
} {
  const words = (age ?? []).filter((entry): entry is string => typeof entry === 'string');
  const dates = words.filter((entry) => BRAVE_SOURCE_DATE_PATTERN.test(entry));
  return {
    // The date-time when Brave sends one, else the plain date.
    publishedAt: dates.find((entry) => entry.includes('T')) ?? dates.at(0) ?? null,
    freshness: words.find((entry) => entry.endsWith(BRAVE_SOURCE_AGE_SUFFIX)) ?? null,
  };
}
