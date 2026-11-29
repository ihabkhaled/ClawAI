import type { Prisma } from '../../../../generated/prisma';

export const HIGHLIGHT_ADMIN_NOTE_MAX_CHARS = 500;
export const HIGHLIGHT_ADMIN_DAY_MS = 86_400_000;

/** Everything an administrator sees of a job: no source URL, title or transcript. */
export const HIGHLIGHT_ADMIN_JOB_SELECT = {
  id: true,
  userId: true,
  status: true,
  currentStage: true,
  progressPercent: true,
  platform: true,
  durationMs: true,
  chargedMicroUsd: true,
  failureCode: true,
  createdAt: true,
  finishedAt: true,
} satisfies Prisma.HighlightJobSelect;
