import { useMemo } from 'react';

import { RESEARCH_SETTINGS_SCOPE } from '@/constants/plan.constants';
import { useRegistrySettings } from '@/hooks/admin/use-registry-settings';
import type { DeepResearchSizeFacts } from '@/types/plan.types';
import { buildDeepResearchSizeFacts } from '@/utilities/deep-research-size-facts.utility';

/**
 * What Standard and Large mean today for the plan form, from `GET /admin/research/tunable-settings`.
 * Null until it loads, and for anyone who may not read it: the form then shows plain help text.
 */
export function useDeepResearchSizeFacts(enabled: boolean): DeepResearchSizeFacts | null {
  const { items } = useRegistrySettings(RESEARCH_SETTINGS_SCOPE, enabled);
  return useMemo(() => buildDeepResearchSizeFacts(items), [items]);
}
