import { SettingAppliesAt, SettingType } from '../enums/setting-definition.enum';
import { combineRegistries, defineRegistry } from '../utilities/define-registry.utility';
import { defineSetting } from '../utilities/define-setting.utility';
import { describeDrift, planSeed } from '../utilities/plan-seed.utility';
import { demoRegistry, row } from './test-fixtures';

const flag = (key: string) =>
  defineSetting({
    key,
    type: SettingType.Bool,
    default: true,
    unit: 'on/off',
    description: 'A switch.',
    group: 'g',
    appliesAt: SettingAppliesAt.NextRun,
  });
const audio = defineRegistry('convert', { enabled: flag('convert.audio.enabled') });
const image = defineRegistry('convert', { enabled: flag('convert.image.enabled') });

describe('combineRegistries', () => {
  const hosted = combineRegistries(demoRegistry, audio, image);

  it('hosts several registries of one foreign scope behind the host name and accessor map', () => {
    expect(hosted.scope).toBe('demo');
    expect(hosted.scopes).toEqual(['demo', 'convert']);
    expect(hosted.settings).toBe(demoRegistry.settings);
    expect(hosted.get('convert.image.enabled')).toBe(image.settings.enabled);
    expect(hosted.definitions).toHaveLength(demoRegistry.definitions.length + 2);
    expect(hosted.relations).toEqual(demoRegistry.relations);
  });

  it('seeds the hosted keys and knows an orphan of a hosted scope', () => {
    const planned = planSeed(hosted, demoRegistry.keys()).map(({ key }) => key);
    expect(planned).toEqual(['convert.audio.enabled', 'convert.image.enabled']);
    const drift = describeDrift(hosted, [row('convert.gone', '1'), row('other.thing', '1')]);
    expect(drift.orphans).toEqual(['convert.gone']);
  });

  it('refuses the same key twice', () => {
    expect(() => combineRegistries(demoRegistry, audio, audio)).toThrow(/defined twice/u);
  });
});
