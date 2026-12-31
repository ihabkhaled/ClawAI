import type { DeepResearchMoneyView } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import {
  deepCancelConsequenceOf,
  deepFinishConsequenceOf,
} from '@/utilities/deep-research-money.utility';

const money: DeepResearchMoneyView = {
  limitMicroUsd: 5_000_000,
  usedMicroUsd: 1_600_000,
  heldMicroUsd: 0,
  leftMicroUsd: 3_400_000,
  lines: [],
  final: null,
  cancelNow: { chargedMicroUsd: 2_000_000, returnedMicroUsd: 3_000_000 },
};

const t = (key: string, params?: Record<string, string | number>): string =>
  `${key} ${Object.values(params ?? {}).join(' | ')}`;

describe('what the cancel and finish questions say about money', () => {
  it('shows the server’s two amounts for a cancel', () => {
    const said = deepCancelConsequenceOf(money, t, 'en');
    expect(said).toContain('consequence.cancelNow');
    expect(said).toContain('2.00');
    expect(said).toContain('3.00');
  });

  it('shows used so far and the limit for finish now, different from a cancel', () => {
    const said = deepFinishConsequenceOf(money, t, 'en');
    expect(said).toContain('1.60');
    expect(said).toContain('5.00');
    expect(said).not.toBe(deepCancelConsequenceOf(money, t, 'en'));
  });

  it.each([
    ['no money view', null],
    ['an older server without the figure', { ...money, cancelNow: undefined }],
    ['an unreadable amount', { ...money, cancelNow: { chargedMicroUsd: -1, returnedMicroUsd: 0 } }],
  ])('says nothing about a cancel with %s', (_name, view) => {
    expect(deepCancelConsequenceOf(view, t, 'en')).toBe('');
  });
});
