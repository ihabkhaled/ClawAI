import type { HighlightJobStatus } from '../../../../generated/prisma';
import type { HighlightCostRecordSkip } from '../enums/highlight-cost-record-skip.enum';

/** One claimed cost row with the facts of its job (or of its tombstone, when deleted). */
export type HighlightCostRecordRow = {
  id: string;
  idempotencyKey: string;
  jobId: string;
  provider: string;
  model: string | null;
  costMicroUsd: bigint | null;
  succeeded: boolean;
  estimated: boolean;
  latencyMs: number | null;
  absorbedUserId: string | null;
  unusableReply: boolean;
  createdAt: Date;
  userId: string | null;
  /** Null when the job was deleted. */
  jobStatus: HighlightJobStatus | null;
  failureCode: string | null;
};

/** What the job's credit debits paid, what earlier rows used of it, and this row's kept share. */
export type HighlightCostCreditFacts = { kept: bigint | null; paid: bigint; used: bigint };

export type HighlightCostRecordPlan =
  | { send: true; userId: string; costMicroUsd: number }
  | { send: false; skip: HighlightCostRecordSkip };

/** How long a pass claims, waits and takes. */
export type HighlightCostRecordClaim = {
  take: number;
  settleSeconds: number;
  retrySeconds: number;
};
