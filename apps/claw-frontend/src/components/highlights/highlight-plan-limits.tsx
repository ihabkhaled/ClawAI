import { ChevronDown } from 'lucide-react';

import { HighlightPlansCompared } from '@/components/highlights/highlight-plans-compared';
import { Button } from '@/components/ui/button';
import {
  HIGHLIGHT_PLANS_COMPARED_ID,
  HIGHLIGHT_PLAN_LIMITS_TITLE_ID,
} from '@/constants/highlight-plan-limits.constants';
import { useHighlightPlanLimits } from '@/hooks/highlights/use-highlight-plan-limits';
import { cn } from '@/lib/utils';
import type { HighlightPlanLimitsComponentProps } from '@/types/highlight-plan-limits.types';

/**
 * The caller's Highlight limits ("X of N jobs used this month", the longest video, clips per job,
 * the daily cap) from `GET /highlights/config`, and a disclosure that compares every plan. Drawn
 * only when the config has been read: it never shows a limit it was not given.
 */
export function HighlightPlanLimits({
  limits,
}: HighlightPlanLimitsComponentProps): React.ReactElement | null {
  const plans = useHighlightPlanLimits(limits);
  const { t, summary } = plans;
  if (summary === null) {
    return null;
  }
  return (
    <section
      aria-labelledby={HIGHLIGHT_PLAN_LIMITS_TITLE_ID}
      data-testid="highlight-plan-limits"
      className="border-border bg-card rounded-lg border p-4"
    >
      <p id={HIGHLIGHT_PLAN_LIMITS_TITLE_ID} className="text-start text-sm font-semibold">
        {t('highlightPlans.app.title')}
      </p>
      <ul className="text-muted-foreground mt-2 list-none space-y-1 text-start text-sm">
        <li data-testid="highlight-limit-jobs-used">{summary.jobsUsed}</li>
        <li>{summary.longestVideo}</li>
        <li>{summary.clipsPerJob}</li>
        <li>{summary.jobsPerDay}</li>
      </ul>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="touch:min-h-11 -ms-2 mt-2"
        aria-expanded={plans.isOpen}
        aria-controls={plans.isOpen ? HIGHLIGHT_PLANS_COMPARED_ID : undefined}
        onClick={plans.toggle}
      >
        <ChevronDown
          aria-hidden="true"
          className={cn('me-2 h-4 w-4 transition-transform', plans.isOpen && 'rotate-180')}
        />
        {t('highlightPlans.app.comparedToggle')}
      </Button>
      {plans.isOpen ? <HighlightPlansCompared plans={plans} /> : null}
    </section>
  );
}
