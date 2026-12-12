import { vi } from 'vitest';
import { SettingSource, type StoredSettingRow } from '@claw/shared-settings';

import { InMemorySettingsRepository } from '../../__tests__/support/in-memory-settings-repository.helper';
import { createSettingsReader } from '../../__tests__/support/settings-reader.helper';
import { authSettingsRegistry } from '../../settings/auth.settings';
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

    await expect(seeder.seed()).resolves.toBe(authSettingsRegistry.definitions.length);

    expect(repository.rows.get('auth.refreshReuseGraceMs')).toMatchObject({
      value: '30000',
      version: 1,
      updatedBy: null,
    });
    expect(repository.rows.get('auth.sessionOnlyRefreshTtlSeconds')?.value).toBe('43200');
    expect(repository.rows.get('auth.pushMaxSubscriptionsPerUser')?.value).toBe('10');
    expect(repository.rows.get('auth.githubReadTimeoutMs')?.value).toBe('8000');
    expect(repository.rows.get('auth.githubReadTimeoutMs')?.defaultHash).toMatch(/^[0-9a-f]{16}$/u);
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
    repository.rows.set('auth.pushMaxSubscriptionsPerUser', {
      ...(repository.rows.get('auth.pushMaxSubscriptionsPerUser') as StoredSettingRow),
      value: '25',
      version: 4,
    });
    repository.rows.delete('auth.githubReadTimeoutMs');

    await expect(seeder.seed()).resolves.toBe(1);

    expect(repository.rows.get('auth.pushMaxSubscriptionsPerUser')).toMatchObject({
      value: '25',
      version: 4,
    });
    expect(repository.rows.get('auth.githubReadTimeoutMs')?.value).toBe('8000');
  });

  it('hands only the missing rows to the INSERT, never the whole registry', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    const insert = vi.spyOn(repository, 'insertDefaults');
    repository.rows.delete('auth.githubReadTimeoutMs');

    await seeder.seed();

    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]?.[0].map((row) => row.key)).toEqual(['auth.githubReadTimeoutMs']);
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

    expect(reader.get(authSettingsRegistry.settings.refreshReuseGraceMs)).toBe(30_000);
    expect(reader.inspect('auth.refreshReuseGraceMs').source).toBe(SettingSource.Default);
  });

  it('loads the reader on boot so the first read already sees stored values', async () => {
    const { repository, reader, seeder } = build();
    await seeder.seed();
    repository.rows.set('auth.githubReadTimeoutMs', {
      ...(repository.rows.get('auth.githubReadTimeoutMs') as StoredSettingRow),
      value: '2500',
    });

    await seeder.onModuleInit();

    expect(reader.get(authSettingsRegistry.settings.githubReadTimeoutMs)).toBe(2_500);
  });
});
