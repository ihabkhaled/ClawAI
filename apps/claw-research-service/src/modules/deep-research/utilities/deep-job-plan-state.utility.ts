import { z } from 'zod';

import type { DeepJobPlanState } from '../types/deep-research.types';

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
});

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
