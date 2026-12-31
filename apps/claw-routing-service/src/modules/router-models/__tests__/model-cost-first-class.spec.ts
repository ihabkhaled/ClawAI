import { type CachedSettingsReader, findRelationViolations } from '@claw/shared-settings';

import { CostClass } from '../../../generated/prisma';
import { routingSettingsRegistry } from '../../tunable-settings/settings/routing.settings';
import { TunableSettingsModule } from '../../tunable-settings/tunable-settings.module';
import { RouterModelsModule } from '../router-models.module';
import { accessClassSettings } from '../settings/access-class.settings';
import { type ModelCostRateInput } from '../types/model-cost.types';
import { readAccessClassEdges } from '../utilities/access-class-edges.utility';
import { dearerCostClass, firstCostClass } from '../utilities/model-cost-record.utility';

const rates = (given: Partial<ModelCostRateInput>): ModelCostRateInput =>
  ({
    inputPerMillionMicroUsd: null,
    outputPerMillionMicroUsd: null,
    imagePerUnitMicroUsd: null,
    videoPerUnitMicroUsd: null,
    audioPerUnitMicroUsd: null,
    ttsPerCharacterMicroUsd: null,
    ...given,
  }) as ModelCostRateInput;

describe('the class of a first price (ADR-344)', () => {
  const edges = readAccessClassEdges();

  it.each([
    ['imagePerUnitMicroUsd', 149_999n, CostClass.STANDARD],
    ['imagePerUnitMicroUsd', 150_000n, CostClass.PREMIUM],
    ['imagePerUnitMicroUsd', 500_000n, CostClass.ULTRA],
    ['videoPerUnitMicroUsd', 299_999n, CostClass.STANDARD],
    ['videoPerUnitMicroUsd', 300_000n, CostClass.PREMIUM],
    ['videoPerUnitMicroUsd', 1_000_000n, CostClass.ULTRA],
    ['audioPerUnitMicroUsd', 12n, CostClass.STANDARD],
    ['audioPerUnitMicroUsd', 200n, CostClass.PREMIUM],
    ['audioPerUnitMicroUsd', 1_000n, CostClass.ULTRA],
    ['ttsPerCharacterMicroUsd', 80n, CostClass.STANDARD],
    ['ttsPerCharacterMicroUsd', 150n, CostClass.PREMIUM],
    ['ttsPerCharacterMicroUsd', 500n, CostClass.ULTRA],
  ] as const)('%s at %s is %s', (column, rate, expected) => {
    expect(firstCostClass(rates({ [column]: rate }), edges)).toBe(expected);
  });

  it('takes the dearer of the token price and the unit price', () => {
    const image = { imagePerUnitMicroUsd: 1n, inputPerMillionMicroUsd: 5_000_000n };
    expect(firstCostClass(rates({ ...image, outputPerMillionMicroUsd: 120_000_000n }), edges)).toBe(
      CostClass.ULTRA,
    );
    expect(firstCostClass(rates({ ...image, outputPerMillionMicroUsd: 0n }), edges)).toBe(
      CostClass.STANDARD,
    );
  });

  it('keeps STANDARD when the price says nothing', () => {
    expect(firstCostClass(rates({}), edges)).toBe(CostClass.STANDARD);
  });

  it('never lowers a class', () => {
    expect(dearerCostClass(CostClass.ULTRA, CostClass.CHEAP)).toBe(CostClass.ULTRA);
    expect(dearerCostClass(CostClass.CHEAP, CostClass.PREMIUM)).toBe(CostClass.PREMIUM);
    expect(dearerCostClass(undefined, CostClass.FREE)).toBe(CostClass.FREE);
  });

  it('follows an administrator who moved a line', () => {
    const moved = new Map<string, number>([['routing.accessPremiumFromUsdPerMillion', 2]]);
    const reader = {
      get: (definition: { key: string; default: number }) =>
        moved.get(definition.key) ?? definition.default,
    } as unknown as CachedSettingsReader;
    const token = rates({
      inputPerMillionMicroUsd: 1_000_000n,
      outputPerMillionMicroUsd: 3_000_000n,
    });
    expect(firstCostClass(token, edges)).toBe(CostClass.STANDARD);
    expect(firstCostClass(token, readAccessClassEdges(reader))).toBe(CostClass.PREMIUM);
  });

  it('refuses lines that are turned inside out', () => {
    const values = new Map<string, number>([
      [accessClassSettings.accessPremiumFromUsdPerMillion.key, 50],
      [accessClassSettings.accessUltraFromUsdPerMillion.key, 40],
    ]);
    expect(findRelationViolations(routingSettingsRegistry.relations, values)).toHaveLength(1);
  });

  it('gives the price service the live settings, not only the defaults', () => {
    expect(Reflect.getMetadata('imports', RouterModelsModule)).toContain(TunableSettingsModule);
  });
});
