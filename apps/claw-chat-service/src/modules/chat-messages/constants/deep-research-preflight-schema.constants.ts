import { z } from 'zod';

/** The body of `POST deep-research/preflight`: the model the user picked. */
export const DEEP_RESEARCH_PREFLIGHT_SCHEMA = z.object({
  provider: z.string().min(1).max(50),
  model: z.string().min(1).max(255),
  // The smaller report the user chose when the full one does not fit their allowance (N1).
  smallerReport: z.boolean().optional(),
});

/** A chat or job id in a route path. */
export const DEEP_RESEARCH_ID_SCHEMA = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u);
