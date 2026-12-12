import { TUNABLE_SETTINGS_ROUTE_PREFIX_PATTERN } from '../constants/tunable-settings.constants';
import type { TunableSettingsModuleOptions } from '../types/tunable-settings-module.types';
import { buildSettingsMetricNames } from './tunable-settings-metric-names.utility';

/** Fails the boot, not the first request, when a service registers the module with an option that cannot work. */
export function assertTunableSettingsOptions(options: TunableSettingsModuleOptions): void {
  buildSettingsMetricNames(options.metrics.prefix);
  const { routePrefix } = options.controller;
  if (
    !TUNABLE_SETTINGS_ROUTE_PREFIX_PATTERN.test(routePrefix) ||
    routePrefix.includes('//') ||
    routePrefix.endsWith('/')
  ) {
    throw new Error(
      `Settings route prefix "${routePrefix}" must be lower-case segments joined by single slashes, with no leading or trailing slash`,
    );
  }
  if (options.registry.definitions.length === 0) {
    throw new Error(`Settings registry "${options.registry.scope}" has no definition`);
  }
  if (options.audit.serviceName.trim().length === 0) {
    throw new Error('Settings audit serviceName is required');
  }
}
