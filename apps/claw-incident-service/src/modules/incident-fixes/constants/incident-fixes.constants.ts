/** Prisma's code for a broken unique index: here, a second CLAIMED row or a second request for one incident. */
export const PRISMA_UNIQUE_VIOLATION = 'P2002';

export const FIX_EVIDENCE_SELECT = {
  errorCode: true,
  toolName: true,
  operationClass: true,
  stackFingerprint: true,
  sanitizedMessage: true,
  logTail: true,
} as const;
