import { vi } from 'vitest';
import { SettingSource, type StoredSettingRow } from '@claw/shared-settings';

import { InMemorySettingsRepository } from '../../__tests__/support/in-memory-settings-repository.helper';
import { createSettingsReader } from '../../__tests__/support/settings-reader.helper';
import { routingSettingsRegistry } from '../../settings/routing.settings';
import { TunableSettingsSeederService } from '../tunable-settings-seeder.service';

function build() {
  const repository = new InMemorySettingsRepository();
  const reader = createSettingsReader(() => repository.list());
  const seeder = new TunableSettingsSeederService(repository as never, reader);
  return { repository, reader, seeder };
}

describe('TunableSettingsSeederService', () => {
  it('inserts the default of every definition on a fresh table', async () => {
    const { repository, seeder } = build();

    await expect(seeder.seed()).resolves.toBe(routingSettingsRegistry.definitions.length);

    expect(repository.rows.get('routing.cbFailureThreshold')).toMatchObject({
      value: '3',
      version: 1,
      updatedBy: null,
    });
    expect(repository.rows.get('routing.cbFailureWindowMs')?.value).toBe('60000');
    expect(repository.rows.get('routing.cbOpenDurationMs')?.value).toBe('60000');
    expect(repository.rows.get('routing.plannerMaxAttempts')?.value).toBe('2');
    expect(repository.rows.get('routing.semanticAnalyzerTimeoutMs')?.value).toBe('12000');
    expect(repository.rows.get('routing.semanticAnalyzerMaxAttempts')?.value).toBe('2');
    expect(repository.rows.get('routing.plannerTimeoutMs')?.value).toBe('15000');
    expect(repository.rows.get('routing.plannerTimeoutMs')?.defaultHash).toMatch(/^[0-9a-f]{16}$/u);
  });

  it('is idempotent: a second boot inserts nothing', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    const before = JSON.stringify([...repository.rows.values()]);

    await expect(seeder.seed()).resolves.toBe(0);

    expect(JSON.stringify([...repository.rows.values()])).toBe(before);
  });

  it('never overwrites a value an admin set, and adds only the key that is missing', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    repository.rows.set('routing.semanticAnalyzerTimeoutMs', {
      ...(repository.rows.get('routing.semanticAnalyzerTimeoutMs') as StoredSettingRow),
      value: '25000',
      version: 4,
    });
    repository.rows.delete('routing.plannerTimeoutMs');

    await expect(seeder.seed()).resolves.toBe(1);

    expect(repository.rows.get('routing.semanticAnalyzerTimeoutMs')).toMatchObject({
      value: '25000',
      version: 4,
    });
    expect(repository.rows.get('routing.plannerTimeoutMs')?.value).toBe('15000');
  });

  it('hands only the missing rows to the INSERT, never the whole registry', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    const insert = vi.spyOn(repository, 'insertDefaults');
    repository.rows.delete('routing.plannerTimeoutMs');

    await seeder.seed();

    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]?.[0].map((row) => row.key)).toEqual(['routing.plannerTimeoutMs']);
  });

  it('does not call the INSERT at all when nothing is missing', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    const insert = vi.spyOn(repository, 'insertDefaults');

    await seeder.seed();

    expect(insert).not.toHaveBeenCalled();
  });

  it('soft-fails on a database error: boot continues and the reader serves defaults', async () => {
    const { repository, reader, seeder } = build();
    repository.failList = true;

    await expect(seeder.onModuleInit()).resolves.toBeUndefined();

    expect(reader.get(routingSettingsRegistry.settings.plannerTimeoutMs)).toBe(15_000);
    expect(reader.inspect('routing.plannerTimeoutMs').source).toBe(SettingSource.Default);
    // Every routing key fails to its default, so the breaker keeps tripping on its old numbers too.
    expect(reader.get(routingSettingsRegistry.settings.cbFailureThreshold)).toBe(3);
  });

  it('loads the reader on boot so the first read already sees stored values', async () => {
    const { repository, reader, seeder } = build();
    await seeder.seed();
    repository.rows.set('routing.plannerTimeoutMs', {
      ...(repository.rows.get('routing.plannerTimeoutMs') as StoredSettingRow),
      value: '25000',
    });

    await seeder.onModuleInit();

    expect(reader.get(routingSettingsRegistry.settings.plannerTimeoutMs)).toBe(25_000);
  });
});
