import { describe, expect, it } from 'vitest';

import { isUnchanged } from '../utilities/unchanged-row.utility';

const stored = {
  displayName: 'Made up',
  modalitiesIn: ['TEXT'],
  family: null,
  inputCostPer1M: { toNumber: () => 2 },
};

describe('isUnchanged', () => {
  it('ignores the sync timestamps and reads decimals and empty values as stored', () => {
    expect(
      isUnchanged(stored, {
        displayName: 'Made up',
        modalitiesIn: ['TEXT'],
        family: undefined,
        inputCostPer1M: 2,
        lastSyncedAt: new Date(),
      }),
    ).toBe(true);
  });

  it.each([
    { displayName: 'Renamed' },
    { modalitiesIn: ['TEXT', 'AUDIO'] },
    { inputCostPer1M: 3 },
    { notCarried: 1 },
  ])('counts %o as a change', (update) => {
    expect(isUnchanged(stored, update)).toBe(false);
  });
});
