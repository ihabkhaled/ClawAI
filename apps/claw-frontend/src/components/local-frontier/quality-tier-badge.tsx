'use client';

import { QUALITY_TIER_BADGE } from '@/constants/local-frontier.constants';
import { useOptionalTranslation } from '@/hooks/use-optional-translation';
import { cn } from '@/lib/utils';
import type { QualityTierBadgeProps } from '@/types/local-frontier-ui.types';

export function QualityTierBadge({ tier, label }: QualityTierBadgeProps): React.ReactElement {
  const t = useOptionalTranslation();
  const tone = QUALITY_TIER_BADGE[tier] ?? QUALITY_TIER_BADGE['BALANCED'];
  return (
    <span
      className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium', tone)}
      aria-label={t('uiText.qualityTierLabel', { label })}
    >
      {label}
    </span>
  );
}
