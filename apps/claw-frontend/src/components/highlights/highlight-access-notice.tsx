import type { ReactElement } from 'react';

import { FeatureGateNotice } from '@/components/feature-access/feature-gate-notice';
import { HighlightGateNotice } from '@/components/highlights/highlight-gate-notice';
import type { HighlightAccessNoticeProps } from '@/types/highlight-component.types';

/**
 * One notice per reason. Role, plan state and "could not check" come from feature access
 * (ADR-242); what is left (the older plan switch) comes from the Highlight config.
 */
export function HighlightAccessNotice({
  access,
  config,
  hasContent,
  t,
}: HighlightAccessNoticeProps): ReactElement | null {
  if (!access.canCreate || access.isUnknown) {
    return <FeatureGateNotice access={access} hasContent={hasContent} t={t} />;
  }
  return config === null ? null : <HighlightGateNotice config={config} t={t} />;
}
