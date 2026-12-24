import { FileErrorCode } from '@claw/shared-types';
import { FILE_TRY_END_CODES, fileTryEndVerdict } from '@claw/shared-entitlements';
import { describe, expect, it } from 'vitest';

import { transformEndCode } from '../transform-end-code.utility';

describe('transformEndCode (ADR-319)', () => {
  it("says a refusal of the scanner as the user's own source, which keeps the tokens", () => {
    expect(transformEndCode(FileErrorCode.SCAN_REFUSED)).toBe('SOURCE_SCAN_REFUSED');
    expect(fileTryEndVerdict(transformEndCode(FileErrorCode.SCAN_REFUSED))).toBe(false);
  });

  it.each([
    [FileErrorCode.ENGINE_UNAVAILABLE, true],
    [FileErrorCode.TIMEOUT, true],
    [FileErrorCode.BUSY, true],
    [FileErrorCode.CONVERSION_FAILED, true],
    [FileErrorCode.STORAGE_FAILED, true],
    [FileErrorCode.SOURCE_CORRUPT, false],
    [FileErrorCode.PASSWORD_REQUIRED, false],
    [FileErrorCode.LIMIT_EXCEEDED, false],
    [FileErrorCode.UNSUPPORTED_FORMAT, false],
    [FileErrorCode.PLAN_LIMIT, false],
  ])('passes %s on, and the table says ours: %s', (code, ours) => {
    expect(transformEndCode(code)).toBe(code);
    expect(fileTryEndVerdict(code)).toBe(ours);
  });

  it('never leaves a code the table does not know, whatever a worker says', () => {
    for (const code of Object.values(FileErrorCode)) {
      expect(FILE_TRY_END_CODES, code).toHaveProperty(transformEndCode(code));
    }
  });
});
