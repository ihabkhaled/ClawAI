import { type FileFormat } from '../../../generated/prisma';

/** How long saving may take: one try, all tries together, and the pause between two. */
export type StoreLimits = { attemptMs: number; waitMs: number; retryMs: number };

export type StoreFileParams = {
  userId: string;
  filename: string;
  format: FileFormat;
  buffer: Buffer;
  expiresAt: Date;
  /** The same for every try of one store: file-service answers a repeat with the file it already keeps. */
  idempotencyKey: string;
  limits: StoreLimits;
  /** Aborts with the job. */
  signal: AbortSignal;
};
