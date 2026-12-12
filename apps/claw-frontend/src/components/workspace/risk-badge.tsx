import type { ReactElement } from 'react';

import { RISK_LABEL_KEYS } from '@/constants/ui-text-label.constants';
import { WORKSPACE_RISK_LABEL_STYLES } from '@/constants/workspace-risk-badge.constants';
import { useOptionalTranslation } from '@/hooks/use-optional-translation';
import type { RiskBadgeProps } from '@/types/automation-preference.types';
import { codeLabel } from '@/utilities/code-label.utility';

export function RiskBadge({ label, score, matchedPolicyName }: RiskBadgeProps): ReactElement {
  const t = useOptionalTranslation();
  const style = WORKSPACE_RISK_LABEL_STYLES[label];
  const labelText = codeLabel(RISK_LABEL_KEYS, label, t);
  const display =
    score === null || score === undefined ? labelText : `${labelText} · ${String(score)}`;
  const title =
    matchedPolicyName === null || matchedPolicyName === undefined
      ? t('uiText.riskSummary', { label: labelText })
      : t('uiText.riskSummaryWithPolicy', { label: labelText, policy: matchedPolicyName });
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-xs ${style}`}
      title={title}
      aria-label={title}
    >
      {display}
    </span>
  );
}
