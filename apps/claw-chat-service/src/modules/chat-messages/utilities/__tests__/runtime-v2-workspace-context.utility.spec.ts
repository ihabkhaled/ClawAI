import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../../common/errors';
import { RUNTIME_V2_WORKSPACE_CONTEXT_TOO_LARGE_CODE } from '../../constants/runtime-v2-admission.constants';
import { assertWorkspaceContextWithinLimit } from '../runtime-v2-workspace-context.utility';

describe('assertWorkspaceContextWithinLimit', () => {
  it('accepts a context below and exactly at the limit', () => {
    expect(() => assertWorkspaceContextWithinLimit('abc', 10)).not.toThrow();
    expect(() => assertWorkspaceContextWithinLimit('a'.repeat(10), 10)).not.toThrow();
  });

  it('refuses one byte above the limit with a coded 413', () => {
    let caught: unknown;
    try {
      assertWorkspaceContextWithinLimit('a'.repeat(11), 10);
    } catch (error: unknown) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BusinessException);
    const exception = caught as BusinessException;
    expect(exception.code).toBe(RUNTIME_V2_WORKSPACE_CONTEXT_TOO_LARGE_CODE);
    expect(exception.getStatus()).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
  });

  it('counts multi-byte characters as bytes', () => {
    // Three characters, nine bytes.
    const context = '\u20ac\u20ac\u20ac';
    expect(() => assertWorkspaceContextWithinLimit(context, 9)).not.toThrow();
    expect(() => assertWorkspaceContextWithinLimit(context, 8)).toThrow(BusinessException);
  });
});
