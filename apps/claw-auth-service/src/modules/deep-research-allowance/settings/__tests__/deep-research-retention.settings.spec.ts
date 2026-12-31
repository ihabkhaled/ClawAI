import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import { deepResearchRetentionByPlan } from '../deep-research-retention.settings';

describe('Deep research report retention settings', () => {
  it('seeds the agreed days, where 0 means never deleted', () => {
    const defaults = Object.entries(deepResearchRetentionByPlan).map(([slug, setting]) => [
      slug,
      setting.default,
    ]);

    expect(Object.fromEntries(defaults)).toEqual({
      starter: 10,
      plus: 15,
      pro: 20,
      team: 30,
      scale: 40,
      unlimited: 0,
    });
  });

  it('is served by the auth registry, so it is seeded, audited and editable', () => {
    const served = authSettingsRegistry.definitions.map((definition) => definition.key);

    for (const setting of Object.values(deepResearchRetentionByPlan)) {
      expect(served).toContain(setting.key);
    }
  });
});
