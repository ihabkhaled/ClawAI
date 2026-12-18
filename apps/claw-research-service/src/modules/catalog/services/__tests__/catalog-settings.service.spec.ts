import { vi } from 'vitest';
import type { CachedSettingsReader } from '@claw/shared-settings';

import { CatalogSettingsService } from '../catalog-settings.service';

describe('CatalogSettingsService probe settings', () => {
  it('turns the timeout seconds into milliseconds and reads the nightly numbers', () => {
    const values = new Map<string, unknown>();
    const reader = {
      get: vi.fn((setting: { key: string; default: unknown }) =>
        values.has(setting.key) ? values.get(setting.key) : setting.default,
      ),
    } as unknown as CachedSettingsReader;
    values.set('research.catalog.probeRun.sourceTimeoutSeconds', 20);
    const service = new CatalogSettingsService(reader);

    expect(service.probeRunLimits()).toEqual({
      concurrency: 2,
      pauseMs: 2000,
      maxSources: 500,
      sourceTimeoutMs: 20_000,
    });
    expect(service.nightlyProbe()).toEqual({ enabled: false, sources: 50, hourUtc: 3 });
  });
});
