'use client';

import { Clapperboard } from 'lucide-react';

import { usePlanHighlightLine } from '@/hooks/marketing/use-plan-highlight-line';
import type { HighlightPlanLimitsPricingLineProps } from '@/types/highlight-plan-limits.types';

/** One Highlight Studio line on a plan card, from the live policy. No limits, no line. */
export function PlanHighlightLine({
  limits,
}: HighlightPlanLimitsPricingLineProps): React.ReactElement | null {
  const line = usePlanHighlightLine(limits);
  if (line === null) {
    return null;
  }
  return (
    <p
      data-testid="plan-highlight-line"
      className="text-muted-foreground flex items-start gap-2 text-xs"
    >
      <Clapperboard aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 text-start">{line}</span>
    </p>
  );
}
