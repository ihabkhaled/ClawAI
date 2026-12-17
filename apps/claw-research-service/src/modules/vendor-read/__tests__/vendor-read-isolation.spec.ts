import { vi } from 'vitest';

import { SearchProviderRepository } from '../../search/repositories/search-provider.repository';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import {
  VENDOR_PLATFORM_SWITCH,
  vendorSwitchOf,
} from '../constants/vendor-platform-switch.constants';
import { VendorPlatform } from '../enums/platform-read-kind.enum';

describe('chat research can never select a vendor row', () => {
  it('leaves job-only rows out of every chat selection', async () => {
    const findMany = vi.fn(async () => []);
    const repository = new SearchProviderRepository({
      searchProvider: { findMany },
    } as never);
    await repository.findEnabled();
    await repository.findFirstEnabled();
    const wheres = [findMany.mock.calls[0], findMany.mock.calls[1]].map(
      (call) => (call as unknown as [{ where: Record<string, unknown> }])[0].where,
    );
    for (const where of wheres) {
      expect(where).toMatchObject({
        deepResearchOnly: false,
        purpose: 'SEARCH',
        kind: { not: 'ACTOR_RUN' },
      });
    }
  });

  it('asks for vendor rows only by their job-only signs', async () => {
    const findMany = vi.fn(async () => []);
    await new SearchProviderRepository({
      searchProvider: { findMany },
    } as never).findEnabledVendorRows();
    const where = (findMany.mock.calls[0] as unknown as [{ where: { OR: unknown[] } }])[0].where;
    expect(where.OR).toEqual(
      expect.arrayContaining([
        { purpose: 'PLATFORM_READ' },
        { deepResearchOnly: true },
        { kind: 'ACTOR_RUN' },
      ]),
    );
  });
});

describe('vendor read settings (rule 76)', () => {
  const { settings } = researchSettingsRegistry;

  it('every platform ships OFF, one switch each', () => {
    for (const platform of Object.values(VendorPlatform)) {
      expect(vendorSwitchOf(platform).default).toBe(false);
    }
    expect([...VENDOR_PLATFORM_SWITCH.keys()]).toHaveLength(Object.values(VendorPlatform).length);
  });

  it('has money caps per job and per day, Facebook own caps, results, timeout and poll interval', () => {
    for (const key of [
      'vendorJobCapMicroUsd',
      'vendorDayCapMicroUsd',
      'vendorFacebookJobCapMicroUsd',
      'vendorFacebookDayCapMicroUsd',
      'vendorResultsPerPlatform',
      'vendorRunTimeoutSeconds',
      'vendorPollIntervalMs',
      'vendorTextMaxChars',
    ] as const) {
      expect(settings[key].key).toMatch(/^research\.vendor[A-Z]/u);
    }
    // Facebook is the dearest platform: its cap is the smaller one.
    expect(settings.vendorFacebookJobCapMicroUsd.default).toBeLessThan(
      settings.vendorJobCapMicroUsd.default,
    );
    expect(settings.vendorFacebookDayCapMicroUsd.default).toBeLessThan(
      settings.vendorDayCapMicroUsd.default,
    );
  });
});
