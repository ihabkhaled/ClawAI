import { describe, expect, it } from 'vitest';

import { FeatureUsageState } from '../../../../generated/prisma';
import { fileTurnVerdict } from '../file-try-turn.utility';

const released = (releaseCode: string | null) => ({
  state: FeatureUsageState.RELEASED,
  releaseCode,
});

describe('fileTurnVerdict: are the model tokens of this turn owed back', () => {
  it('owes nothing for a turn with no slot', () => {
    expect(fileTurnVerdict([])).toBe('NOT_OWED');
  });

  it('refunds a turn whose every slot ended through our fault', () => {
    expect(fileTurnVerdict([released('SCAN_REFUSED')])).toBe('REFUND');
    expect(fileTurnVerdict([released('BUSY'), released('ENGINE_UNAVAILABLE')])).toBe('REFUND');
  });

  it('keeps the tokens when the user pressed Stop, or the file or the limit was theirs', () => {
    for (const code of ['CANCELLED', 'HANDED_OVER', 'SOURCE_CORRUPT', 'PLAN_LIMIT', 'TOO_LONG']) {
      expect(fileTurnVerdict([released(code)]), code).toBe('NOT_OWED');
    }
  });

  it('keeps the tokens when a slot has no end code, so an older caller never refunds by accident', () => {
    expect(fileTurnVerdict([released(null)])).toBe('NOT_OWED');
  });

  it('owes nothing when a file was delivered, even if the other format failed', () => {
    expect(
      fileTurnVerdict([
        { state: FeatureUsageState.CONSUMED, releaseCode: null },
        released('SCAN_REFUSED'),
      ]),
    ).toBe('NOT_OWED');
  });

  it('waits while a slot of the turn is still held', () => {
    expect(
      fileTurnVerdict([
        { state: FeatureUsageState.RESERVED, releaseCode: null },
        released('SCAN_REFUSED'),
      ]),
    ).toBe('PENDING');
  });

  it('keeps the tokens when one slot ended in our fault and another was handed over as text', () => {
    expect(fileTurnVerdict([released('SCAN_REFUSED'), released('HANDED_OVER')])).toBe('NOT_OWED');
  });
});
