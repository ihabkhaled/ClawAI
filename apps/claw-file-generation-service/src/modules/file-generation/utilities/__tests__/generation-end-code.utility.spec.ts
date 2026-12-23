import { describe, expect, it } from 'vitest';
import { FILE_TRY_END_CODES, fileTryEndVerdict } from '@claw/shared-entitlements';

import { FileGenerationStatus } from '../../../../generated/prisma';
import { GENERATION_FAILURES } from '../../constants/generation-failure.constants';
import { FileRenderErrorCode } from '../../enums/file-render-error-code.enum';
import { generationEndCode } from '../generation-end-code.utility';

// Whose fault an end is lives in one table (@claw/shared-types, ADR-319). This service says codes of its own, and a
// code nobody decided on is never refunded, so each one it can say is listed here with its verdict.
describe('the end codes this service says (ADR-319)', () => {
  it.each([
    [GENERATION_FAILURES.STORAGE_TIMEOUT.code, true],
    [GENERATION_FAILURES.STORAGE_FAILED.code, true],
    [GENERATION_FAILURES.TIMEOUT.code, true],
    [GENERATION_FAILURES.VERIFY_FAILED.code, true],
    [GENERATION_FAILURES.CONVERSION_FAILURE.code, true],
    // The model wrote nothing, or was cut off: the first is ours, the second is the length of the user's request.
    [FileRenderErrorCode.EMPTY_CONTENT, true],
    [FileRenderErrorCode.CONTENT_TRUNCATED, false],
    [FileRenderErrorCode.LIMIT_EXCEEDED, false],
  ])('%s is ours: %s', (code, ours) => {
    expect(fileTryEndVerdict(code)).toBe(ours);
  });

  it('has a verdict in the table for every failure this service stores, so a new one cannot be forgotten', () => {
    for (const { code } of Object.values(GENERATION_FAILURES)) {
      expect(FILE_TRY_END_CODES, code).toHaveProperty(code);
    }
    for (const code of Object.values(FileRenderErrorCode)) {
      expect(FILE_TRY_END_CODES, code).toHaveProperty(code);
    }
  });
});

describe('generationEndCode', () => {
  it('says Stop for a cancelled job whatever it stored', () => {
    expect(
      generationEndCode({ status: FileGenerationStatus.CANCELLED, errorCode: 'TIMEOUT' }),
    ).toBe('CANCELLED');
  });

  it('says the stored error code', () => {
    expect(
      generationEndCode({ status: FileGenerationStatus.FAILED, errorCode: 'SCAN_REFUSED' }),
    ).toBe('SCAN_REFUSED');
  });

  it('says a timeout for a timed-out job with no code, and nothing for a failure with none', () => {
    expect(generationEndCode({ status: FileGenerationStatus.TIMED_OUT, errorCode: null })).toBe(
      'TIMEOUT',
    );
    expect(
      generationEndCode({ status: FileGenerationStatus.FAILED, errorCode: null }),
    ).toBeUndefined();
  });
});
