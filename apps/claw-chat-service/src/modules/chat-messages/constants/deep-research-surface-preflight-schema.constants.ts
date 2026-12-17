import { z } from 'zod';

// invariant(wire): the most model runs one request can name: a best of N of 5, a decompose of 5 plus its plan, a chain or pipeline of 5.
const MOST_RUNS = 20;

/** The body of `POST deep-research/surfaces/preflight`: one entry per model run, a model that runs twice listed twice. */
export const DEEP_RESEARCH_SURFACE_PREFLIGHT_SCHEMA = z.object({
  models: z
    .array(
      z.object({
        provider: z.string().min(1).max(50),
        model: z.string().min(1).max(255),
      }),
    )
    .min(1)
    .max(MOST_RUNS),
});
