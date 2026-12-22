import type { HighlightPublishSchedule, HighlightVisibility } from '@claw/shared-types';

import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import type {
  HighlightNewPublication,
  HighlightPublicationFence,
  HighlightPublicationPatch,
} from './highlight-publication.types';

/** The policy's schedule settings, each with its default applied (ADR-313). */
export type HighlightScheduleLimits = {
  maxGapMinutes: number;
  minLeadMinutes: number;
  lateLeadMinutes: number;
  maxDaysAhead: number;
};

/** A requested schedule with the times it gives, one per published clip in job clip order. */
export type HighlightScheduleCheck = {
  schedule: HighlightPublishSchedule;
  visibility: HighlightVisibility;
  times: readonly Date[];
  limits: HighlightScheduleLimits;
  now: Date;
};

/** The uploads of one scheduled request, all of one channel. */
export type HighlightSpacedRequest = {
  userId: string;
  accountId: string;
  idempotencyKey: string;
  rows: readonly HighlightNewPublication[];
};

/** A late upload its holder moves; `after` gives the new time from the channel's latest one. */
export type HighlightLateMove = {
  fence: HighlightPublicationFence;
  accountId: string;
  leaseExpiresAt: Date;
  after: (latest: Date | null) => Date;
};

export type HighlightMovedUpload = {
  publishAt: Date;
  uploadSessionCipher: null;
  bytesSent: bigint;
};

/** A retried upload going back to the queue. */
export type HighlightRequeue = {
  row: HighlightPublicationRow;
  accountId: string;
  patch: HighlightPublicationPatch;
  after: (latest: Date | null) => Date;
};

/** What a scheduled upload stores. */
export type HighlightScheduleColumns = {
  publishAt: Date;
  scheduleGapMinutes: number;
  scheduleHash: string | null;
};
