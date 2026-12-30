/** The heading of the second review, by the primary language tag of the report; English for any other. */
export const DEEP_RESEARCH_REVIEW_HEADINGS: ReadonlyMap<string, string> = new Map([
  ['en', 'Second review'],
  ['ar', 'مراجعة ثانية'],
  ['de', 'Zweite Prüfung'],
  ['es', 'Segunda revisión'],
  ['fa', 'بازبینی دوم'],
  ['fr', 'Seconde relecture'],
  ['hi', 'दूसरी समीक्षा'],
  ['it', 'Seconda revisione'],
  ['ja', '第二レビュー'],
  ['pt', 'Segunda revisão'],
  ['ru', 'Вторая проверка'],
  ['th', 'การตรวจทานรอบที่สอง'],
  ['zh', '二次审查'],
]);

export function reviewHeadingFor(language: string): string {
  const primary = language.toLowerCase().split('-').at(0) ?? 'en';
  return DEEP_RESEARCH_REVIEW_HEADINGS.get(primary) ?? 'Second review';
}

/** A citation as the report writes it: a source number in brackets. */
export const DEEP_REVIEW_CITED_NUMBER = /\[(\d{1,4})\]/gu;

/** The share of the cited text tried, from all of it downwards, until the option's money covers one call. */
// invariant(algorithm): halving steps; a step refused for money costs nothing.
export const DEEP_REVIEW_EVIDENCE_SHARES = [1, 0.5, 0.25] as const;
