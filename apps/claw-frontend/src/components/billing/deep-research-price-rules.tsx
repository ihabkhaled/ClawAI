'use client';

import type { ReactElement } from 'react';

import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { DeepResearchPriceRulesProps } from '@/types/pricing-stage.types';
import { deepResearchRuleLines, formatShare } from '@/utilities/deep-research-price-rule.utility';

/**
 * What a Deep research job costs on cancel and per option. One key set for every page; the two
 * percentages come from the admin settings, never from the text. Draws nothing until the rule is in force.
 */
export function DeepResearchPriceRules({
  rule,
  className,
}: DeepResearchPriceRulesProps): ReactElement | null {
  const { t, locale } = useTranslation();
  if (rule === null) {
    return null;
  }
  const title = t('billing.deepResearchRule.title');
  const shares = {
    fromPercent: formatShare(rule.goodResultBps, locale),
    fullPercent: formatShare(rule.fullPriceBps, locale),
  };
  return (
    <aside
      aria-label={title}
      data-testid="deep-research-price-rules"
      className={cn(
        'border-border bg-muted/30 text-muted-foreground w-full rounded-lg border p-4 text-start text-sm leading-relaxed',
        className,
      )}
    >
      <p className="text-foreground font-semibold">{title}</p>
      {deepResearchRuleLines(rule).map((key) => (
        <p key={key} className="mt-2">
          {t(key, shares)}
        </p>
      ))}
    </aside>
  );
}
