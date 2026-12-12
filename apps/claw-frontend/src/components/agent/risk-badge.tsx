import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import { RISK_BADGE_VARIANTS } from '@/constants/risk-badge.constants';
import { RISK_LABEL_KEYS } from '@/constants/ui-text-label.constants';
import { useOptionalTranslation } from '@/hooks/use-optional-translation';
import type { RiskBadgeProps } from '@/types/device-component.types';
import { codeLabel } from '@/utilities/code-label.utility';

export function RiskBadge({ label, score }: RiskBadgeProps): ReactElement {
  const t = useOptionalTranslation();
  return (
    <Badge variant={RISK_BADGE_VARIANTS[label]} className="font-mono text-xs">
      {codeLabel(RISK_LABEL_KEYS, label, t)} ({score})
    </Badge>
  );
}
