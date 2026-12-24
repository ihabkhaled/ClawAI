import { FileErrorCode, type FileErrorParams } from '@claw/shared-types';

import type { MailMergeReason } from './mail-merge.enum';

/** An expected failure: the engine turns it into `{ ok: false }` or a missed row. */
export class MailMergeError extends Error {
  readonly params: FileErrorParams;

  constructor(
    readonly errorCode: FileErrorCode,
    reason: MailMergeReason | null,
    extra: FileErrorParams = {},
  ) {
    super(errorCode);
    this.name = 'MailMergeError';
    this.params = reason === null ? extra : { ...extra, reason };
  }
}

/** A refusal that carries the number, so the user is told what the limit is. */
export function overLimit(limit: string, got: number, max: number): MailMergeError {
  return new MailMergeError(FileErrorCode.LIMIT_EXCEEDED, null, { limit, got, max });
}
