import { FileErrorCode } from '@claw/shared-types';

import type { LimitUnit } from '../../../common/enums';
import { TranslationReason } from '../enums/document-translation.enums';

export class TranslationError extends Error {
  constructor(
    readonly code: FileErrorCode,
    readonly reason: TranslationReason,
    readonly params: Record<string, string | number> = {},
  ) {
    super(`${code}:${reason}`);
    this.name = 'TranslationError';
  }

  static limit(limit: number, got: number, what: LimitUnit): TranslationError {
    return new TranslationError(FileErrorCode.LIMIT_EXCEEDED, TranslationReason.TOO_LARGE, {
      limit,
      got,
      what,
    });
  }

  static corrupt(reason: TranslationReason = TranslationReason.INVALID_FILE): TranslationError {
    return new TranslationError(FileErrorCode.SOURCE_CORRUPT, reason);
  }

  static verify(reason: TranslationReason, count = 0): TranslationError {
    return new TranslationError(FileErrorCode.VERIFY_FAILED, reason, { count });
  }
}
