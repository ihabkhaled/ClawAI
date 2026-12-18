import { z } from 'zod';

/**
 * `POST internal/chat/deep-research/preflight`: research-service asks, before it admits a start from the page or the
 * API, whether the user's own allowance and plan can pay for the report the chosen model will write (rule 46).
 */
export const internalDeepResearchPreflightSchema = z.object({
  userId: z.string().min(1).max(64),
  provider: z.string().min(1).max(50),
  model: z.string().min(1).max(255),
});

export type InternalDeepResearchPreflightDto = z.infer<typeof internalDeepResearchPreflightSchema>;
