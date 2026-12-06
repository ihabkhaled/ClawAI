import { afterEach, describe, expect, it } from 'vitest';

import { loadNginxWatcherConfig } from '../config';

const KEYS = [
  'WATCHDOG_NGINX_COMMITTED_CONFIG_DIR',
  'WATCHDOG_NGINX_RUNNING_CONFIG_DIR',
  'WATCHDOG_NGINX_RUNNING_NGINX_CONF_PATH',
  'WATCHDOG_NGINX_RUNNING_LOCATIONS_CONF_PATH',
  'WATCHDOG_NGINX_ACCESS_LOG_PATHS',
  'WATCHDOG_NGINX_TRAFFIC_CHECK_INTERVAL_MS',
  'WATCHDOG_NGINX_TRAFFIC_SPIKE_MULTIPLIER',
  'WATCHDOG_NGINX_TLS_CERT_PATH',
  'WATCHDOG_NGINX_CONTAINER_NAME',
] as const;

afterEach(() => {
  for (const key of KEYS) {
    Reflect.deleteProperty(process.env, key);
  }
});

describe('loadNginxWatcherConfig', () => {
  it('uses the documented defaults and reports no running-side source', () => {
    const config = loadNginxWatcherConfig();
    expect(config.nginxContainerName).toBe('claw-nginx');
    expect(config.committedNginxConfPath).toBe('/srv/clawai/infra/nginx/nginx.conf');
    expect(config.committedLocationsConfPath).toBe('/srv/clawai/infra/nginx/locations.conf');
    expect(config.runningNginxConfPath).toBeNull();
    expect(config.runningLocationsConfPath).toBeNull();
    expect(config.nginxAccessLogPaths).toEqual(['/var/log/nginx/access.log']);
    expect(config.internalOnlyPathPrefixes).toContain('/api/v1/internal/');
    expect(config.tlsCertPath).toBe('/etc/nginx/certs/claw.crt');
  });

  it('derives running paths from the running directory and lets a file path override one', () => {
    process.env['WATCHDOG_NGINX_RUNNING_CONFIG_DIR'] = '/etc/nginx';
    process.env['WATCHDOG_NGINX_RUNNING_LOCATIONS_CONF_PATH'] = '/mnt/locations.conf';
    const config = loadNginxWatcherConfig();
    expect(config.runningNginxConfPath).toBe('/etc/nginx/nginx.conf');
    expect(config.runningLocationsConfPath).toBe('/mnt/locations.conf');
  });

  it('splits lists, trims entries and ignores empty ones', () => {
    process.env['WATCHDOG_NGINX_ACCESS_LOG_PATHS'] = ' /a.log, ,/b.log ';
    expect(loadNginxWatcherConfig().nginxAccessLogPaths).toEqual(['/a.log', '/b.log']);
  });

  it('falls back on blank strings and non-numeric numbers', () => {
    process.env['WATCHDOG_NGINX_CONTAINER_NAME'] = '   ';
    process.env['WATCHDOG_NGINX_TRAFFIC_CHECK_INTERVAL_MS'] = 'soon';
    process.env['WATCHDOG_NGINX_TRAFFIC_SPIKE_MULTIPLIER'] = 'many';
    const config = loadNginxWatcherConfig();
    expect(config.nginxContainerName).toBe('claw-nginx');
    expect(config.trafficCheckIntervalMs).toBe(30_000);
    expect(config.trafficSpikeMultiplier).toBe(5);
  });

  it('reads numbers and a custom committed directory', () => {
    process.env['WATCHDOG_NGINX_TRAFFIC_CHECK_INTERVAL_MS'] = '5000';
    process.env['WATCHDOG_NGINX_TRAFFIC_SPIKE_MULTIPLIER'] = '2.5';
    process.env['WATCHDOG_NGINX_COMMITTED_CONFIG_DIR'] = '/opt/nginx';
    const config = loadNginxWatcherConfig();
    expect(config.trafficCheckIntervalMs).toBe(5000);
    expect(config.trafficSpikeMultiplier).toBe(2.5);
    expect(config.committedNginxConfPath).toBe('/opt/nginx/nginx.conf');
  });
});
