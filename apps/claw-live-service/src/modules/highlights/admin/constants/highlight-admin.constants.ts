import type { Prisma } from '../../../../generated/prisma';
import type { HighlightAdminUserPlan } from '../types/highlight-admin.types';

/** What the per-user view says while the account service cannot be asked. */
export const HIGHLIGHT_ADMIN_UNKNOWN_PLAN: HighlightAdminUserPlan = {
  planKnown: false,
  planSlug: null,
  accessAllowed: null,
  reason: null,
  limits: null,
};

export const HIGHLIGHT_ADMIN_NOTE_MAX_CHARS = 500;
export const HIGHLIGHT_ADMIN_DAY_MS = 86_400_000;
/** Jobs of one user shown in the per-user view, and the most whose platform cost is added up. */
export const HIGHLIGHT_ADMIN_USER_RECENT_JOBS = 20;
export const HIGHLIGHT_ADMIN_USER_COSTED_JOBS_MAX = 500;

/** Everything an administrator sees of a job: no source URL, title or transcript. */
export const HIGHLIGHT_ADMIN_JOB_SELECT = {
  id: true,
  userId: true,
  status: true,
  currentStage: true,
  progressPercent: true,
  platform: true,
  sourceKind: true,
  durationMs: true,
  chargedMicroUsd: true,
  failureCode: true,
  failureReasons: true,
  createdAt: true,
  finishedAt: true,
} satisfies Prisma.HighlightJobSelect;
