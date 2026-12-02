import type { HighlightEstimateResponse } from '@claw/shared-types';

import type { TranslateFunction } from '@/types';
import { formatHighlightTokens } from '@/utilities/highlight-format.utility';

/** What the job uses of the user's daily AI tokens: a figure, never a price (ADR-257). */
export function HighlightDailyTokensNote({
  estimate,
  t,
  locale,
}: {
  estimate: HighlightEstimateResponse;
  t: TranslateFunction;
  locale: string;
}): React.ReactElement | null {
  if (estimate.dailyTokensEstimate === undefined) {
    return null;
  }
  return (
    <p className="text-muted-foreground text-xs" data-testid="highlight-daily-tokens">
      {t('highlights.estimate.dailyTokens', {
        tokens: formatHighlightTokens(estimate.dailyTokensEstimate, locale),
      })}
    </p>
  );
}
