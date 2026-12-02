import type { HighlightLimitsView } from '@claw/shared-types';

import { useHighlightPlansCompared } from '@/hooks/highlights/use-highlight-plans-compared';
import { useTranslation } from '@/lib/i18n';
import type { UseHighlightPlanLimitsResult } from '@/types/highlight-plan-limits.types';
import { buildHighlightLimitsSummary } from '@/utilities/highlight-plan-limits.utility';

/** The Highlight limits block of the app: the caller's own numbers plus the plans compared. */
export function useHighlightPlanLimits(
  limits: HighlightLimitsView | undefined,
): UseHighlightPlanLimitsResult {
  const { t, locale } = useTranslation();
  const compared = useHighlightPlansCompared(t, locale);
  return {
    ...compared,
    t,
    summary: limits === undefined ? null : buildHighlightLimitsSummary({ limits, t, locale }),
  };
}
