import type {
  HighlightModelAdmissionView,
  HighlightPlanPolicy,
  HighlightPolicyConfig,
} from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightEstimate } from '../../contracts/types/highlight-charge.types';
import type { HighlightProbeClaims } from '../../contracts/types/highlight-media.types';
import type { ActiveHighlightPolicy } from '../../contracts/types/highlight-policy.types';
import type {
  highlightAttestRightsBodySchema,
  highlightCreateJobBodySchema,
  highlightEstimateBodySchema,
  highlightJobListQuerySchema,
  highlightModelEligibilityBodySchema,
  highlightResumeBodySchema,
  highlightSettingsSchema,
} from '../dto/highlight-job.dto';

export type HighlightModelEligibilityBody = z.infer<typeof highlightModelEligibilityBodySchema>;

export type HighlightJobListQuery = z.infer<typeof highlightJobListQuerySchema>;
/** The owner-facing Active/Previous tabs; absent keeps `listOwned`'s pre-existing behaviour. */
export type HighlightJobListScope = NonNullable<HighlightJobListQuery['scope']>;
export type HighlightSettingsBody = z.infer<typeof highlightSettingsSchema>;
export type HighlightEstimateBody = z.infer<typeof highlightEstimateBodySchema>;
export type HighlightCreateJobBody = z.infer<typeof highlightCreateJobBodySchema>;
export type HighlightResumeBody = z.infer<typeof highlightResumeBodySchema>;
export type HighlightAttestRightsBody = z.infer<typeof highlightAttestRightsBodySchema>;

/** The caller's plan under one policy version. */
export type HighlightCallerPlan = {
  policy: ActiveHighlightPolicy;
  /** Null when the account has no plan: the disabled default plan applies. */
  planSlug: string | null;
  plan: HighlightPlanPolicy;
};

/** A checked, priced request: what an estimate shows and what a job is created from. */
export type HighlightQuote = {
  claims: HighlightProbeClaims;
  settings: HighlightSettingsBody & { userNote: string | null };
  admissions: HighlightModelAdmissionView[];
  estimate: HighlightEstimate;
};

export type HighlightSettingsCheck = {
  settings: HighlightSettingsBody;
  config: HighlightPolicyConfig;
  plan: HighlightPlanPolicy;
  sourceDurationMs: number;
};

export type HighlightCreateCommand = {
  userId: string;
  idempotencyKey: string | undefined;
  body: HighlightCreateJobBody;
  acceptLanguage: string | undefined;
};

export type HighlightAttestCommand = {
  userId: string;
  jobId: string;
  body: HighlightAttestRightsBody;
  acceptLanguage: string | undefined;
};
