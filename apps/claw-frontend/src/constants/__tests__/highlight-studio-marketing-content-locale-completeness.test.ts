import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE } from '@/constants/highlight-studio-marketing-content.constants';
import { HIGHLIGHT_STUDIO_SLUG } from '@/constants/highlight-studio-marketing.constants';
import { HIGHLIGHT_STUDIO_SEO_BY_LOCALE } from '@/constants/highlight-studio-seo.constants';
import { Locale } from '@/enums/locale.enum';
import { HIGHLIGHTS_BY_LOCALE } from '@/test/fixtures/highlights-by-locale.fixture';
import { buildHighlightStudioStepViews } from '@/utilities/highlight-studio-marketing-content.utility';

/**
 * The public Highlight Studio page in all 13 locales: the same shape as English, a real
 * translation of every string (an English string under a localized URL is the failure rule 66
 * names), the brand names kept, and the claims that must never appear kept out.
 */
function flatten(
  value: unknown,
  prefix = '',
  result: Record<string, string> = {},
): Record<string, string> {
  if (typeof value === 'string') {
    result[prefix] = value;
    return result;
  }
  if (typeof value !== 'object' || value === null) {
    return result;
  }
  for (const [key, child] of Object.entries(value)) {
    flatten(child, prefix === '' ? key : `${prefix}.${key}`, result);
  }
  return result;
}

const LOCALES = Object.values(Locale);
const NON_ENGLISH = LOCALES.filter((locale) => locale !== Locale.EN);
const english = HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[Locale.EN];
const englishStrings = flatten(english);

/** Other products the page must never name (rule: never name or imitate another product). */
const OTHER_PRODUCTS =
  /\b(tiktok|instagram|twitch|kick|facebook|shorts|reels|nvidia|capcut|opus ?clip|vizard|descript|premiere)\b/iu;

/**
 * The numbers the page states, and the field of every locale that must carry each one: the
 * 3 to 5 models and the 4 hours results can be downloaded (ADR-249). A translation that drops or
 * changes one is a wrong claim, not a style choice. The clip ceiling is NOT here any more: it is a
 * plan limit, read live (`highlight-studio-marketing-no-plan-numbers.test.ts`).
 */
const NUMBER_FACTS: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ['steps.1.title', ['3', '5']],
  ['analysis.2.body', ['3', '5']],
  ['limits.2.title', ['4']],
  ['limits.2.body', ['4']],
  ['faq.2.answer', ['3', '5']],
  ['faq.7.answer', ['4']],
];

/**
 * Four claims the code decides, so no translation may state the opposite (checked 2026-11-30):
 *
 * - Length: no minimum exists, and the longest video is the plan's own limit (policy
 *   `plans[slug].maxSourceSeconds`, 15 minutes on Free up to 4 hours), so these fields write no
 *   number at all.
 * - Shape: the renderer keeps the whole picture over a blurred copy of itself
 *   (`HighlightRenderLayout.FIT_BLUR`). Nothing is cut off.
 * - Price: the source length, every rendered clip version (`priceMicroUsdPerRendition`) and the
 *   picked models.
 * - YouTube upload: not available (no Google keys exist), so no sentence may describe it as working.
 * - Money: ClawAI pays the model calls of a Free video, and the job page shows the real wallet
 *   charge (owner, 2026-11-30).
 */
const LENGTH_FIELDS = ['steps.0.body', 'limits.0.body', 'faq.1.answer'];
const SHAPE_FIELDS = ['output.0.body'];
const PRICE_FIELDS = ['limits.5.body', 'faq.8.answer'];
/** The one place the page may speak about uploading, and it must say it is not available. */
const UPLOAD_ANSWER_FIELD = 'faq.5.answer';
/** Fields that used to offer the upload. None of them may name YouTube any more. */
const NO_UPLOAD_FIELDS = ['stepsIntro', 'steps.4.title', 'steps.4.body', 'faq.6.answer'];
const WALLET_FIELDS = ['limits.5.body', 'faq.8.answer'];

const BLURRED_WORD: Readonly<Record<Locale, RegExp>> = {
  [Locale.EN]: /blurred/iu,
  [Locale.AR]: /ضباب|مموّه|مموه/u,
  [Locale.DE]: /unscharf|weichgezeichnet/iu,
  [Locale.ES]: /desenfocad/iu,
  [Locale.FA]: /محو/u,
  [Locale.FR]: /flou/iu,
  [Locale.HI]: /धुंधल/u,
  [Locale.IT]: /sfocat/iu,
  [Locale.JA]: /ぼか/u,
  [Locale.PT]: /desfocad/iu,
  [Locale.RU]: /размыт/iu,
  [Locale.TH]: /เบลอ/u,
  [Locale.ZH]: /模糊/u,
};

const CLIP_WORD: Readonly<Record<Locale, RegExp>> = {
  [Locale.EN]: /\bclip/iu,
  [Locale.AR]: /مقطع|مقاطع/u,
  [Locale.DE]: /clip/iu,
  [Locale.ES]: /clip/iu,
  [Locale.FA]: /کلیپ/u,
  [Locale.FR]: /clip/iu,
  [Locale.HI]: /क्लिप/u,
  [Locale.IT]: /clip/iu,
  [Locale.JA]: /クリップ/u,
  [Locale.PT]: /clipe/iu,
  [Locale.RU]: /клип/iu,
  [Locale.TH]: /คลิป/u,
  [Locale.ZH]: /片段/u,
};

const NOT_AVAILABLE_WORD: Readonly<Record<Locale, RegExp>> = {
  [Locale.EN]: /not available/iu,
  [Locale.AR]: /غير متاح/u,
  [Locale.DE]: /nicht verfügbar/iu,
  [Locale.ES]: /no está disponible/iu,
  [Locale.FA]: /در دسترس نیست/u,
  [Locale.FR]: /pas (encore )?disponible/iu,
  [Locale.HI]: /उपलब्ध नहीं/u,
  [Locale.IT]: /non è (ancora )?disponibile/iu,
  [Locale.JA]: /利用できません/u,
  [Locale.PT]: /não está disponível/iu,
  [Locale.RU]: /недоступн/iu,
  [Locale.TH]: /ยังไม่เปิดให้ใช้/u,
  [Locale.ZH]: /尚未开放/u,
};

const WALLET_WORD: Readonly<Record<Locale, RegExp>> = {
  [Locale.EN]: /wallet/iu,
  [Locale.AR]: /محفظت/u,
  [Locale.DE]: /Guthaben/u,
  [Locale.ES]: /saldo/iu,
  [Locale.FA]: /کیف پول/u,
  [Locale.FR]: /solde/iu,
  [Locale.HI]: /वॉलेट/u,
  [Locale.IT]: /credito/iu,
  [Locale.JA]: /ウォレット/u,
  [Locale.PT]: /saldo/iu,
  [Locale.RU]: /баланс/iu,
  [Locale.TH]: /กระเป๋าเงิน/u,
  [Locale.ZH]: /钱包/u,
};

/** True when `number` appears as a whole number (not inside a longer run of digits). */
function hasStandaloneNumber(text: string, number: string): boolean {
  const isDigit = (character: string | undefined): boolean =>
    character !== undefined && character >= '0' && character <= '9';
  let at = text.indexOf(number);
  while (at >= 0) {
    if (!isDigit(text[at - 1]) && !isDigit(text[at + number.length])) {
      return true;
    }
    at = text.indexOf(number, at + 1);
  }
  return false;
}

/**
 * True when a sentence makes a model the one that sees "every frame": the clause that leads up
 * to the phrase names a model. Questions and denials are not claims.
 */
function claimsModelsSeeEveryFrame(sentence: string): boolean {
  const lower = sentence.toLowerCase();
  const at = lower.indexOf('every frame');
  if (at < 0 || lower.trim().endsWith('?') || /\b(not|never|no)\b/u.test(lower)) {
    return false;
  }
  const clauseStart = Math.max(
    lower.lastIndexOf(',', at),
    lower.lastIndexOf(':', at),
    lower.lastIndexOf(';', at),
  );
  return lower.slice(clauseStart + 1, at).includes('model');
}

describe('Highlight Studio marketing content', () => {
  it.each(NON_ENGLISH)('%s has exactly the English keys and list lengths', (locale) => {
    const localized = flatten(HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale]);
    expect(Object.keys(localized).sort()).toEqual(Object.keys(englishStrings).sort());
  });

  it.each(NON_ENGLISH)('%s translates every string instead of copying English', (locale) => {
    const localized = flatten(HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale]);
    const copied = Object.entries(localized)
      .filter(([key, value]) => value === englishStrings[key])
      .map(([key]) => key);
    expect(copied).toEqual([]);
  });

  it.each(LOCALES)('%s keeps the brand names and the honest facts', (locale) => {
    const content = HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale];
    const all = Object.values(flatten(content)).join(' ');

    expect(content.eyebrow, locale).toContain('Highlight Studio');
    expect(content.openCta, locale).toContain('Highlight Studio');
    expect(content.faq.length, locale).toBeGreaterThanOrEqual(8);
    expect(content.faq.map((entry) => entry.question + entry.answer).join(' '), locale).toContain(
      'YouTube',
    );
    for (const fact of ['9:16', '16:9', '3', '4', 'NASA']) {
      expect(all, `${locale} ${fact}`).toContain(fact);
    }
    expect(all, locale).not.toMatch(/[$€£]\s?\d/u);
    // The one other product the page may name: the upload answer says TikTok is not available.
    const tiktokMentions = Object.entries(flatten(content)).filter(([, value]) =>
      /tiktok/iu.test(value),
    );
    expect(
      tiktokMentions.map(([key]) => key),
      locale,
    ).toEqual([UPLOAD_ANSWER_FIELD]);
    const tiktokSentence = String(tiktokMentions[0]?.[1]).split('TikTok')[1];
    expect(tiktokSentence, locale).toMatch(NOT_AVAILABLE_WORD[locale]);
    expect(all.replaceAll('TikTok', ''), locale).not.toMatch(OTHER_PRODUCTS);
  });

  it.each(LOCALES)('%s no longer says anything is kept for days', (locale) => {
    const localized = flatten(HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale]);
    for (const key of ['limits.2.title', 'limits.2.body', 'faq.7.question', 'faq.7.answer']) {
      expect(hasStandaloneNumber(localized[key] ?? '', '7'), `${locale} ${key}`).toBe(false);
    }
  });

  it.each(LOCALES)('%s states every number where English states it', (locale) => {
    const localized = flatten(HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale]);
    for (const [key, numbers] of NUMBER_FACTS) {
      for (const number of numbers) {
        expect(
          hasStandaloneNumber(localized[key] ?? '', number),
          `${locale} ${key} ${number}`,
        ).toBe(true);
      }
    }
  });

  it.each(LOCALES)('%s promises no video length, because the plan sets it', (locale) => {
    const localized = flatten(HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale]);
    for (const key of LENGTH_FIELDS) {
      expect(localized[key], `${locale} ${key}`).toBeDefined();
      expect(localized[key], `${locale} ${key}`).not.toMatch(/\d/u);
    }
  });

  it.each(LOCALES)('%s says the whole picture is kept over a blurred background', (locale) => {
    const localized = flatten(HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale]);
    for (const key of SHAPE_FIELDS) {
      expect(localized[key], `${locale} ${key}`).toMatch(BLURRED_WORD[locale]);
    }
  });

  it.each(LOCALES)('%s names the rendered clips in the price', (locale) => {
    const localized = flatten(HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale]);
    for (const key of PRICE_FIELDS) {
      expect(localized[key], `${locale} ${key}`).toMatch(CLIP_WORD[locale]);
    }
  });

  it.each(LOCALES)('%s never offers a YouTube upload and says it is not available', (locale) => {
    const content = HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale];
    const localized = flatten(content);

    expect(Object.keys(content).filter((key) => key.startsWith('youtube'))).toEqual([]);
    expect(localized[UPLOAD_ANSWER_FIELD], locale).toMatch(NOT_AVAILABLE_WORD[locale]);
    for (const key of NO_UPLOAD_FIELDS) {
      expect(localized[key], `${locale} ${key}`).toBeDefined();
      expect(localized[key], `${locale} ${key}`).not.toContain('YouTube');
    }
  });

  it.each(LOCALES)('%s carries the same narrated-video label as the app', (locale) => {
    expect(HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale].launchNote).toBe(
      HIGHLIGHTS_BY_LOCALE[locale].wizard.narratedNote,
    );
  });

  it.each(LOCALES)('%s says the job page shows the real wallet charge', (locale) => {
    const localized = flatten(HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale]);
    for (const key of WALLET_FIELDS) {
      expect(localized[key], `${locale} ${key}`).toMatch(WALLET_WORD[locale]);
    }
  });

  it.each(LOCALES)('%s says ClawAI pays the models of a Free video', (locale) => {
    const freeLimit = HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale].limits[6];
    expect(freeLimit?.body, locale).toContain('ClawAI');
  });

  it('matches a number only as a whole number, so "30" never stands in for "3"', () => {
    expect(hasStandaloneNumber('from 30 minutes to 3 hours', '3')).toBe(true);
    expect(hasStandaloneNumber('from 30 minutes to 2 hours', '3')).toBe(false);
    expect(hasStandaloneNumber('3〜5 個', '5')).toBe(true);
    expect(hasStandaloneNumber('30–180', '3')).toBe(false);
  });

  it('pairs each step with its real screenshot, and shows none for the model step', () => {
    for (const locale of LOCALES) {
      const steps = buildHighlightStudioStepViews(
        HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale],
      );
      // The model list names models, which the page never does, so step 2 has no picture.
      expect(
        steps.map((step) => step.screenshot !== null),
        locale,
      ).toEqual([true, false, true, true, true]);
    }
  });

  it('never says, in English, that an AI model looks at every frame', () => {
    // The servers scan every frame; the models study the strongest moments.
    const sentences = Object.values(englishStrings).flatMap((text) => text.split(/(?<=[.?!])\s+/u));
    expect(sentences.some((sentence) => sentence.includes('every frame'))).toBe(true);
    expect(sentences.filter(claimsModelsSeeEveryFrame)).toEqual([]);
    expect(claimsModelsSeeEveryFrame('The models you pick look at every frame.')).toBe(true);
  });

  it.each(LOCALES)('%s has its own SEO title, description and keywords', (locale) => {
    const seo = HIGHLIGHT_STUDIO_SEO_BY_LOCALE[locale][HIGHLIGHT_STUDIO_SLUG];
    expect(seo?.title, locale).toContain('Highlight Studio');
    expect(seo?.description.length, locale).toBeGreaterThan(80);
    expect(seo?.keywords.length, locale).toBeGreaterThanOrEqual(3);
  });

  it('gives every locale distinct SEO copy', () => {
    const copies = LOCALES.map(
      (locale) => HIGHLIGHT_STUDIO_SEO_BY_LOCALE[locale][HIGHLIGHT_STUDIO_SLUG],
    );
    expect(new Set(copies.map((copy) => copy?.title)).size).toBe(LOCALES.length);
    expect(new Set(copies.map((copy) => copy?.description)).size).toBe(LOCALES.length);
    expect(new Set(copies.map((copy) => copy?.keywords.join('|'))).size).toBe(LOCALES.length);
  });
});
