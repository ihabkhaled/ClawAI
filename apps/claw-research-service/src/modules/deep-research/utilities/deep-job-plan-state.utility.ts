import { DeepResearchDateScope, DeepResearchLanguageScope } from '@claw/shared-types';
import { z } from 'zod';

import { type ResearchJob, ResearchSourceType } from '../../../generated/prisma';
import type { DeepJobPlanState } from '../types/deep-research.types';
import { planDocumentOf } from './deep-plan-document.utility';

const planStateSchema = z.object({
  pending: z.array(z.string()),
  inflight: z.array(z.string()),
  used: z.array(z.string()),
  siteCursor: z.number().int().min(0),
  dryQueries: z.number().int().min(0),
  cachedSearches: z.number().int().min(0),
  providersUsed: z.array(z.string()),
  // Absent on a job started before academic sources existed.
  academicAsked: z.boolean().default(false),
  // The one social round was charged (absent on a job started before it existed).
  socialAsked: z.boolean().default(false),
  socialFollowUp: z.object({ query: z.string(), round: z.number().int().min(1) }).optional(),
  // What the planner said about a queued query (language, country, source type), by query key.
  meta: z
    .record(
      z.string(),
      z.object({
        language: z.string().nullable(),
        country: z.string().nullable(),
        sourceType: z.nativeEnum(ResearchSourceType).nullable(),
      }),
    )
    .default({}),
  languages: z
    .record(
      z.string(),
      z.object({
        sent: z.number().int().min(0),
        answered: z.number().int().min(0),
        found: z.number().int().min(0),
      }),
    )
    .default({}),
  searchUnits: z
    .object({ answered: z.number().int().min(0), failed: z.number().int().min(0) })
    .optional(),
  drySiteQueries: z.number().int().min(0).optional(),
  engines: z
    .record(
      z.string(),
      z.object({
        sent: z.number().min(0),
        answered: z.number().min(0),
        unique: z.number().min(0),
        ms: z.number().min(0),
      }),
    )
    .optional(),
  scope: z
    .object({
      languageScope: z.enum(DeepResearchLanguageScope).optional(),
      languages: z.array(z.string()).optional(),
      dateScope: z.enum(DeepResearchDateScope).optional(),
      dateFrom: z.string().optional(),
      dateTo: z.string().optional(),
    })
    .optional(),
  replan: z.object({ gapRounds: z.number().int().min(0) }).optional(),
  optionWork: z
    .record(
      z.string(),
      z.object({
        units: z.array(
          z.object({
            queries: z.array(z.object({ query: z.string(), language: z.string().nullable() })),
            answered: z.number().int().min(0),
            failed: z.number().int().min(0),
          }),
        ),
        started: z.number().int().min(0),
        done: z.number().int().min(0),
        failed: z.number().int().min(0),
        ended: z.boolean(),
        languages: z.array(z.string()),
      }),
    )
    .optional(),
});

export const emptyPlanState = (): DeepJobPlanState => ({
  pending: [],
  inflight: [],
  used: [],
  siteCursor: 0,
  dryQueries: 0,
  cachedSearches: 0,
  providersUsed: [],
  academicAsked: false,
  socialAsked: false,
  meta: {},
  languages: {},
});

/**
 * The state of a job its owner pointed at something else: the searches still waiting are dropped, everything already
 * searched stays known, and the job plans once more. The dry count starts again, because the new questions are new.
 */
export function redirectedPlanState(
  job: Pick<ResearchJob, 'planState' | 'researchPlan'>,
): DeepJobPlanState {
  const { socialFollowUp: _followUp, ...state } = planStateOf(job.planState);
  return {
    ...state,
    pending: [],
    inflight: [],
    dryQueries: 0,
    drySiteQueries: 0,
    replan: {
      gapRounds: planDocumentOf(job.researchPlan)?.gapRounds ?? state.replan?.gapRounds ?? 0,
    },
  };
}

/** The stored JSON as a plan state; a row that cannot be read gives an empty one. */
export function planStateOf(stored: unknown): DeepJobPlanState {
  const parsed = planStateSchema.safeParse(stored);
  return parsed.success ? parsed.data : emptyPlanState();
}

/**
 * Takes up to `room` queries to search. Queries a dead worker left in flight go
 * first; they were charged once and are charged again, so the cap still holds.
 */
export function takeQueries(
  state: DeepJobPlanState,
  room: number,
): { state: DeepJobPlanState; taken: string[] } {
  const queue = [...state.inflight, ...state.pending];
  const taken = queue.slice(0, room);
  return { taken, state: { ...state, inflight: taken, pending: queue.slice(taken.length) } };
}
