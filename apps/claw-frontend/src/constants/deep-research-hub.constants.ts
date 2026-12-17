import { CheckCircle2, CircleAlert, CircleDashed } from 'lucide-react';

import { DeepResearchHubCheckState } from '@/enums/deep-research.enum';
import {
  ASSISTANT_MODEL_ROLE_DEEP_RESEARCH_WRITER,
  ASSISTANT_MODEL_ROLE_RESEARCH_NOTES,
  ASSISTANT_MODEL_ROLE_RESEARCH_PLANNER,
} from '@/types/smart-router-admin.types';

/** The registry key of the price of a job beyond the plan (auth-service). */
export const DEEP_RESEARCH_PRICE_SETTING_KEY = 'auth.deepResearchOveragePriceMicroUsd';

/** The platform setting that shows the Deep research line on plans and pricing (auth-service `SystemSetting`). */
export const DEEP_RESEARCH_PUBLIC_SETTING_KEY = 'deep_research.public';

/** The model roles Deep research needs a model for. The three are read separately and counted. */
export const DEEP_RESEARCH_MODEL_ROLES: readonly string[] = [
  ASSISTANT_MODEL_ROLE_RESEARCH_PLANNER,
  ASSISTANT_MODEL_ROLE_RESEARCH_NOTES,
  ASSISTANT_MODEL_ROLE_DEEP_RESEARCH_WRITER,
];

/** The registry scopes the hub counts. */
export const DEEP_RESEARCH_REGISTRY_SCOPES = { price: 'auth', research: 'research' } as const;

/** The icon of each readiness state. */
export const DEEP_RESEARCH_CHECK_ICONS = {
  [DeepResearchHubCheckState.OK]: CheckCircle2,
  [DeepResearchHubCheckState.TODO]: CircleAlert,
  [DeepResearchHubCheckState.UNKNOWN]: CircleDashed,
} as const;

/** The colour of each readiness state. */
export const DEEP_RESEARCH_CHECK_COLORS: Record<DeepResearchHubCheckState, string> = {
  [DeepResearchHubCheckState.OK]: 'text-success',
  [DeepResearchHubCheckState.TODO]: 'text-destructive',
  [DeepResearchHubCheckState.UNKNOWN]: 'text-muted-foreground',
};
