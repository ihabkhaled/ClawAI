import type { HighlightPlanLimitsView } from '@claw/shared-types';

import { useTranslation } from '@/lib/i18n';
import { buildHighlightPlanLine } from '@/utilities/highlight-plan-limits.utility';

/** The plan card's Highlight line, or null while the live limits are missing (no line at all). */
export function usePlanHighlightLine(limits: HighlightPlanLimitsView | undefined): string | null {
  const { t, locale } = useTranslation();
  return limits === undefined ? null : buildHighlightPlanLine(limits, t, locale);
}
