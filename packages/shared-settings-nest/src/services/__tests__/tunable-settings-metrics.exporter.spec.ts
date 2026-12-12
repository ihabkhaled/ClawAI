import { vi } from 'vitest';
import { CachedSettingsReader, type StoredSettingRow } from '@claw/shared-settings';

import { buildOptions } from '../../__tests__/support/module-options.helper';
import { demoRegistry } from '../../__tests__/support/demo-registry.helper';
import { storedRow } from '../../__tests__/support/settings-reader.helper';
import { TunableSettingsMetricsExporter } from '../tunable-settings-metrics.exporter';
import { TunableSettingsMetricsSink } from '../tunable-settings-metrics.sink';

const LIMIT = 'demo.limit';
const CEILING = 'demo.ceiling';
const START = 1_700_000_000_000;

function build(load: () => Promise<StoredSettingRow[]>, prefix = 'claw_demo') {
  const clock = { now: START };
  const logged: string[] = [];
  const options = buildOptions({ metrics: { prefix, registrar: 'TEST_REGISTRAR' } });
  const sink = new TunableSettingsMetricsSink(options);
  const reader = new CachedSettingsReader({
    load,
    registries: [demoRegistry],
    clock: { now: () => clock.now },
    logger: { warn: (message) => logged.push(message), error: (message) => logged.push(message) },
    metrics: sink,
  });
  const registrar = { registerSection: vi.fn() };
  const exporter = new TunableSettingsMetricsExporter(sink, reader, registrar, options);
  return { exporter, sink, reader, registrar, clock, logged };
}

const sample = (text: string, series: string) =>
  text
    .split('\n')
    .find((line) => line.startsWith(`${series} `))
    ?.split(' ')
    .at(-1);

describe('TunableSettingsMetricsExporter', () => {
  it('registers itself on the service scrape when the module starts', () => {
    const { exporter, registrar } = build(async () => []);

    exporter.onModuleInit();

    expect(registrar.registerSection).toHaveBeenCalledTimes(1);
    const [render] = registrar.registerSection.mock.calls[0] as [() => string];
    expect(render()).toContain('# TYPE claw_demo_settings_stale_seconds gauge');
  });

  it('writes every series under the injected prefix, and none under another one', async () => {
    const { exporter, reader } = build(async () => [storedRow(LIMIT, '15', 3)], 'claw_threads');
    await reader.refresh();

    const names = [...exporter.render().matchAll(/^# TYPE (\S+) /gmu)].map((match) => match[1]);

    expect(names).toHaveLength(9);
    expect(names.every((name) => name?.startsWith('claw_threads_settings_'))).toBe(true);
    expect(exporter.render()).not.toContain('claw_demo_');
  });

  it('reports the table version and fingerprint once it has loaded, and not before', async () => {
    const { exporter, reader } = build(async () => [
      storedRow(LIMIT, '15', 3),
      storedRow(CEILING, '60', 7),
    ]);
    expect(exporter.render()).not.toContain('claw_demo_settings_loaded_info');
    expect(exporter.render()).not.toContain('claw_demo_settings_loaded_timestamp_seconds');

    await reader.refresh();
    const text = exporter.render();

    const { fingerprint } = reader.loadedVersion();
    expect(fingerprint).toMatch(/^[0-9a-f]+$/u);
    expect(text).toContain(`claw_demo_settings_loaded_info{fingerprint="${fingerprint}"} 1`);
    expect(sample(text, 'claw_demo_settings_loaded_rows')).toBe('2');
    expect(sample(text, 'claw_demo_settings_loaded_max_version')).toBe('7');
    expect(sample(text, 'claw_demo_settings_loaded_timestamp_seconds')).toBe(String(START / 1000));
    expect(sample(text, 'claw_demo_settings_stale_seconds')).toBe('0');
    expect(sample(text, 'claw_demo_settings_invalid_keys')).toBe('0');
  });

  it('counts an invalid stored value by key, flags it as a gauge, and never prints the value', async () => {
    const stored = 'zz-INVALID-9876-value';
    const { exporter, reader, logged } = build(async () => [storedRow(LIMIT, stored)]);
    await reader.refresh();

    const text = exporter.render();

    expect(text).toContain(`claw_demo_settings_invalid_total{key="${LIMIT}"} 1`);
    expect(text).toContain(`claw_demo_settings_invalid_total{key="${CEILING}"} 0`);
    expect(sample(text, 'claw_demo_settings_invalid_keys')).toBe('1');
    expect(text).not.toContain(stored);
    expect(logged.join('\n')).not.toContain(stored);
  });

  it('counts failed loads and the seconds the table has been stale', async () => {
    let failing = false;
    const { exporter, reader, clock } = build(async () => {
      if (failing) {
        throw new Error('database down');
      }
      return [storedRow(LIMIT, '15')];
    });
    await reader.refresh();
    failing = true;
    clock.now = START + 400_000;
    await reader.refresh();
    clock.now = START + 450_000;

    const text = exporter.render();

    expect(sample(text, 'claw_demo_settings_load_failures_total')).toBe('1');
    expect(sample(text, 'claw_demo_settings_stale_seconds')).toBe('450');
  });

  it('counts admin changes by key and danger level, zero for a key never changed', () => {
    const { exporter, sink } = build(async () => []);
    sink.recordChange(CEILING);

    const text = exporter.render();

    expect(text).toContain(
      `claw_demo_settings_changes_total{key="${CEILING}",danger="dangerous"} 1`,
    );
    expect(text).toContain(`claw_demo_settings_changes_total{key="${LIMIT}",danger="none"} 0`);
  });

  it('only labels series by key, danger or fingerprint, and writes no stored value', async () => {
    const { exporter, reader, sink } = build(async () => [storedRow(LIMIT, '37', 2)]);
    await reader.refresh();
    sink.recordChange(LIMIT);

    const text = exporter.render();

    const labelNames = new Set([...text.matchAll(/(\w+)="/gu)].map((match) => match[1]));
    expect([...labelNames].sort()).toEqual(['danger', 'fingerprint', 'key']);
    expect(text).not.toMatch(/value=|reason=|actor=|user=|email/iu);
  });

  it('answers with nothing, not an error, when it cannot read the reader', () => {
    const { exporter, reader } = build(async () => []);
    vi.spyOn(reader, 'loadedVersion').mockImplementation(() => {
      throw new Error('reader broke');
    });
    expect(exporter.render()).toBe('');

    vi.spyOn(reader, 'loadedVersion').mockImplementation(() => {
      throw 'not an error object';
    });
    expect(exporter.render()).toBe('');
  });
});
