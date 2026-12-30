import { DeepResearchExtendRefusal as Refusal } from '@claw/shared-types';

import type { DeepResearchExtensionFacts } from '../../types/deep-research-extension.types';
import { extensionRefusal } from '../deep-research-extension.utility';

const facts = (over: Partial<DeepResearchExtensionFacts> = {}): DeepResearchExtensionFacts => ({
  row: { budgetMicroUsd: 5_000_000n },
  mayStart: true,
  addMicroUsd: 2_000_000n,
  expectedTotalMicroUsd: 7_000_000n,
  applied: [],
  chargedTodayMicroUsd: 5_000_000n,
  dailyChargeCapMicroUsd: 50_000_000n,
  maxExtensionsPerJob: 5,
  minTopUpMicroUsd: 1_000_000n,
  maxBudgetMicroUsd: 20_000_000n,
  ...over,
});
const adding = (addMicroUsd: bigint, over: Partial<DeepResearchExtensionFacts> = {}) =>
  facts({ addMicroUsd, expectedTotalMicroUsd: 5_000_000n + addMicroUsd, ...over });

describe('why a new top-up may not take money', () => {
  it.each([
    ['a normal one', facts(), null],
    ['one of exactly the smallest amount', adding(1_000_000n), null],
    ['one below the smallest amount', adding(999_999n), Refusal.LIMIT],
    ['one of a single micro-dollar', adding(1n), Refusal.LIMIT],
    ['one that reaches the largest budget', adding(15_000_000n), null],
    ['one that passes the largest budget', adding(15_000_001n), Refusal.LIMIT],
    [
      'one that passes it together with earlier ones',
      adding(6_000_000n, {
        applied: [{ addMicroUsd: 10_000_000n }],
        expectedTotalMicroUsd: 21_000_000n,
      }),
      Refusal.LIMIT,
    ],
    ['one whose owner may start no job now', facts({ mayStart: false }), Refusal.NOT_ALLOWED],
    ['one with a total nobody saw', facts({ expectedTotalMicroUsd: 8_000_000n }), Refusal.CONFLICT],
  ])('%s', (_name, input, expected) => {
    expect(extensionRefusal(input)).toBe(expected);
  });
});
