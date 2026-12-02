import type { HighlightPlanLimitsView } from '@claw/shared-types';

import {
  HIGHLIGHT_MINUTES_PER_HOUR,
  HIGHLIGHT_OUTPUT_HEIGHT_SUFFIX,
  HIGHLIGHT_SECONDS_PER_MINUTE,
} from '@/constants/highlight-plan-limits.constants';
import type {
  HighlightLimitsSummaryInput,
  HighlightLimitsSummaryView,
  HighlightPlanLimitsRowView,
  HighlightPlanRowsInput,
} from '@/types/highlight-plan-limits.types';
import type { TranslateFunction } from '@/types/i18n.types';
import { pluralText } from '@/utilities/plural-text.utility';

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}

/** The monthly cap: a whole number from 0, or null for no cap. Undefined when it is neither. */
function readMonthlyJobs(value: unknown): number | null | undefined {
  if (value === null) {
    return null;
  }
  return isWholeNumber(value) && value >= 0 ? value : undefined;
}

function toLimitsView(value: unknown): HighlightPlanLimitsView | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const row = value as Record<string, unknown>;
  const { slug, enabled, jobsPerMonth, jobsPerDay, maxSourceSeconds, maxClips } = row;
  const { maxOutputHeight, concurrentJobs } = row;
  const monthly = readMonthlyJobs(jobsPerMonth);
  if (
    typeof slug !== 'string' ||
    slug === '' ||
    typeof enabled !== 'boolean' ||
    monthly === undefined ||
    !isWholeNumber(jobsPerDay) ||
    !isWholeNumber(maxSourceSeconds) ||
    maxSourceSeconds <= 0 ||
    !isWholeNumber(maxClips) ||
    maxClips <= 0 ||
    !isWholeNumber(maxOutputHeight) ||
    maxOutputHeight <= 0 ||
    !isWholeNumber(concurrentJobs)
  ) {
    return null;
  }
  return {
    slug,
    enabled,
    jobsPerMonth: monthly,
    jobsPerDay,
    maxSourceSeconds,
    maxClips,
    maxOutputHeight,
    concurrentJobs,
  };
}

/**
 * The plans of a `GET /highlights/plans` answer that can be shown, in the server's order. A row
 * with a missing or impossible number is dropped, never repaired, and a disabled plan is dropped
 * (the route omits them already; this is the second lock). Null means there is nothing true to
 * show: the caller draws no numbers at all.
 */
export function parseHighlightPlanLimits(payload: unknown): HighlightPlanLimitsView[] | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const plans = (payload as { plans?: unknown }).plans;
  if (!Array.isArray(plans)) {
    return null;
  }
  const rows = plans
    .map((entry: unknown) => toLimitsView(entry))
    .filter((row): row is HighlightPlanLimitsView => row !== null && row.enabled);
  return rows.length === 0 ? null : rows;
}

/** A whole number in the reader's own digits and grouping. */
export function formatHighlightCount(value: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(value);
}

/**
 * The longest video: minutes under an hour ("30 min"), hours and minutes above ("1 hr 15 min"),
 * built from `Intl` unit formats so every language writes its own unit words. Seconds are rounded
 * DOWN to whole minutes: a limit is never promised longer than it is.
 */
export function formatHighlightDuration(seconds: number, locale: string): string {
  const unit = (value: number, name: Intl.NumberFormatOptions['unit']): string =>
    new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: name,
      unitDisplay: 'short',
      maximumFractionDigits: 0,
    }).format(value);
  const totalMinutes = Math.floor(Math.max(0, seconds) / HIGHLIGHT_SECONDS_PER_MINUTE);
  if (totalMinutes === 0) {
    return unit(Math.max(0, Math.floor(seconds)), 'second');
  }
  const hours = Math.floor(totalMinutes / HIGHLIGHT_MINUTES_PER_HOUR);
  const minutes = totalMinutes % HIGHLIGHT_MINUTES_PER_HOUR;
  const parts = [
    ...(hours > 0 ? [unit(hours, 'hour')] : []),
    ...(minutes > 0 || hours === 0 ? [unit(minutes, 'minute')] : []),
  ];
  return new Intl.ListFormat(locale, { type: 'unit', style: 'narrow' }).format(parts);
}

/** "1080p": a product term, so Latin digits and no grouping whatever the language. */
export function formatHighlightOutputHeight(height: number): string {
  const digits = new Intl.NumberFormat('en-US', { useGrouping: false }).format(height);
  return `${digits}${HIGHLIGHT_OUTPUT_HEIGHT_SUFFIX}`;
}

/**
 * A counted phrase with the language's plural form (`pluralText`), whose `{count}` is the
 * `Intl`-formatted number. Extra whole-number params (`{used}`) are formatted the same way.
 */
export function countedHighlightPhrase(
  t: TranslateFunction,
  locale: string,
  base: string,
  count: number,
  extra: Readonly<Record<string, number>> = {},
): string {
  const formattedExtra = Object.fromEntries(
    Object.entries(extra).map(([name, value]) => [name, formatHighlightCount(value, locale)]),
  );
  const formattingT: TranslateFunction = (key, params) =>
    t(key, {
      ...formattedExtra,
      ...params,
      count: formatHighlightCount(count, locale),
    });
  return pluralText(formattingT, locale, base, count);
}

/** "10 Highlight jobs a month", or the unlimited sentence when the plan has no monthly cap. */
export function describeHighlightMonthlyJobs(
  limits: Pick<HighlightPlanLimitsView, 'jobsPerMonth'>,
  t: TranslateFunction,
  locale: string,
): string {
  return limits.jobsPerMonth === null
    ? t('highlightPlans.unlimitedJobsPerMonth')
    : countedHighlightPhrase(t, locale, 'highlightPlans.jobsPerMonth', limits.jobsPerMonth);
}

/** The pricing-card line: "10 Highlight jobs a month, videos up to 30 min". */
export function buildHighlightPlanLine(
  limits: HighlightPlanLimitsView,
  t: TranslateFunction,
  locale: string,
): string {
  return t('highlightPlans.pricingLine', {
    jobs: describeHighlightMonthlyJobs(limits, t, locale),
    duration: formatHighlightDuration(limits.maxSourceSeconds, locale),
  });
}

/** A slug that has no catalog name reads as itself with a capital: `scale` is "Scale". */
export function highlightPlanDisplayName(slug: string, names: ReadonlyMap<string, string>): string {
  const name = names.get(slug);
  if (name !== undefined && name.trim() !== '') {
    return name;
  }
  return slug === '' ? slug : `${slug.charAt(0).toUpperCase()}${slug.slice(1)}`;
}

/** Every plan's limits as text. The caller's own plan is flagged, never guessed from a name. */
export function buildHighlightPlanRows({
  plans,
  names,
  currentSlug,
  t,
  locale,
}: HighlightPlanRowsInput): HighlightPlanLimitsRowView[] {
  return plans.map((plan) => ({
    slug: plan.slug,
    name: highlightPlanDisplayName(plan.slug, names),
    isCurrent: currentSlug !== null && plan.slug === currentSlug,
    jobsPerMonth:
      plan.jobsPerMonth === null
        ? t('highlightPlans.marketing.unlimited')
        : formatHighlightCount(plan.jobsPerMonth, locale),
    jobsPerDay: formatHighlightCount(plan.jobsPerDay, locale),
    longestVideo: formatHighlightDuration(plan.maxSourceSeconds, locale),
    clipsPerJob: formatHighlightCount(plan.maxClips, locale),
    outputQuality: formatHighlightOutputHeight(plan.maxOutputHeight),
  }));
}

/** The caller's own limits (`GET /highlights/config`) in four sentences. */
export function buildHighlightLimitsSummary({
  limits,
  t,
  locale,
}: HighlightLimitsSummaryInput): HighlightLimitsSummaryView {
  const jobsUsed =
    limits.jobsPerMonth === null
      ? countedHighlightPhrase(
          t,
          locale,
          'highlightPlans.app.jobsUsedUnlimited',
          limits.jobsUsedThisMonth,
        )
      : countedHighlightPhrase(t, locale, 'highlightPlans.app.jobsUsed', limits.jobsPerMonth, {
          used: limits.jobsUsedThisMonth,
        });
  return {
    jobsUsed,
    longestVideo: t('highlightPlans.app.longestVideo', {
      duration: formatHighlightDuration(limits.maxSourceSeconds, locale),
    }),
    clipsPerJob: countedHighlightPhrase(
      t,
      locale,
      'highlightPlans.app.clipsPerJob',
      limits.maxClips,
    ),
    jobsPerDay: countedHighlightPhrase(
      t,
      locale,
      'highlightPlans.app.jobsPerDay',
      limits.jobsPerDay,
    ),
  };
}

/** The slug → name map of the pricing catalog, for `highlightPlanDisplayName`. */
export function planNamesBySlug(
  plans: ReadonlyArray<{ slug: string; name: string }> | null | undefined,
): Map<string, string> {
  return new Map((plans ?? []).map((plan) => [plan.slug, plan.name]));
}
