import { z } from 'zod';

import type { ResearchJob } from '../../../generated/prisma';
import type { DeepPlanDraft, DeepResearchPlanDocument } from '../types/deep-planner.types';

const queryShape = z.object({
  query: z.string(),
  language: z.string().nullable(),
  country: z.string().nullable(),
  sourceType: z.string().nullable(),
  subQuestion: z.number().int().nullable(),
  origin: z.enum(['MODEL', 'CODE', 'CATALOG', 'GAP']),
});

const documentShape = z.object({
  version: z.literal(1),
  source: z.enum(['MODEL', 'CODE']),
  language: z.string(),
  subQuestions: z.array(z.string()),
  queries: z.array(queryShape),
  reserve: z.array(queryShape).default([]),
  languages: z.array(z.string()),
  countries: z.array(z.string()),
  dateHint: z
    .object({
      recency: z.enum(['day', 'week', 'month', 'year', 'all']),
      eventDate: z.string().nullable(),
    })
    .optional(),
  catalogSites: z.array(
    z.object({
      domain: z.string(),
      country: z.string().nullable(),
      feedUrl: z.string().nullable(),
      ownershipLabel: z.string(),
    }),
  ),
  scheduled: z.number().int().min(0),
  gapRounds: z.number().int().min(0),
  rounds: z
    .array(z.object({ sites: z.number(), conflicts: z.number(), weak: z.number() }))
    .optional(),
  handover: z
    .object({
      requestedAt: z.string(),
      publishAttempts: z.number().int().min(0),
      lastPublishAttemptAt: z.string().nullable(),
      publishedAt: z.string().nullable(),
      lastProgressAt: z.string().nullable().optional(),
      lastCallAt: z.string().nullable().optional(),
    })
    .nullable(),
});

/** The stored `researchPlan` as a document; null when the column is empty or unreadable. */
export function planDocumentOf(stored: unknown): DeepResearchPlanDocument | null {
  const parsed = documentShape.safeParse(stored);
  return parsed.success ? (parsed.data as DeepResearchPlanDocument) : null;
}

/** True once the writer was asked for what it has: the job ends soon, so it starts no other model call. */
export function isPastLastCall(job: Pick<ResearchJob, 'researchPlan'>): boolean {
  return Boolean(planDocumentOf(job.researchPlan)?.handover?.lastCallAt);
}

/** A vetted draft as the first stored document. */
export function documentFromDraft(
  draft: DeepPlanDraft,
  extra: Pick<DeepResearchPlanDocument, 'catalogSites' | 'scheduled' | 'queries' | 'reserve'>,
): DeepResearchPlanDocument {
  return { ...draft, ...extra, gapRounds: 0, handover: null };
}
