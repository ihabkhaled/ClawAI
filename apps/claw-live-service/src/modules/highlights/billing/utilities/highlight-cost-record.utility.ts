import { createHash } from 'node:crypto';

import { HighlightJobStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_USER_CAUSED_FAILURE_CODES } from '../../contracts/constants/highlight-monthly-quota.constants';
import { HIGHLIGHT_PLATFORM_PICK_KEY_PREFIX } from '../../models/constants/highlight-models.constants';
import {
  HIGHLIGHT_COST_MONTH_START_GRACE_MS,
  HIGHLIGHT_COST_REQUEST_ID_MAX,
  HIGHLIGHT_COST_REQUEST_ID_PREFIX,
  HIGHLIGHT_COST_SPEECH_KEY_PREFIX,
} from '../constants/highlight-cost-record.constants';
import { HighlightCostRecordSkip } from '../enums/highlight-cost-record-skip.enum';
import type {
  HighlightCostCreditFacts,
  HighlightCostRecordPlan,
  HighlightCostRecordRow,
} from '../types/highlight-cost-record.types';

/** One id per row, forever: the row's own key, hashed only when the prefixed form is too long. */
export function highlightCostRequestId(idempotencyKey: string): string {
  const plain = `${HIGHLIGHT_COST_REQUEST_ID_PREFIX}${idempotencyKey}`;
  if (plain.length <= HIGHLIGHT_COST_REQUEST_ID_MAX) return plain;
  const digest = createHash('sha256').update(idempotencyKey).digest('hex');
  return `${HIGHLIGHT_COST_REQUEST_ID_PREFIX}${digest}`;
}

/** A job that failed for a reason that is not the caller's own doing (a deleted one by its tombstone). */
function failedByUs(row: HighlightCostRecordRow): boolean {
  const failed =
    row.jobStatus === HighlightJobStatus.FAILED ||
    (row.jobStatus === null && row.failureCode !== null);
  return failed && !HIGHLIGHT_USER_CAUSED_FAILURE_CODES.includes(row.failureCode ?? '');
}

/** Not final: unknown, a bounded estimate, or a reservation no answer ever replaced. */
function costUnknown(row: HighlightCostRecordRow): boolean {
  if (row.costMicroUsd === null || row.estimated) return true;
  const isSpeech = row.idempotencyKey.startsWith(HIGHLIGHT_COST_SPEECH_KEY_PREFIX);
  return !isSpeech && !row.succeeded && row.latencyMs === null;
}

/** Whether a claimed row is sent, and why not. */
export function planHighlightCostRecord(row: HighlightCostRecordRow): HighlightCostRecordPlan {
  const skip = (reason: HighlightCostRecordSkip): HighlightCostRecordPlan => ({
    send: false,
    skip: reason,
  });
  if (failedByUs(row)) return skip(HighlightCostRecordSkip.OUR_FAULT);
  if (row.idempotencyKey.startsWith(HIGHLIGHT_PLATFORM_PICK_KEY_PREFIX) && row.succeeded) {
    return skip(HighlightCostRecordSkip.SUCCESSFUL_PICK);
  }
  if (costUnknown(row)) return skip(HighlightCostRecordSkip.COST_UNKNOWN);
  // A reply our own output limit cut off (ADR-305): attributed to the user, but no strike of the model.
  if (row.absorbedUserId !== null && !row.unusableReply) {
    return skip(HighlightCostRecordSkip.OUR_FAULT);
  }
  if (row.costMicroUsd === 0n) return skip(HighlightCostRecordSkip.NO_COST);
  if (row.userId === null) return skip(HighlightCostRecordSkip.NO_USER);
  return { send: true, userId: row.userId, costMicroUsd: Number(row.costMicroUsd) };
}

/** The part of a cost the job's credit still pays: never more than is left, never below nothing. */
export function highlightCostCovered(cost: bigint, credit: HighlightCostCreditFacts): bigint {
  const left = credit.paid > credit.used ? credit.paid - credit.used : 0n;
  return left < cost ? left : cost;
}

/** True when an out-of-period refusal is only our clocks differing just after a new month began. */
export function isMonthStartRefusal(occurredAt: Date, now: Date): boolean {
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  return (
    now.getTime() - monthStart < HIGHLIGHT_COST_MONTH_START_GRACE_MS &&
    occurredAt.getTime() >= monthStart
  );
}
