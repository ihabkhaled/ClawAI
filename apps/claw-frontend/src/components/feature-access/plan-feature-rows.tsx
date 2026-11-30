import { Check, Lock } from 'lucide-react';
import type { ReactElement } from 'react';

import { cn } from '@/lib/utils';
import type { PlanFeatureRowsProps } from '@/types/feature-access.types';

/** Live & Videos, Highlight Studio and Thread creation as one plan states them. */
export function PlanFeatureRowList({ rows, t }: PlanFeatureRowsProps): ReactElement | null {
  if (rows.length === 0) {
    return null;
  }
  return (
    <ul className="grid grid-cols-1 gap-2" data-testid="plan-feature-rows">
      {rows.map((row) => (
        <li key={row.feature} className="flex items-start gap-2 text-sm">
          {row.isIncluded ? (
            <Check className="text-success mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Lock className="text-muted-foreground mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className={cn('min-w-0', row.isIncluded ? '' : 'text-muted-foreground')}>
            <span className="font-medium">{t(row.nameKey)}</span>
            {': '}
            {t(row.valueKey, row.valueParams)}
          </span>
        </li>
      ))}
    </ul>
  );
}
