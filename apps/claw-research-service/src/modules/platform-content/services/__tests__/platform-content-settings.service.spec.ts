import { describe, expect, it, vi } from 'vitest';

import { updateResearchGovernanceSchema } from '../../../governance/dto/update-research-governance.dto';
import { defaultGovernanceSettings } from '../../../governance/utilities/governance-settings.utility';
import { PlatformContentSettingsService } from '../platform-content-settings.service';

const withSettings = (settings: object): PlatformContentSettingsService =>
  new PlatformContentSettingsService({
    current: async () => ({ settings, plans: [] }),
  } as never);

describe('PlatformContentSettingsService', () => {
  it('is on by default and in the built-in settings', async () => {
    expect(defaultGovernanceSettings().platformContentEnabled).toBe(true);
    expect(await withSettings(defaultGovernanceSettings()).isEnabled()).toBe(true);
    expect(await withSettings({}).isEnabled()).toBe(true);
  });

  it('is off only when the stored value is false', async () => {
    expect(await withSettings({ platformContentEnabled: false }).isEnabled()).toBe(false);
    expect(await withSettings({ platformContentEnabled: true }).isEnabled()).toBe(true);
  });

  it('fails open when the settings cannot be read, and warns once', async () => {
    const service = new PlatformContentSettingsService({
      current: async () => {
        throw new Error('db down');
      },
    } as never);
    const warn = vi.spyOn((service as unknown as { logger: { warn: () => void } }).logger, 'warn');
    expect(await service.isEnabled()).toBe(true);
    expect(await service.isEnabled()).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('platformContentEnabled in the admin DTO', () => {
  it('accepts a boolean only', () => {
    expect(
      updateResearchGovernanceSchema.safeParse({ platformContentEnabled: false }).success,
    ).toBe(true);
    for (const bad of ['false', 0, 1, null]) {
      expect(
        updateResearchGovernanceSchema.safeParse({ platformContentEnabled: bad }).success,
      ).toBe(false);
    }
  });
});
