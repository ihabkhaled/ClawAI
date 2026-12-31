import type { DeepResearchLanguageOutcome } from '@claw/shared-types';

import type { DeepJobLanguageTally } from '../types/deep-research.types';

type Tallies = Readonly<Record<string, DeepJobLanguageTally>>;

/** One query's result added to its language's tally; a query with no known language is not counted. */
export function withLanguageTally(
  tallies: Tallies,
  language: string | null | undefined,
  add: DeepJobLanguageTally,
): Record<string, DeepJobLanguageTally> {
  if (language === null || language === undefined) {
    return { ...tallies };
  }
  const before = new Map(Object.entries(tallies)).get(language);
  return {
    ...tallies,
    [language]: {
      sent: (before?.sent ?? 0) + add.sent,
      answered: (before?.answered ?? 0) + add.answered,
      found: (before?.found ?? 0) + add.found,
    },
  };
}

/** Tallies by lower-case tag: queued searches carry `zh-hans` where the plan says `zh-Hans`. */
const talliesByTag = (tallies: Tallies): ReadonlyMap<string, DeepJobLanguageTally> =>
  new Map(
    Object.entries(
      Object.entries(tallies).reduce<Record<string, DeepJobLanguageTally>>(
        (total, [tag, tally]) => withLanguageTally(total, tag.toLowerCase(), tally),
        {},
      ),
    ),
  );

/** Two sets of tallies added together: the earlier slices and this one. */
export const addedTallies = (
  first: Tallies,
  second: Tallies,
): Record<string, DeepJobLanguageTally> =>
  Object.entries(second).reduce(
    (total, [language, tally]) => withLanguageTally(total, language, tally),
    { ...first },
  );

/**
 * What happened in one language. A search that failed is never reported as "nothing exists": only an answered
 * search with no result says that.
 */
function outcomeOfTally(tally: DeepJobLanguageTally | undefined): DeepResearchLanguageOutcome {
  if (tally === undefined || tally.sent === 0) {
    return 'NOT_SEARCHED';
  }
  if (tally.answered === 0) {
    return 'SEARCH_FAILED';
  }
  return tally.found > 0 ? 'USEFUL' : 'NOTHING_FOUND';
}

/**
 * Every planned language, and any other that was searched, with its outcome. The report's own language is never
 * "not searched": the topic and the code-written queries carry no language tag.
 */
export function languageOutcomesOf(
  planned: readonly string[],
  tallies: Tallies,
  own?: string,
): Array<{ language: string; outcome: DeepResearchLanguageOutcome }> {
  const byLanguage = talliesByTag(tallies);
  const names = new Map([...byLanguage.keys(), ...planned].map((tag) => [tag.toLowerCase(), tag]));
  const order = [...new Set([...planned, ...byLanguage.keys()].map((tag) => tag.toLowerCase()))];
  return order
    .map((key) => ({
      language: names.get(key) ?? key,
      outcome: outcomeOfTally(byLanguage.get(key)),
    }))
    .filter((entry) => entry.language !== own || entry.outcome !== 'NOT_SEARCHED');
}

/**
 * The languages a report may say it searched: planned ones that were answered. The report's own language stays
 * (the topic and the code-written queries carry no language). With no tally at all (an older job) the plan is shown.
 */
export function searchedLanguagesOf(
  planned: readonly string[],
  tallies: Tallies,
  own: string,
): string[] {
  const byLanguage = talliesByTag(tallies);
  return byLanguage.size === 0
    ? [...planned]
    : planned.filter(
        (language) =>
          language === own || (byLanguage.get(language.toLowerCase())?.answered ?? 0) > 0,
      );
}
