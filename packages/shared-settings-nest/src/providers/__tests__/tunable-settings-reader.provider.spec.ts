import { CachedSettingsReader } from '@claw/shared-settings';
import { type FactoryProvider, Logger } from '@nestjs/common';
import { vi } from 'vitest';

import { buildOptions } from '../../__tests__/support/module-options.helper';
import { demoRegistry } from '../../__tests__/support/demo-registry.helper';
import { InMemorySettingsRepository } from '../../__tests__/support/in-memory-settings-repository.helper';
import { TunableSettingsMetricsSink } from '../../services/tunable-settings-metrics.sink';
import { tunableSettingsReaderProvider } from '../tunable-settings-reader.provider';

describe('tunableSettingsReaderProvider', () => {
  const provider = tunableSettingsReaderProvider as FactoryProvider<CachedSettingsReader>;

  it('provides the shared reader class, so other modules inject CachedSettingsReader by class', () => {
    expect(provider.provide).toBe(CachedSettingsReader);
  });

  it('builds a reader over the service registry that loads from the repository', async () => {
    const repository = new InMemorySettingsRepository();
    repository.rows.set('demo.limit', {
      key: 'demo.limit',
      value: '42',
      version: 2,
      updatedAt: new Date(0),
      updatedBy: null,
      defaultHash: null,
    });
    const options = buildOptions();

    const reader = await provider.useFactory(
      repository,
      new TunableSettingsMetricsSink(options),
      options,
    );
    await reader.ensureLoaded();

    expect(reader.get(demoRegistry.settings.limit)).toBe(42);
    expect(reader.get(demoRegistry.settings.ceiling)).toBe(50);
  });

  it('counts an invalid stored value on the metrics sink of the same module', async () => {
    const repository = new InMemorySettingsRepository();
    repository.rows.set('demo.limit', {
      key: 'demo.limit',
      value: '9999',
      version: 1,
      updatedAt: new Date(0),
      updatedBy: null,
      defaultHash: null,
    });
    const options = buildOptions();
    const sink = new TunableSettingsMetricsSink(options);

    const reader = await provider.useFactory(repository, sink, options);
    await reader.ensureLoaded();

    expect(reader.get(demoRegistry.settings.limit)).toBe(10);
    expect(sink.invalidCounts().get('demo.limit')).toBe(1);
  });

  it('logs a failed load through the Nest logger and keeps serving defaults', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const repository = new InMemorySettingsRepository();
    repository.failList = true;
    const options = buildOptions();
    const sink = new TunableSettingsMetricsSink(options);

    const reader = await provider.useFactory(repository, sink, options);
    await reader.ensureLoaded();

    expect(reader.get(demoRegistry.settings.limit)).toBe(10);
    expect(sink.loadFailureCount()).toBeGreaterThan(0);
    expect(warn.mock.calls.length + error.mock.calls.length).toBeGreaterThan(0);
    warn.mockRestore();
    error.mockRestore();
  });
});
