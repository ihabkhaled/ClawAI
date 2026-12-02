import type { HighlightPlanLimitsView } from '@claw/shared-types';

import { HIGHLIGHT_PLANS_API } from '@/constants/highlight-plan-limits.constants';
import { apiClient } from '@/services/shared/api-client';
import { parseHighlightPlanLimits } from '@/utilities/highlight-plan-limits.utility';

/** The public Highlight limits of every plan (`GET /highlights/plans`, no sign-in needed). */
export const highlightPlansRepository = {
  /** The rows that can be shown. An empty or unreadable answer is an error, never a made-up table. */
  async list(): Promise<HighlightPlanLimitsView[]> {
    const response = await apiClient.get<unknown>(HIGHLIGHT_PLANS_API);
    const plans = parseHighlightPlanLimits(response.data);
    if (plans === null) {
      throw new Error('The Highlight plan limits could not be read.');
    }
    return plans;
  },
};
