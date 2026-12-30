'use client';

import type { ReactElement } from 'react';

import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { DeepResearchPriceRulesProps } from '@/types/pricing-stage.types';
import { deepResearchRuleLines, formatShare } from '@/utilities/deep-research-price-rule.utility';

/**
 * What a Deep research job costs on cancel, per report and per option. One key set for every page; the
 * percentages come from the admin settings, never from the text. Until the newer price rule is in force
 * it says only what a cancel does today: no number, no price and nothing that is not on sale.
 */
export function DeepResearchPriceRules({
  rule,
  className,
}: DeepResearchPriceRulesProps): ReactElement {
  const { t, locale } = useTranslation();
  const title = t(
    rule === null ? 'billing.deepResearchRule.todayTitle' : 'billing.deepResearchRule.title',
  );
  const shares =
    rule === null
      ? undefined
      : {
          fromPercent: formatShare(rule.goodResultBps, locale),
          fullPercent: formatShare(rule.fullPriceBps, locale),
          successPercent: formatShare(rule.deliveredBps, locale),
        };
  const lines = rule === null ? ['billing.deepResearchRule.today'] : deepResearchRuleLines(rule);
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
      {lines.map((key) => (
        <p key={key} className="mt-2">
          {t(key, shares)}
        </p>
      ))}
    </aside>
  );
}
