import { z } from 'zod';

import {
  INCIDENT_FIX_FILE_PATTERN,
  INCIDENT_FIX_FILES_MAX,
  INCIDENT_FIX_SUMMARY_MAX_LENGTH,
  INCIDENT_FIX_TOKEN_PATTERN,
} from '../constants/incident-fix.constants';
import {
  INCIDENT_REASON_MAX_LENGTH,
  INCIDENT_REASON_MIN_LENGTH,
} from '../constants/incident-page.constants';
import { INCIDENT_OPAQUE_ID_PATTERN } from '../constants/incident-event-contract.constants';
import { INCIDENT_KEY_ID_PATTERN } from '../constants/incident-signature.constants';
import { FixRequestResultOutcome, FixReviewDecision } from '../enums/incident-fix.enum';

const changedFileSchema = z
  .string()
  .regex(INCIDENT_FIX_FILE_PATTERN)
  .refine((path) => !path.startsWith('/') && !path.split('/').includes('..'));

/** `POST /internal/incident-fixes/claim`. */
export const fixClaimSchema = z.strictObject({
  runnerId: z.string().regex(INCIDENT_OPAQUE_ID_PATTERN),
});

/** `POST /internal/incident-fixes/:id/heartbeat`. */
export const fixHeartbeatSchema = z.strictObject({
  claimToken: z.string().regex(INCIDENT_FIX_TOKEN_PATTERN),
});

/** `POST /internal/incident-fixes/:id/result`. PREPARED needs passing tests and at least one changed file. */
export const fixResultSchema = z
  .strictObject({
    claimToken: z.string().regex(INCIDENT_FIX_TOKEN_PATTERN),
    outcome: z.enum(FixRequestResultOutcome),
    testsPassed: z.boolean(),
    summary: z.string().max(INCIDENT_FIX_SUMMARY_MAX_LENGTH),
    changedFiles: z.array(changedFileSchema).max(INCIDENT_FIX_FILES_MAX),
  })
  .refine(
    (result) =>
      result.outcome !== FixRequestResultOutcome.PREPARED ||
      (result.testsPassed && result.changedFiles.length > 0),
  );

export const fixReviewSchema = z.strictObject({
  decision: z.enum(FixReviewDecision),
  reason: z.string().trim().min(INCIDENT_REASON_MIN_LENGTH).max(INCIDENT_REASON_MAX_LENGTH),
});

export const fixRequestIdParamSchema = z.string().regex(INCIDENT_KEY_ID_PATTERN);

export type FixClaimDto = z.infer<typeof fixClaimSchema>;
export type FixHeartbeatDto = z.infer<typeof fixHeartbeatSchema>;
export type FixResultDto = z.infer<typeof fixResultSchema>;
export type FixReviewDto = z.infer<typeof fixReviewSchema>;
