import { buildOptions } from '../../__tests__/support/module-options.helper';
import { assertTunableSettingsOptions } from '../tunable-settings-options.utility';

describe('assertTunableSettingsOptions', () => {
  it('accepts a complete registration', () => {
    expect(() => assertTunableSettingsOptions(buildOptions())).not.toThrow();
  });

  it('refuses a bad metric prefix at boot', () => {
    const options = buildOptions();
    expect(() =>
      assertTunableSettingsOptions({
        ...options,
        metrics: { ...options.metrics, prefix: 'Bad-Prefix' },
      }),
    ).toThrow(/Prometheus/u);
  });

  it.each(['/admin/x', 'admin/x/', 'admin//x', 'Admin/x', '', 'admin x'])(
    'refuses the route prefix %j',
    (routePrefix) => {
      const options = buildOptions();
      expect(() =>
        assertTunableSettingsOptions({
          ...options,
          controller: { ...options.controller, routePrefix },
        }),
      ).toThrow(/route prefix/u);
    },
  );

  it('accepts a nested route prefix', () => {
    const options = buildOptions();
    expect(() =>
      assertTunableSettingsOptions({
        ...options,
        controller: { ...options.controller, routePrefix: 'admin/billing/tunable-settings' },
      }),
    ).not.toThrow();
  });

  it('refuses a registry with no definition', () => {
    const options = buildOptions();
    expect(() =>
      assertTunableSettingsOptions({
        ...options,
        registry: { ...options.registry, definitions: [] },
      }),
    ).toThrow(/no definition/u);
  });

  it('refuses a blank audit service name', () => {
    const options = buildOptions();
    expect(() =>
      assertTunableSettingsOptions({ ...options, audit: { serviceName: '  ' } }),
    ).toThrow(/serviceName/u);
  });
});
