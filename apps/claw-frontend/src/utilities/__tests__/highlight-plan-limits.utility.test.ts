import type { HighlightPlanLimitsView } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import {
  buildHighlightLimitsSummary,
  buildHighlightPlanLine,
  buildHighlightPlanRows,
  countedHighlightPhrase,
  formatHighlightCount,
  formatHighlightDuration,
  formatHighlightOutputHeight,
  highlightPlanDisplayName,
  parseHighlightPlanLimits,
  planNamesBySlug,
} from '@/utilities/highlight-plan-limits.utility';

function translator(
  locale: Locale,
): (key: string, params?: Record<string, string | number>) => string {
  return (key, params) => getTranslation(locale, key, params);
}

const FREE: HighlightPlanLimitsView = {
  slug: 'free',
  enabled: true,
  jobsPerMonth: 10,
  jobsPerDay: 3,
  maxSourceSeconds: 30 * 60,
  maxClips: 10,
  maxOutputHeight: 720,
  concurrentJobs: 1,
};
const PLUS: HighlightPlanLimitsView = {
  ...FREE,
  slug: 'plus',
  jobsPerMonth: 40,
  maxSourceSeconds: 75 * 60,
  maxClips: 30,
  maxOutputHeight: 1080,
};
const UNLIMITED: HighlightPlanLimitsView = { ...FREE, slug: 'team', jobsPerMonth: null };

describe('parseHighlightPlanLimits', () => {
  it('keeps the rows in the order the server sent them, null monthly jobs included', () => {
    const plans = parseHighlightPlanLimits({ policyVersion: 4, plans: [FREE, UNLIMITED, PLUS] });

    expect(plans?.map((plan) => plan.slug)).toEqual(['free', 'team', 'plus']);
    expect(plans?.[1]?.jobsPerMonth).toBeNull();
  });

  it('drops a disabled plan and a row with an impossible number, and repairs nothing', () => {
    const plans = parseHighlightPlanLimits({
      plans: [
        { ...FREE, slug: 'off', enabled: false },
        { ...FREE, slug: 'zero-video', maxSourceSeconds: 0 },
        { ...FREE, slug: 'text-clips', maxClips: '30' },
        { ...FREE, slug: 'missing-height', maxOutputHeight: undefined },
        { ...FREE, slug: 'fraction', jobsPerMonth: 1.5 },
        { ...FREE, slug: 'negative', jobsPerMonth: -1 },
        { ...FREE, slug: '' },
        'free',
        null,
        PLUS,
      ],
    });

    expect(plans?.map((plan) => plan.slug)).toEqual(['plus']);
  });

  it.each([
    ['null', null],
    ['a string', 'plans'],
    ['no plans', {}],
    ['plans that is not a list', { plans: { free: FREE } }],
    ['an empty list', { plans: [] }],
    ['only unusable rows', { plans: [{ slug: 'free' }] }],
  ])('returns null for %s: there is nothing true to show', (_name, payload) => {
    expect(parseHighlightPlanLimits(payload)).toBeNull();
  });
});

describe('formatHighlightDuration', () => {
  it('writes minutes under an hour: 30 min', () => {
    expect(formatHighlightDuration(30 * 60, 'en')).toBe('30 min');
    expect(formatHighlightDuration(60, 'en')).toBe('1 min');
  });

  it('writes hours and minutes above an hour: 1 hr 15 min', () => {
    expect(formatHighlightDuration(75 * 60, 'en')).toBe('1 hr 15 min');
    expect(formatHighlightDuration(120 * 60, 'en')).toBe('2 hr');
    expect(formatHighlightDuration(240 * 60, 'en')).toBe('4 hr');
  });

  it('rounds seconds down to whole minutes, never up past the limit', () => {
    expect(formatHighlightDuration(89, 'en')).toBe('1 min');
    expect(formatHighlightDuration(3599, 'en')).toBe('59 min');
  });

  it('says seconds for less than a minute rather than 0 min', () => {
    expect(formatHighlightDuration(45, 'en')).toBe('45 sec');
  });

  it('builds every language from its own Intl unit names, not from English words', () => {
    for (const locale of Object.values(Locale)) {
      const minute = new Intl.NumberFormat(locale, {
        style: 'unit',
        unit: 'minute',
        unitDisplay: 'short',
      }).format(30);
      const text = formatHighlightDuration(30 * 60, locale);

      expect(text, locale).toBe(minute);
    }
    expect(formatHighlightDuration(75 * 60, 'ja')).toContain('時間');
    expect(formatHighlightDuration(75 * 60, 'ru')).toContain('ч');
  });
});

describe('formatHighlightCount and formatHighlightOutputHeight', () => {
  it('groups digits the way the language does', () => {
    expect(formatHighlightCount(1080, 'en')).toBe('1,080');
    expect(formatHighlightCount(1080, 'de')).toBe('1.080');
  });

  it('keeps the resolution a Latin-digit product term in every language', () => {
    expect(formatHighlightOutputHeight(1080)).toBe('1080p');
    expect(formatHighlightOutputHeight(720)).toBe('720p');
  });
});

describe('countedHighlightPhrase', () => {
  it('chooses the plural form of the language and fills the formatted number', () => {
    const t = translator(Locale.EN);

    expect(countedHighlightPhrase(t, 'en', 'highlightPlans.jobsPerMonth', 1)).toBe(
      '1 Highlight job a month',
    );
    expect(countedHighlightPhrase(t, 'en', 'highlightPlans.jobsPerMonth', 10)).toBe(
      '10 Highlight jobs a month',
    );
  });

  it('uses the Arabic forms for one, two, few and many', () => {
    const t = translator(Locale.AR);
    const rendered = [1, 2, 3, 11].map((count) =>
      countedHighlightPhrase(t, 'ar', 'highlightPlans.jobsPerMonth', count),
    );

    expect(new Set(rendered).size).toBe(4);
    expect(rendered[2]).toContain('3');
    expect(rendered[3]).toContain('11');
  });

  it('formats extra numbers too', () => {
    const t = translator(Locale.EN);

    expect(
      countedHighlightPhrase(t, 'en', 'highlightPlans.app.jobsUsed', 1_200, { used: 1_000 }),
    ).toBe('1,000 of 1,200 Highlight jobs used this month');
  });
});

describe('buildHighlightPlanLine', () => {
  const t = translator(Locale.EN);

  it('reads "10 Highlight jobs a month, videos up to 30 min"', () => {
    expect(buildHighlightPlanLine(FREE, t, 'en')).toBe(
      '10 Highlight jobs a month, videos up to 30 min',
    );
  });

  it('says "Unlimited" for a plan with no monthly cap (jobsPerMonth null)', () => {
    expect(buildHighlightPlanLine(UNLIMITED, t, 'en')).toBe(
      'Unlimited Highlight jobs a month, videos up to 30 min',
    );
  });

  it('writes hours and minutes for a long limit', () => {
    expect(buildHighlightPlanLine(PLUS, t, 'en')).toBe(
      '40 Highlight jobs a month, videos up to 1 hr 15 min',
    );
  });

  it('is a full sentence in every language: no raw key, no leftover placeholder', () => {
    for (const locale of Object.values(Locale)) {
      const line = buildHighlightPlanLine(FREE, translator(locale), locale);

      expect(line, locale).not.toContain('highlightPlans');
      expect(line, locale).not.toMatch(/[{}]/u);
      expect(line.length, locale).toBeGreaterThan(10);
    }
  });
});

describe('buildHighlightPlanRows', () => {
  const t = translator(Locale.EN);

  it('flags the caller’s plan by slug and takes names from the catalog', () => {
    const rows = buildHighlightPlanRows({
      plans: [FREE, PLUS, UNLIMITED],
      names: planNamesBySlug([{ slug: 'plus', name: 'Plus Plan' }]),
      currentSlug: 'plus',
      t,
      locale: 'en',
    });

    expect(rows.map((row) => [row.slug, row.name, row.isCurrent])).toEqual([
      ['free', 'Free', false],
      ['plus', 'Plus Plan', true],
      ['team', 'Team', false],
    ]);
    expect(rows[1]).toMatchObject({
      jobsPerMonth: '40',
      jobsPerDay: '3',
      longestVideo: '1 hr 15 min',
      clipsPerJob: '30',
      outputQuality: '1080p',
    });
    expect(rows[2]?.jobsPerMonth).toBe('Unlimited');
  });

  it('marks nobody when the caller’s plan has no row (trial, admin) or is unknown', () => {
    for (const currentSlug of ['trial', 'admin', null]) {
      const rows = buildHighlightPlanRows({
        plans: [FREE, PLUS],
        names: new Map(),
        currentSlug,
        t,
        locale: 'en',
      });

      expect(
        rows.some((row) => row.isCurrent),
        String(currentSlug),
      ).toBe(false);
    }
  });
});

describe('highlightPlanDisplayName', () => {
  it('falls back to the capitalized slug when the catalog has no name', () => {
    expect(highlightPlanDisplayName('scale', new Map())).toBe('Scale');
    expect(highlightPlanDisplayName('scale', new Map([['scale', '  ']]))).toBe('Scale');
    expect(highlightPlanDisplayName('scale', new Map([['scale', 'Scale XL']]))).toBe('Scale XL');
  });
});

describe('buildHighlightLimitsSummary', () => {
  const limits = {
    maxSourceSeconds: 45 * 60,
    maxClips: 12,
    maxOutputHeight: 1080,
    concurrentJobs: 1,
    jobsPerDay: 2,
    jobsPerMonth: 20,
    jobsUsedThisMonth: 7,
    minClipMs: 1,
    maxClipMs: 2,
    defaultClipMinMs: 1,
    defaultClipMaxMs: 2,
    minModels: 3,
    maxModels: 5,
    minVisionModels: 0,
    userNoteMaxChars: 1,
  };

  it('says X of N jobs used, the longest video, clips and the daily limit', () => {
    expect(buildHighlightLimitsSummary({ limits, t: translator(Locale.EN), locale: 'en' })).toEqual(
      {
        jobsUsed: '7 of 20 Highlight jobs used this month',
        longestVideo: 'Longest video: 45 min',
        clipsPerJob: 'Up to 12 clips per job',
        jobsPerDay: 'Up to 2 jobs a day',
      },
    );
  });

  it('says there is no monthly limit when jobsPerMonth is null', () => {
    const summary = buildHighlightLimitsSummary({
      limits: { ...limits, jobsPerMonth: null, jobsUsedThisMonth: 1 },
      t: translator(Locale.EN),
      locale: 'en',
    });

    expect(summary.jobsUsed).toBe('1 Highlight job used this month, with no monthly limit');
  });

  it('uses the singular for one clip and one job a day', () => {
    const summary = buildHighlightLimitsSummary({
      limits: { ...limits, maxClips: 1, jobsPerDay: 1 },
      t: translator(Locale.EN),
      locale: 'en',
    });

    expect(summary.clipsPerJob).toBe('Up to 1 clip per job');
    expect(summary.jobsPerDay).toBe('Up to 1 job a day');
  });
});
