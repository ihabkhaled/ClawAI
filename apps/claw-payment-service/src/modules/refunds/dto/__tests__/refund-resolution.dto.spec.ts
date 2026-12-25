import { describe, expect, it } from 'vitest';

import { refundResolutionSchema } from '../refund-resolution.dto';

const parse = (value: object): boolean => refundResolutionSchema.safeParse(value).success;

describe('refundResolutionSchema', () => {
  it('needs the gateway reference only for a refunded outcome', () => {
    expect(parse({ outcome: 'REFUNDED', note: 'checked' })).toBe(false);
    expect(parse({ outcome: 'REFUNDED', providerReference: 'TX-1', note: 'checked' })).toBe(true);
    expect(parse({ outcome: 'NOT_REFUNDED', note: 'checked' })).toBe(true);
  });

  it('always needs a note and takes nothing else', () => {
    expect(parse({ outcome: 'NOT_REFUNDED', note: '  ' })).toBe(false);
    expect(parse({ outcome: 'NOT_REFUNDED', note: 'checked', amountMinor: 1 })).toBe(false);
    expect(parse({ outcome: 'SEND', note: 'checked' })).toBe(false);
  });
});
