import type { MemoryType } from '../../../generated/prisma';

export type ImportRow = {
  type: MemoryType | string;
  content: string;
  scope?: string;
  scopeRef?: string;
  category?: string;
  tags?: string[];
  pinned?: boolean;
};

export type ImportResult = {
  inserted: number;
  /** Every row not imported: invalid, a duplicate, the redaction marker, failed to create, or left unprocessed after a stop. */
  skipped: number;
  /** The part of `skipped` whose create failed unexpectedly (not invalid, not left unprocessed). */
  failed: number;
  /**
   * What ended the import early: the plan refusal code, or `time_budget` when the time ran out
   * (resend the same file: rows already stored are skipped as `duplicate`). Null when every row
   * was processed.
   */
  stoppedReason: string | null;
  errors: Array<{ index: number; reason: string }>;
};
