import type { HighlightLimitsView, HighlightPlanLimitsView } from '@claw/shared-types';

import type { Locale } from '@/enums/locale.enum';
import type { TranslateFunction } from '@/types/i18n.types';

/** One plan's limits as text, ready for a card or a table row. Every number is `Intl`-formatted. */
export type HighlightPlanLimitsRowView = {
  slug: string;
  name: string;
  isCurrent: boolean;
  jobsPerMonth: string;
  jobsPerDay: string;
  longestVideo: string;
  clipsPerJob: string;
  outputQuality: string;
};

export type HighlightPlanRowsInput = {
  plans: readonly HighlightPlanLimitsView[];
  /** Plan names by slug (the pricing catalog); a slug without a name reads as its capitalized slug. */
  names: ReadonlyMap<string, string>;
  currentSlug: string | null;
  t: TranslateFunction;
  locale: string;
};

/** The four lines the in-app pages show from the caller's own `GET /highlights/config` limits. */
export type HighlightLimitsSummaryView = {
  jobsUsed: string;
  longestVideo: string;
  clipsPerJob: string;
  jobsPerDay: string;
};

export type HighlightLimitsSummaryInput = {
  limits: HighlightLimitsView;
  t: TranslateFunction;
  locale: string;
};

export type HighlightPlanLimitsComponentProps = {
  /** The caller's own limits from `GET /highlights/config`. */
  limits: HighlightLimitsView | undefined;
};

export type HighlightPlanLimitsPricingLineProps = {
  /** This plan's row of the public limits, or undefined when the data is missing. */
  limits: HighlightPlanLimitsView | undefined;
};

/** The "plans compared" disclosure: closed until asked, so nothing is fetched before a click. */
export type UseHighlightPlansComparedResult = {
  isOpen: boolean;
  toggle: () => void;
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
  rows: HighlightPlanLimitsRowView[];
  /** The `/plan` page, in the language of the app. */
  planHref: string;
};

export type UseHighlightPlanLimitsResult = UseHighlightPlansComparedResult & {
  t: TranslateFunction;
  summary: HighlightLimitsSummaryView | null;
};

export type HighlightPlanLimitsSectionProps = {
  /** Null: the route was unreachable, so the page draws no section at all. */
  plans: readonly HighlightPlanLimitsView[] | null;
  names: ReadonlyMap<string, string>;
  locale: Locale;
};

export type HighlightPlansComparedProps = {
  plans: UseHighlightPlanLimitsResult;
};
