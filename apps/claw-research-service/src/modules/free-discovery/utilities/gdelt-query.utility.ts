import {
  GDELT_AND_TOKENS_MAX,
  GDELT_LANGUAGE_NAMES,
  GDELT_PHRASE_TOKENS_MAX,
  GDELT_REGION_NAMES,
  GDELT_TOKEN_MIN_CHARS,
  GDELT_TOKENS_MAX,
} from '../constants/free-discovery.constants';

/**
 * The GDELT `query` value for a topic: its words only (no operator the owner typed can reach GDELT), a phrase for a
 * short topic, an AND of the first words for a long one, then the planner's language and country as GDELT's own
 * `sourcelang:` and `sourcecountry:` filters. Null when the topic has no usable word.
 */
export function gdeltQueryOf(
  topic: string,
  language: string | null,
  country: string | null,
): string | null {
  const tokens = (topic.match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((token) => token.length >= GDELT_TOKEN_MIN_CHARS)
    .slice(0, GDELT_TOKENS_MAX);
  if (tokens.length === 0) {
    return null;
  }
  const words =
    tokens.length <= GDELT_PHRASE_TOKENS_MAX
      ? `"${tokens.join(' ')}"`
      : tokens.slice(0, GDELT_AND_TOKENS_MAX).join(' ');
  const filters = [gdeltLanguageFilter(language), gdeltCountryFilter(country)].filter(
    (filter): filter is string => filter !== null,
  );
  return [words, ...filters].join(' ');
}

/** `fr` becomes `sourcelang:french`; a language GDELT has no name for gives no filter. */
export function gdeltLanguageFilter(language: string | null): string | null {
  const name = GDELT_LANGUAGE_NAMES.get((language ?? '').toLowerCase().slice(0, 2));
  return name === undefined ? null : `sourcelang:${name}`;
}

/** `FR` becomes `sourcecountry:france`; a name with spaces is joined (`unitedstates`). Anything not a country gives none. */
export function gdeltCountryFilter(country: string | null): string | null {
  const code = (country ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/u.test(code)) {
    return null;
  }
  try {
    const name = GDELT_REGION_NAMES.of(code);
    const joined = (name ?? '').toLowerCase().replaceAll(/[^a-z]/gu, '');
    return joined.length === 0 || joined === code.toLowerCase() ? null : `sourcecountry:${joined}`;
  } catch {
    return null;
  }
}

/** `20261101T120000Z` as an ISO date; anything else is null. */
export function gdeltSeenDateToIso(value: string | undefined): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/u.exec(value ?? '');
  if (match === null) {
    return null;
  }
  const [, year, month, day, hour, minute, second] = match;
  return `${year ?? ''}-${month ?? ''}-${day ?? ''}T${hour ?? ''}:${minute ?? ''}:${second ?? ''}.000Z`;
}
