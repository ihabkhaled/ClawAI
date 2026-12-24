import { FileErrorCode, type FileErrorParams } from '@claw/shared-types';

import type { LimitUnit } from '../../../common/enums';
import type { NicheReason } from '../enums/niche.enums';

/** Every expected failure of a niche builder or reader: the engine turns it into a job result. */
export class NicheError extends Error {
  constructor(
    readonly code: FileErrorCode,
    readonly params: FileErrorParams = {},
  ) {
    super(code);
    this.name = 'NicheError';
  }

  static limit(limit: number, got: number, what: LimitUnit): NicheError {
    return new NicheError(FileErrorCode.LIMIT_EXCEEDED, { limit, got, what });
  }

  static corrupt(reason: NicheReason): NicheError {
    return new NicheError(FileErrorCode.SOURCE_CORRUPT, { reason });
  }

  static verify(check: string): NicheError {
    return new NicheError(FileErrorCode.VERIFY_FAILED, { check });
  }

  static failed(reason: NicheReason): NicheError {
    return new NicheError(FileErrorCode.CONVERSION_FAILED, { reason });
  }
}
