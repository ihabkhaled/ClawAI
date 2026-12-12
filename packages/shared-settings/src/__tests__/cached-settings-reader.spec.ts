import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingRelationOperator } from '../enums/setting-relation-operator.enum';
import { SettingSource } from '../enums/setting-state.enum';
import { SettingsError } from '../errors/settings.error';
import { CachedSettingsReader } from '../reader/cached-settings-reader';
import type { StoredSettingRow } from '../types/setting-reader.types';
import { defineRegistry } from '../utilities/define-registry.utility';
import { defineSetting } from '../utilities/define-setting.utility';
import { SettingAppliesAt, SettingType } from '../enums/setting-definition.enum';
import { demoRegistry, fakeClock, recordingSinks, row } from './test-fixtures';

const s = demoRegistry.settings;

type Harness = ReturnType<typeof harness>;

/** `load` serves whatever `table.rows` holds, or throws while `table.fail` is set. */
function harness(random = 0.5) {
  const clock = fakeClock();
  const sinks = recordingSinks();
  const table: { rows: StoredSettingRow[]; fail: Error | null; calls: number } = {
    rows: [],
    fail: null,
    calls: 0,
  };
  const reader = new CachedSettingsReader({
    load: async () => {
      table.calls += 1;
      if (table.fail !== null) {
        throw table.fail;
      }
      return table.rows;
    },
    registries: [demoRegistry],
    clock,
    logger: sinks.logger,
    metrics: sinks.metrics,
    random: () => random,
  });
  return { clock, sinks, table, reader };
}

async function loaded(rows: StoredSettingRow[] = [], random = 0.5): Promise<Harness> {
  const h = harness(random);
  h.table.rows = rows;
  await h.reader.ensureLoaded();
  h.table.calls = 0;
  return h;
}

describe('CachedSettingsReader: loading', () => {
  it('serves stored values synchronously after the first load, typed by the definition', async () => {
    const { reader } = await loaded([
      row('demo.maxClips', '20', 3),
      row('demo.budget', '7000000'),
      row('demo.enabled', 'true'),
      row('demo.ratio', '0.25'),
    ]);
    const clips: number = reader.get(s.maxClips);
    const budget: bigint = reader.get(s.budget);
    expect(clips).toBe(20);
    expect(budget).toBe(7_000_000n);
    expect(reader.get(s.enabled)).toBe(true);
    expect(reader.get('demo.ratio')).toBe(0.25);
    expect(reader.get(s.mode)).toBe('fast');
    expect(reader.inspect('demo.maxClips')).toEqual({
      value: 20,
      source: SettingSource.Stored,
      version: 3,
    });
    expect(reader.inspect('demo.mode')).toEqual({
      value: 'fast',
      source: SettingSource.Default,
      version: 0,
    });
  });

  it('ignores a row with no definition', async () => {
    const { reader } = await loaded([row('demo.removed', 'x'), row('other.thing', '1')]);
    expect(() => reader.get('demo.removed')).toThrow(SettingsError);
    expect(reader.loadedVersion().rowCount).toBe(2);
  });

  it('refuses an unknown key', async () => {
    const { reader } = await loaded();
    try {
      reader.get('demo.nope');
      throw new Error('should have thrown');
    } catch (error) {
      expect((error as SettingsError).code).toBe(SettingErrorCode.UnknownKey);
    }
    expect(() => reader.inspect('demo.nope')).toThrow(SettingsError);
  });

  it('rejects one key in two registries', () => {
    const other = defineRegistry('demo', {
      again: defineSetting({
        key: 'demo.maxClips',
        type: SettingType.Int,
        default: 1,
        min: 0,
        max: 2,
        unit: '',
        description: 'd',
        group: 'g',
        appliesAt: SettingAppliesAt.Live,
      }),
    });
    const { clock, sinks } = harness();
    expect(
      () =>
        new CachedSettingsReader({
          load: async () => [],
          registries: [demoRegistry, other],
          clock,
          logger: sinks.logger,
          metrics: sinks.metrics,
        }),
    ).toThrow(/more than one registry/u);
  });

  it('defaults random to Math.random and the TTLs to 60 s and 5 s', async () => {
    const { clock, sinks } = harness();
    let calls = 0;
    const reader = new CachedSettingsReader({
      load: async () => {
        calls += 1;
        return [];
      },
      registries: [demoRegistry],
      clock,
      logger: sinks.logger,
      metrics: sinks.metrics,
    });
    await reader.ensureLoaded();
    await reader.ensureLoaded();
    expect(calls).toBe(1);
    clock.advance(30);
    reader.get(s.maxClips);
    expect(calls).toBe(1);
    clock.advance(60);
    reader.get(s.maxClips);
    await reader.refresh();
    expect(calls).toBe(2);
  });
});

describe('CachedSettingsReader: TTL and jitter', () => {
  it('reloads in the background only once the lifetime is over and keeps serving the old value meanwhile', async () => {
    const h = await loaded([row('demo.maxClips', '20')]);
    h.clock.advance(59);
    expect(h.reader.get(s.maxClips)).toBe(20);
    expect(h.table.calls).toBe(0);
    h.table.rows = [row('demo.maxClips', '30', 2)];
    h.clock.advance(2);
    expect(h.reader.get(s.maxClips)).toBe(20);
    expect(h.table.calls).toBe(1);
    await h.reader.refresh();
    expect(h.reader.get(s.maxClips)).toBe(30);
  });

  it('spreads the lifetime by 20 percent either way', async () => {
    const early = await loaded([], 0);
    early.clock.advance(47);
    early.reader.get(s.maxClips);
    expect(early.table.calls).toBe(0);
    early.clock.advance(2);
    early.reader.get(s.maxClips);
    expect(early.table.calls).toBe(1);

    const late = await loaded([], 0.999999);
    late.clock.advance(71);
    late.reader.get(s.maxClips);
    expect(late.table.calls).toBe(0);
    late.clock.advance(2);
    late.reader.get(s.maxClips);
    expect(late.table.calls).toBe(1);
  });

  it('honours a key own ttlSeconds by reloading earlier', async () => {
    const h = await loaded([row('demo.enabled', 'false')]);
    h.clock.advance(14);
    h.reader.get(s.enabled);
    expect(h.table.calls).toBe(0);
    h.clock.advance(2);
    h.reader.get(s.maxClips);
    expect(h.table.calls).toBe(0);
    h.reader.get(s.enabled);
    expect(h.table.calls).toBe(1);
  });

  it('loads once for any number of concurrent callers (single flight)', async () => {
    const h = harness();
    const results = await Promise.all([
      h.reader.refresh(),
      h.reader.refresh(),
      h.reader.ensureLoaded(),
    ]);
    expect(results).toEqual([true, true, true]);
    expect(h.table.calls).toBe(1);
    h.clock.advance(61);
    h.reader.get(s.maxClips);
    h.reader.get(s.mode);
    h.reader.get(s.timeout);
    expect(h.table.calls).toBe(2);
    await h.reader.refresh();
    expect(h.table.calls).toBe(2);
  });
});

describe('CachedSettingsReader: load failures', () => {
  it('serves the registry default on a cold start and counts the failure', async () => {
    const h = harness();
    h.table.fail = new Error('db down');
    expect(h.reader.get(s.maxClips)).toBe(10);
    await h.reader.refresh();
    expect(h.reader.get(s.maxClips)).toBe(10);
    expect(h.sinks.errors).toHaveLength(1);
    expect(h.sinks.errors[0]).toContain('registry defaults');
    expect(h.sinks.errors[0]).toContain('db down');
    expect(h.sinks.counters.some((c) => c.name === 'settings_load_failures')).toBe(true);
    expect(await h.reader.ensureLoaded()).toBe(false);
  });

  it('throws for a refuse key on a cold start and serves it after a good load', async () => {
    const h = harness();
    h.table.fail = new Error('db down');
    try {
      h.reader.get(s.enabled);
      throw new Error('should have thrown');
    } catch (error) {
      expect((error as SettingsError).code).toBe(SettingErrorCode.Unavailable);
      expect((error as SettingsError).key).toBe('demo.enabled');
    }
    await h.reader.refresh();
    h.table.fail = null;
    h.clock.advance(10);
    h.reader.get(s.maxClips);
    await h.reader.refresh();
    expect(h.reader.get(s.enabled)).toBe(false);
  });

  it('keeps the last known good values indefinitely, counts staleness and logs once a minute', async () => {
    const h = await loaded([row('demo.maxClips', '20'), row('demo.enabled', 'true')]);
    h.table.fail = new Error('db down');
    for (let minute = 0; minute < 3; minute += 1) {
      h.clock.advance(61);
      expect(h.reader.get(s.maxClips)).toBe(20);
      expect(h.reader.get(s.enabled)).toBe(true);
      await h.reader.refresh();
      h.clock.advance(10);
      h.reader.get(s.maxClips);
      await h.reader.refresh();
    }
    expect(h.sinks.errors.length).toBeGreaterThanOrEqual(3);
    expect(h.sinks.errors.length).toBeLessThanOrEqual(6);
    expect(h.sinks.errors[0]).toContain('last good values');
    const stale = h.sinks.gauges.filter((g) => g.name === 'settings_stale_seconds');
    expect(stale.at(-1)?.value).toBeGreaterThan(180);
    expect(h.reader.loadedVersion().staleSeconds).toBeGreaterThan(180);
    h.clock.advance(100_000);
    expect(h.reader.get(s.maxClips)).toBe(20);
  });

  it('logs a failure at most once a minute', async () => {
    const h = await loaded([]);
    h.table.fail = new Error('db down');
    h.clock.advance(61);
    h.reader.get(s.maxClips);
    await h.reader.refresh();
    expect(h.sinks.errors).toHaveLength(1);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      h.clock.advance(6);
      h.reader.get(s.maxClips);
      await h.reader.refresh();
    }
    expect(h.sinks.errors).toHaveLength(1);
    h.clock.advance(30);
    h.reader.get(s.maxClips);
    await h.reader.refresh();
    expect(h.sinks.errors).toHaveLength(2);
  });

  it('does not hammer a failing database: one retry per retry window', async () => {
    const h = await loaded([]);
    h.table.fail = new Error('db down');
    h.clock.advance(61);
    h.reader.get(s.maxClips);
    await h.reader.refresh();
    expect(h.table.calls).toBe(1);
    for (let reads = 0; reads < 50; reads += 1) {
      h.reader.get(s.maxClips);
    }
    expect(h.table.calls).toBe(1);
    h.clock.advance(6);
    h.reader.get(s.maxClips);
    await h.reader.refresh();
    expect(h.table.calls).toBe(2);
  });

  it('recovers and reports healthy again', async () => {
    const h = await loaded([row('demo.maxClips', '20')]);
    h.table.fail = new Error('db down');
    h.clock.advance(61);
    h.reader.get(s.maxClips);
    await h.reader.refresh();
    expect(h.reader.loadedVersion().staleSeconds).toBeGreaterThan(0);
    h.table.fail = null;
    h.table.rows = [row('demo.maxClips', '25', 2)];
    h.clock.advance(6);
    h.reader.get(s.maxClips);
    await h.reader.refresh();
    expect(h.reader.get(s.maxClips)).toBe(25);
    expect(h.reader.loadedVersion().staleSeconds).toBe(0);
    expect(h.sinks.gauges.at(-1)).toEqual({ name: 'settings_stale_seconds', value: 0 });
  });

  it('describes a non-Error failure', async () => {
    const h = harness();
    h.table.fail = 'plain text' as unknown as Error;
    await h.reader.refresh();
    expect(h.sinks.errors[0]).toContain('unknown error');
  });
});

describe('CachedSettingsReader: invalid stored values', () => {
  it('never clamps: an out-of-bounds value falls back to the default, counted and logged once', async () => {
    const h = await loaded([row('demo.maxClips', '999')]);
    expect(h.reader.get(s.maxClips)).toBe(10);
    expect(h.reader.inspect('demo.maxClips').source).toBe(SettingSource.InvalidStored);
    expect(h.reader.loadedVersion().invalidKeys).toEqual(['demo.maxClips']);
    expect(
      h.sinks.counters.filter(
        (c) => c.name === 'settings_invalid' && c.labels?.key === 'demo.maxClips',
      ),
    ).toHaveLength(1);
    expect(h.sinks.warnings).toHaveLength(1);
    expect(h.sinks.warnings[0]).toContain('demo.maxClips');
    h.clock.advance(61);
    h.reader.get(s.maxClips);
    await h.reader.refresh();
    h.clock.advance(61);
    h.reader.get(s.maxClips);
    await h.reader.refresh();
    expect(h.sinks.warnings).toHaveLength(1);
    expect(h.sinks.counters.filter((c) => c.name === 'settings_invalid')).toHaveLength(3);
  });

  it('keeps the last valid value rather than the default when a stored value turns invalid', async () => {
    const h = await loaded([row('demo.maxClips', '20', 4)]);
    h.table.rows = [row('demo.maxClips', 'banana', 5)];
    await h.reader.invalidate();
    expect(h.reader.get(s.maxClips)).toBe(20);
    expect(h.reader.inspect('demo.maxClips')).toMatchObject({
      source: SettingSource.InvalidStored,
      version: 4,
    });
    h.table.rows = [row('demo.maxClips', '22', 6)];
    await h.reader.invalidate(['demo.maxClips']);
    expect(h.reader.get(s.maxClips)).toBe(22);
    expect(h.reader.loadedVersion().invalidKeys).toEqual([]);
  });

  it('logs again when the same key breaks again after recovering, and when its bad value changes', async () => {
    const h = await loaded([row('demo.maxClips', '999')]);
    h.table.rows = [row('demo.maxClips', '998')];
    await h.reader.invalidate();
    expect(h.sinks.warnings).toHaveLength(2);
    h.table.rows = [row('demo.maxClips', '12')];
    await h.reader.invalidate();
    h.table.rows = [row('demo.maxClips', '998')];
    await h.reader.invalidate();
    expect(h.sinks.warnings).toHaveLength(3);
  });

  it('serves the default when a stored row is removed', async () => {
    const h = await loaded([row('demo.maxClips', '20')]);
    h.table.rows = [];
    await h.reader.invalidate();
    expect(h.reader.get(s.maxClips)).toBe(10);
  });
});

describe('CachedSettingsReader: relations', () => {
  it('sends both keys to their defaults when a stored pair breaks the relation', async () => {
    const h = await loaded([row('demo.minClipMs', '90000'), row('demo.maxClipMs', '30000')]);
    expect(h.reader.get(s.minClipMs)).toBe(5000);
    expect(h.reader.get(s.maxClipMs)).toBe(60_000);
    expect(h.reader.inspect('demo.minClipMs').source).toBe(SettingSource.InvalidStored);
    expect(h.reader.inspect('demo.maxClipMs').source).toBe(SettingSource.InvalidStored);
    expect(
      h.sinks.warnings.some((w) => w.includes('demo.minClipMs must be <= demo.maxClipMs')),
    ).toBe(true);
    expect(
      h.sinks.counters
        .filter((c) => c.name === 'settings_invalid')
        .map((c) => c.labels?.key)
        .sort(),
    ).toEqual(['demo.maxClipMs', 'demo.minClipMs']);
  });

  it('reverts a stored key against a defaulted partner and leaves the partner marked as default', async () => {
    const h = await loaded([row('demo.minClipMs', '90000')]);
    expect(h.reader.get(s.minClipMs)).toBe(5000);
    expect(h.reader.get(s.maxClipMs)).toBe(60_000);
    expect(h.reader.inspect('demo.maxClipMs').source).toBe(SettingSource.Default);
    expect(h.reader.inspect('demo.minClipMs').source).toBe(SettingSource.InvalidStored);
  });

  it('accepts a pair that holds', async () => {
    const h = await loaded([row('demo.minClipMs', '10000'), row('demo.maxClipMs', '10000')]);
    expect(h.reader.get(s.minClipMs)).toBe(10_000);
    expect(h.reader.get(s.maxClipMs)).toBe(10_000);
    expect(h.sinks.warnings).toHaveLength(0);
  });

  it('settles a chain of relations by reverting until it holds', async () => {
    const make = (key: string, value: number) =>
      defineSetting({
        key,
        type: SettingType.Int,
        default: value,
        min: 0,
        max: 100,
        unit: '',
        description: 'd',
        group: 'g',
        appliesAt: SettingAppliesAt.Live,
      });
    const chain = defineRegistry(
      'chain',
      { a: make('chain.a', 1), b: make('chain.b', 2), c: make('chain.c', 3) },
      {
        relations: [
          { left: 'chain.a', operator: SettingRelationOperator.LessOrEqual, right: 'chain.b' },
          { left: 'chain.b', operator: SettingRelationOperator.LessOrEqual, right: 'chain.c' },
        ],
      },
    );
    const { clock, sinks } = harness();
    const reader = new CachedSettingsReader({
      load: async () => [row('chain.a', '50'), row('chain.b', '40'), row('chain.c', '10')],
      registries: [chain],
      clock,
      logger: sinks.logger,
      metrics: sinks.metrics,
    });
    await reader.refresh();
    expect([
      reader.get(chain.settings.a),
      reader.get(chain.settings.b),
      reader.get(chain.settings.c),
    ]).toEqual([1, 2, 3]);
  });
});

describe('CachedSettingsReader: invalidate and health', () => {
  it('reloads at once after invalidate so a writer sees its own change', async () => {
    const h = await loaded([row('demo.maxClips', '20')]);
    h.table.rows = [row('demo.maxClips', '30', 2)];
    expect(h.reader.get(s.maxClips)).toBe(20);
    expect(await h.reader.invalidate(['demo.maxClips'])).toBe(true);
    expect(h.reader.get(s.maxClips)).toBe(30);
  });

  it('follows a load that was already in flight with a fresh one', async () => {
    const h = harness();
    h.table.rows = [row('demo.maxClips', '20')];
    const first = h.reader.refresh();
    h.table.rows = [row('demo.maxClips', '30', 2)];
    const second = h.reader.invalidate();
    await Promise.all([first, second]);
    expect(h.reader.get(s.maxClips)).toBe(30);
    expect(h.table.calls).toBe(2);
  });

  it('invalidate of an unrelated key set still reloads', async () => {
    const h = await loaded([]);
    await h.reader.invalidate(['demo.unknown']);
    expect(h.table.calls).toBe(1);
  });

  it('reports a fingerprint that is equal for equal tables and differs after a change', async () => {
    const a = await loaded([row('demo.maxClips', '20', 3), row('demo.mode', 'careful', 2)]);
    const b = await loaded([row('demo.mode', 'careful', 2), row('demo.maxClips', '20', 3)]);
    expect(a.reader.loadedVersion().fingerprint).toBe(b.reader.loadedVersion().fingerprint);
    expect(a.reader.loadedVersion()).toMatchObject({
      rowCount: 2,
      maxVersion: 3,
      staleSeconds: 0,
      invalidKeys: [],
    });
    b.table.rows = [row('demo.maxClips', '21', 4)];
    await b.reader.invalidate();
    expect(b.reader.loadedVersion().fingerprint).not.toBe(a.reader.loadedVersion().fingerprint);
  });

  it('reports nothing loaded before the first load', () => {
    const h = harness();
    expect(h.reader.loadedVersion()).toMatchObject({
      loadedAt: null,
      rowCount: 0,
      maxVersion: 0,
      staleSeconds: 0,
    });
  });
});
