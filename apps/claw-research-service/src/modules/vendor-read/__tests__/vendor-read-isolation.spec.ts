/* oxlint-disable security/detect-non-literal-fs-filename -- the test reads this service's own source files, never user input */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { vi } from 'vitest';

import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { SearchProviderController } from '../../search/controllers/search-provider.controller';
import { SearchProviderTryController } from '../controllers/search-provider-try.controller';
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
    const repository = new SearchProviderRepository(
      prismaDouble({
        searchProvider: { findMany },
      }),
    );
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
    await new SearchProviderRepository(
      prismaDouble({
        searchProvider: { findMany },
      }),
    ).findEnabledVendorRows();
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

describe('the admin Try of a paid row never opens chat research to it', () => {
  it('has exactly one caller of the capped Try call: the admin Try service', () => {
    const root = join(__dirname, '..', '..');
    const callers: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__' && entry.name !== 'generated') {
            walk(path);
          }
        } else if (/\.ts$/u.test(entry.name) && /\.tryCall\(/u.test(readFileSync(path, 'utf8'))) {
          callers.push(path.slice(root.length + 1).replaceAll('\\', '/'));
        }
      }
    };
    walk(root);
    expect(callers).toEqual(['vendor-read/services/provider-try.service.ts']);
  });

  it('serves the Try and Test routes to admins only, from the vendor module, not the chat-facing controller', () => {
    const roles = Reflect.getMetadata('roles', SearchProviderTryController.prototype.tryOut) as
      string[] | undefined;
    expect(roles).toEqual(['ADMIN']);
    expect(Reflect.getMetadata('roles', SearchProviderTryController.prototype.test)).toEqual([
      'ADMIN',
    ]);
    expect('tryOut' in SearchProviderController.prototype).toBe(false);
  });
});
