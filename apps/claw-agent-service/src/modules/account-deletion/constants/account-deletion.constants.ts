import type { Prisma } from '../../../generated/prisma';
import type { OrganizationDeparture } from '../types/account-deletion.types';

/** Rows handled per query. One huge account is purged in many short statements, never one long one. */
export const ACCOUNT_DELETION_BATCH_SIZE = 500;

/** Safety cap on loop turns per table. Hitting it throws, so the broker retries the rest. */
export const ACCOUNT_DELETION_MAX_BATCHES = 2000;

/** Reason stored on the short-lived revocation key of a device removed with its account. */
export const ACCOUNT_DELETION_DEVICE_REVOKE_REASON = 'account_deleted';

/** Keys fetched per SCAN turn, and the most turns one scan may take before it gives up. */
export const ACCOUNT_DELETION_SCAN_COUNT = 200;
export const ACCOUNT_DELETION_SCAN_MAX_TURNS = 1000;

/** A departure that found nothing to do: already handled, or the organization is gone. */
export const ORGANIZATION_DEPARTURE_ABSENT: OrganizationDeparture = {
  outcome: 'absent',
  policies: 0,
};

/** Longest-standing first; the id breaks a tie so every replica picks the same person. */
export const ORGANIZATION_LONGEST_STANDING: Prisma.OrganizationMemberOrderByWithRelationInput[] = [
  { createdAt: 'asc' },
  { id: 'asc' },
];
