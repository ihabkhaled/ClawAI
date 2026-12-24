import { describe, expect, it } from 'vitest';
import { fileTryEndVerdict } from '@claw/shared-entitlements';

import { BusinessException } from '../../../../common/errors';
import { isOurFaultEnd, thrownTryEnd } from '../file-try-end.utility';

describe('how a writing that threw ended (ADR-319)', () => {
  it('is never our fault when the user pressed Stop', () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    expect(thrownTryEnd(abort)).toBe('CANCELLED');
    expect(fileTryEndVerdict(thrownTryEnd(abort))).toBe(false);
  });

  it('is our fault when no model could write', () => {
    const error = new BusinessException('none', 'FILE_GENERATION_CONTENT_FAILED');
    expect(thrownTryEnd(error)).toBe('WRITER_FAILED');
    expect(fileTryEndVerdict('WRITER_FAILED')).toBe(true);
  });

  it('is our fault for anything else that broke here', () => {
    expect(thrownTryEnd(new Error('boom'))).toBe('INTERNAL_ERROR');
    expect(fileTryEndVerdict('INTERNAL_ERROR')).toBe(true);
  });

  it('reads the code before the reason, and a bare reason by itself', () => {
    expect(isOurFaultEnd('HANDED_OVER', 'NO_CONTENT')).toBe(true);
    expect(isOurFaultEnd('HANDED_OVER', 'WRITER_DECLINED')).toBe(false);
    expect(isOurFaultEnd('BUSY', undefined)).toBe(true);
    expect(isOurFaultEnd('CANCELLED', undefined)).toBe(false);
    expect(isOurFaultEnd(null, undefined)).toBe(false);
  });
});
