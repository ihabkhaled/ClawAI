import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE } from '@/constants/highlight-studio-marketing-content.constants';
import { HIGHLIGHT_STUDIO_SLUG } from '@/constants/highlight-studio-marketing.constants';
import { HIGHLIGHT_STUDIO_SEO_BY_LOCALE } from '@/constants/highlight-studio-seo.constants';
import { Locale } from '@/enums/locale.enum';

/**
 * The public Highlight Studio copy states no number that the plan policy controls: jobs a month,
 * the longest video in minutes, clips per job. Those are admin-editable policy data, shown by the
 * live per-plan section (`GET /highlights/plans`); a number written into 13 translations is a
 * promise nobody updates when the policy changes. Wording ("your plan's limit") replaces it.
 */
const LOCALES = Object.values(Locale);

/** A copy field that describes a screenshot, not a limit ("three clips"), so it may count them. */
const DESCRIPTIVE_FIELDS = new Set(['heroAlt', 'screenshotNote']);

/**
 * What a policy number is called, per language: minutes, jobs and clips. A trailing `*` accepts any
 * letters after the stem (Russian declines the word). The words are plain strings: matching is a
 * small scan, not a regular expression built from a list.
 */
const UNIT_WORDS: Readonly<Record<Locale, readonly string[]>> = {
  [Locale.EN]: ['min', 'mins', 'minute', 'minutes', 'job', 'jobs', 'clip', 'clips'],
  [Locale.AR]: ['دقيقة', 'دقائق', 'د', 'مهمة', 'مهام', 'مقطع', 'مقاطع', 'مقطعًا'],
  [Locale.DE]: ['Min', 'Min.', 'Minuten', 'Auftrag', 'Aufträge', 'Job', 'Jobs', 'Clip', 'Clips'],
  [Locale.ES]: ['min', 'minuto', 'minutos', 'trabajo', 'trabajos', 'clip', 'clips'],
  [Locale.FA]: ['دقیقه', 'کار', 'کلیپ'],
  [Locale.FR]: [
    'min',
    'minute',
    'minutes',
    'traitement',
    'traitements',
    'job',
    'jobs',
    'clip',
    'clips',
  ],
  [Locale.HI]: ['मिनट', 'मि', 'काम', 'जॉब', 'क्लिप'],
  [Locale.IT]: ['min', 'minuti', 'lavoro', 'lavori', 'clip'],
  [Locale.JA]: ['分', 'ジョブ', 'クリップ'],
  [Locale.PT]: ['min', 'minuto', 'minutos', 'trabalho', 'trabalhos', 'clipe', 'clipes'],
  [Locale.RU]: ['мин*', 'задач*', 'клип*'],
  [Locale.TH]: ['นาที', 'งาน', 'คลิป'],
  [Locale.ZH]: ['分钟', '个任务', '任务', '个片段', '片段'],
};

function isDigit(character: string | undefined): boolean {
  return character !== undefined && character >= '0' && character <= '9';
}

function isLetter(character: string | undefined): boolean {
  return character !== undefined && /^\p{L}$/u.test(character);
}

/** True when `rest` starts with one of the words and no letter follows it (or any letters, for a stem). */
function startsWithUnit(rest: string, words: readonly string[]): boolean {
  return words.some((word) => {
    if (word.endsWith('*')) {
      return rest.toLowerCase().startsWith(word.slice(0, -1));
    }
    return rest.toLowerCase().startsWith(word.toLowerCase()) && !isLetter(rest[word.length]);
  });
}

/**
 * True when a number is followed (optionally spaced) by one of the unit words. A number inside a
 * longer run, or after a colon (an aspect ratio: "16:9 clips"), is not a count.
 */
function hasNumberBeforeUnit(text: string, words: readonly string[]): boolean {
  let index = 0;
  while (index < text.length) {
    const previous = text[index - 1];
    if (!isDigit(text[index]) || isDigit(previous) || previous === ':') {
      index += 1;
      continue;
    }
    let end = index;
    while (isDigit(text[end]) || (/[.,]/u.test(text[end] ?? '') && isDigit(text[end + 1]))) {
      end += 1;
    }
    if (startsWithUnit(text.slice(end).trimStart(), words)) {
      return true;
    }
    index = end;
  }
  return false;
}

/** The default numbers of the policy: whichever of them appears alone in the copy is a limit. */
const POLICY_NUMBERS = ['10', '20', '30', '40', '60', '75', '80', '120', '150', '240', '300'];

function standaloneNumbers(text: string): string[] {
  return [...text.matchAll(/(?<![\d.,])\d+(?!\d|[.,]\d)/gu)].map((match) => match[0]);
}

function copyOf(locale: Locale): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  const visit = (value: unknown, path: string): void => {
    if (typeof value === 'string') {
      entries.push([path, value]);
    } else if (Array.isArray(value)) {
      for (const [index, child] of value.entries()) {
        visit(child, `${path}.${String(index)}`);
      }
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, child] of Object.entries(value)) {
        visit(child, path === '' ? key : `${path}.${key}`);
      }
    }
  };
  visit(HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale], '');
  visit(HIGHLIGHT_STUDIO_SEO_BY_LOCALE[locale][HIGHLIGHT_STUDIO_SLUG], 'seo');
  return entries.filter(([path]) => !DESCRIPTIVE_FIELDS.has(path));
}

describe('Highlight Studio marketing copy and plan numbers', () => {
  it.each(LOCALES)('%s writes no number before a jobs, minutes or clips word', (locale) => {
    const offenders = copyOf(locale)
      .filter(([, text]) => hasNumberBeforeUnit(text, UNIT_WORDS[locale]))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it.each(LOCALES)('%s writes none of the policy numbers on its own', (locale) => {
    const offenders = copyOf(locale)
      .filter(([, text]) => standaloneNumbers(text).some((n) => POLICY_NUMBERS.includes(n)))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it('catches the wording the guard exists for, in English', () => {
    const english = UNIT_WORDS[Locale.EN];
    for (const sentence of [
      'Free gets 10 jobs a month.',
      'Videos up to 30 minutes.',
      'Videos up to 75 min on Plus.',
      'You can ask for up to 30 clips.',
      '1 job a day',
    ]) {
      expect(hasNumberBeforeUnit(sentence, english), sentence).toBe(true);
    }
    for (const sentence of ['Pick 3 to 5 AI models.', 'Download within 2 hours.', 'A 9:16 clip.']) {
      expect(hasNumberBeforeUnit(sentence, english), sentence).toBe(false);
    }
    // An aspect ratio is not a count: the 16 and the 9 are not clips.
    expect(hasNumberBeforeUnit('Get 16:9 clips for wide screens.', english)).toBe(false);
    expect(standaloneNumbers('up to 30, and 300 or 1,300')).toEqual(['30', '300']);
  });

  it('catches the wording in Arabic, Japanese, Chinese and Russian too', () => {
    expect(hasNumberBeforeUnit('حتى 30 مقطعًا', UNIT_WORDS[Locale.AR])).toBe(true);
    expect(hasNumberBeforeUnit('最長 30 分', UNIT_WORDS[Locale.JA])).toBe(true);
    expect(hasNumberBeforeUnit('最长 120 分钟', UNIT_WORDS[Locale.ZH])).toBe(true);
    expect(hasNumberBeforeUnit('до 20 задач в месяц', UNIT_WORDS[Locale.RU])).toBe(true);
  });
});
