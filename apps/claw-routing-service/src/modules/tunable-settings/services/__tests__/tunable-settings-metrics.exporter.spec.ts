import { vi } from 'vitest';
import { CachedSettingsReader, type StoredSettingRow } from '@claw/shared-settings';

import { RoutingMetricsService } from '../../../metrics/services/routing-metrics.service';
import { storedRow } from '../../__tests__/support/settings-reader.helper';
import { routingSettingsRegistry } from '../../settings/routing.settings';
import { TunableSettingsMetricsExporter } from '../tunable-settings-metrics.exporter';
import { TunableSettingsMetricsSink } from '../tunable-settings-metrics.sink';

const PUSH_KEY = 'routing.semanticAnalyzerTimeoutMs';
const GRACE_KEY = 'routing.cbFailureThreshold';
const START = 1_700_000_000_000;

function build(load: () => Promise<StoredSettingRow[]>) {
  const clock = { now: START };
  const logged: string[] = [];
  const sink = new TunableSettingsMetricsSink();
  const reader = new CachedSettingsReader({
    load,
    registries: [routingSettingsRegistry],
    clock: { now: () => clock.now },
    logger: { warn: (message) => logged.push(message), error: (message) => logged.push(message) },
    metrics: sink,
  });
  const metrics = { registerSection: vi.fn() };
  const exporter = new TunableSettingsMetricsExporter(sink, reader, metrics as never);
  return { exporter, sink, reader, metrics, clock, logged };
}

const sample = (text: string, series: string) =>
  text
    .split('\n')
    .find((line) => line.startsWith(`${series} `))
    ?.split(' ')
    .at(-1);

describe('TunableSettingsMetricsExporter', () => {
  it('registers itself on the routing scrape when the module starts', async () => {
    const { exporter, metrics } = build(async () => []);

    exporter.onModuleInit();

    expect(metrics.registerSection).toHaveBeenCalledTimes(1);
    const [render] = metrics.registerSection.mock.calls[0] as [() => string];
    expect(render()).toContain('# TYPE claw_routing_settings_stale_seconds gauge');
  });

  it('serves the section through the real routing scrape', async () => {
    const { exporter, reader } = build(async () => [storedRow(PUSH_KEY, '15000', 3)]);
    const scrape = new RoutingMetricsService();
    scrape.registerSection(() => exporter.render());
    await reader.refresh();

    const text = scrape.render();

    expect(text).toContain('claw_routing_settings_loaded_max_version 3');
  });

  it('reports the table version and fingerprint once it has loaded, and not before', async () => {
    const { exporter, reader, clock } = build(async () => [
      storedRow(PUSH_KEY, '15000', 3),
      storedRow(GRACE_KEY, '7', 7),
    ]);
    expect(exporter.render()).not.toContain('claw_routing_settings_loaded_info');
    expect(exporter.render()).not.toContain('claw_routing_settings_loaded_timestamp_seconds');

    clock.now = START;
    await reader.refresh();
    const text = exporter.render();

    const { fingerprint } = reader.loadedVersion();
    expect(fingerprint).toMatch(/^[0-9a-f]+$/u);
    expect(text).toContain(`claw_routing_settings_loaded_info{fingerprint="${fingerprint}"} 1`);
    expect(sample(text, 'claw_routing_settings_loaded_rows')).toBe('2');
    expect(sample(text, 'claw_routing_settings_loaded_max_version')).toBe('7');
    expect(sample(text, 'claw_routing_settings_loaded_timestamp_seconds')).toBe(
      String(START / 1000),
    );
    expect(sample(text, 'claw_routing_settings_stale_seconds')).toBe('0');
    expect(sample(text, 'claw_routing_settings_invalid_keys')).toBe('0');
  });

  it('counts an invalid stored value by key, flags it as a gauge, and never prints the value', async () => {
    const stored = 'zz-INVALID-9876-value';
    const { exporter, reader, logged } = build(async () => [storedRow(PUSH_KEY, stored)]);
    await reader.refresh();

    const text = exporter.render();

    expect(text).toContain(`claw_routing_settings_invalid_total{key="${PUSH_KEY}"} 1`);
    expect(text).toContain(`claw_routing_settings_invalid_total{key="${GRACE_KEY}"} 0`);
    expect(sample(text, 'claw_routing_settings_invalid_keys')).toBe('1');
    expect(text).not.toContain(stored);
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.join('\n')).not.toContain(stored);
  });

  it('counts failed loads and the seconds the table has been stale', async () => {
    let failing = false;
    const { exporter, reader, clock } = build(async () => {
      if (failing) {
        throw new Error('database down');
      }
      return [storedRow(PUSH_KEY, '15000')];
    });
    await reader.refresh();
    failing = true;
    clock.now = START + 400_000;
    await reader.refresh();
    clock.now = START + 450_000;

    const text = exporter.render();

    expect(sample(text, 'claw_routing_settings_load_failures_total')).toBe('1');
    expect(sample(text, 'claw_routing_settings_stale_seconds')).toBe('450');
  });

  it('counts admin changes by key and danger level, zero for a key never changed', () => {
    const { exporter, sink } = build(async () => []);
    sink.recordChange(GRACE_KEY);

    const text = exporter.render();

    expect(text).toContain(
      `claw_routing_settings_changes_total{key="${GRACE_KEY}",danger="dangerous"} 1`,
    );
    expect(text).toContain(
      `claw_routing_settings_changes_total{key="${PUSH_KEY}",danger="caution"} 0`,
    );
    expect(text).toContain('# TYPE claw_routing_settings_changes_total counter');
  });

  it('only labels series by key, danger or fingerprint, and writes no stored value', async () => {
    const { exporter, reader, sink } = build(async () => [storedRow(PUSH_KEY, '37000', 2)]);
    await reader.refresh();
    sink.recordChange(PUSH_KEY);

    const text = exporter.render();

    const labelNames = new Set([...text.matchAll(/(\w+)="/gu)].map((match) => match[1]));
    expect([...labelNames].sort()).toEqual(['danger', 'fingerprint', 'key']);
    expect(text).not.toMatch(/value=|reason=|actor=|user=|email/iu);
  });

  it('answers with nothing, not an error, when it cannot read the reader', () => {
    const { exporter, reader, logged } = build(async () => []);
    vi.spyOn(reader, 'loadedVersion').mockImplementation(() => {
      throw new Error('reader broke');
    });
    expect(exporter.render()).toBe('');

    vi.spyOn(reader, 'loadedVersion').mockImplementation(() => {
      throw 'not an error object';
    });
    expect(exporter.render()).toBe('');
    expect(logged).toEqual([]);
  });
});
