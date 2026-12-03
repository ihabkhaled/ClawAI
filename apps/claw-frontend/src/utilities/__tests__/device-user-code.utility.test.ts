import { describe, expect, it } from 'vitest';

import { normalizeDeviceUserCode } from '@/utilities/device-user-code.utility';

describe('normalizeDeviceUserCode', () => {
  it('keeps a well-formed code and cleans its case and edges', () => {
    expect(normalizeDeviceUserCode('ABCD-EFGH')).toBe('ABCD-EFGH');
    expect(normalizeDeviceUserCode('  ab12-cd34\n')).toBe('AB12-CD34');
  });

  it.each([
    [null],
    [''],
    ['   '],
    ['ABCDEFGH'],
    ['ABC-EFGH'],
    ['ABCD-EFGHI'],
    ['ABCD-EFG!'],
    ['ABCD_EFGH'],
    ['ABCD-EFGH ABCD-EFGH'],
    ['\u202EABCD-EFGH'],
    ['ABCD-EFGH\u202E'],
    ['AB\u200BCD-EFGH'],
    ['<b>ABCD-EFGH</b>'],
    ['A'.repeat(5000)],
    ['ABCD-EFGH\nABCD-EFGH'],
  ])('rejects %j', (raw) => {
    expect(normalizeDeviceUserCode(raw)).toBeNull();
  });
});
