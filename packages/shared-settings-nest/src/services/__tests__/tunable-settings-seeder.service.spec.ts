import { Logger } from '@nestjs/common';
import { vi } from 'vitest';
import {
  hashSettingText,
  SettingsError,
  SettingSource,
  type StoredSettingRow,
} from '@claw/shared-settings';

import { buildOptions } from '../../__tests__/support/module-options.helper';
import { demoRegistry } from '../../__tests__/support/demo-registry.helper';
import { InMemorySettingsRepository } from '../../__tests__/support/in-memory-settings-repository.helper';
import { createSettingsReader } from '../../__tests__/support/settings-reader.helper';
import { TunableSettingsSeederService } from '../tunable-settings-seeder.service';

function build() {
  const repository = new InMemorySettingsRepository();
  const reader = createSettingsReader(() => repository.list());
  const seeder = new TunableSettingsSeederService(repository as never, reader, buildOptions());
  return { repository, reader, seeder };
}

const LIMIT = 'demo.limit';

describe('TunableSettingsSeederService', () => {
  it('inserts the default of every definition on a fresh table', async () => {
    const { repository, seeder } = build();

    await expect(seeder.seed()).resolves.toBe(demoRegistry.definitions.length);

    expect(repository.rows.get(LIMIT)).toMatchObject({ value: '10', version: 1, updatedBy: null });
    expect(repository.rows.get('demo.ceiling')?.value).toBe('50');
    expect(repository.rows.get(LIMIT)?.defaultHash).toMatch(/^[0-9a-f]{16}$/u);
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
    repository.rows.set(LIMIT, {
      ...(repository.rows.get(LIMIT) as StoredSettingRow),
      value: '25',
      version: 4,
    });
    repository.rows.delete('demo.ceiling');

    await expect(seeder.seed()).resolves.toBe(1);

    expect(repository.rows.get(LIMIT)).toMatchObject({ value: '25', version: 4 });
    expect(repository.rows.get('demo.ceiling')?.value).toBe('50');
  });

  it('hands only the missing rows to the INSERT, and calls it not at all when nothing is missing', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    const insert = vi.spyOn(repository, 'insertDefaults');

    await seeder.seed();
    expect(insert).not.toHaveBeenCalled();

    repository.rows.delete('demo.ceiling');
    await seeder.seed();
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]?.[0].map((row) => row.key)).toEqual(['demo.ceiling']);
  });

  it('soft-fails on a database error: boot continues and the reader serves defaults', async () => {
    const { repository, reader, seeder } = build();
    repository.failList = true;

    await expect(seeder.onModuleInit()).resolves.toBeUndefined();

    expect(reader.get(demoRegistry.settings.limit)).toBe(10);
    expect(reader.inspect(LIMIT).source).toBe(SettingSource.Default);
    expect(() => reader.get(demoRegistry.settings.ceiling)).not.toThrow(SettingsError);
  });

  it('soft-fails on a thrown value that is not an Error too', async () => {
    const { repository, seeder } = build();
    vi.spyOn(repository, 'list').mockRejectedValueOnce('plain string');

    await expect(seeder.onModuleInit()).resolves.toBeUndefined();
  });

  it('loads the reader on boot so the first read already sees stored values', async () => {
    const { repository, reader, seeder } = build();
    await seeder.seed();
    repository.rows.set(LIMIT, {
      ...(repository.rows.get(LIMIT) as StoredSettingRow),
      value: '25',
    });

    await seeder.onModuleInit();

    expect(reader.get(demoRegistry.settings.limit)).toBe(25);
  });

  it('reports a row with no definition and a row on a superseded default, and still seeds', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    repository.rows.set('demo.removed', {
      key: 'demo.removed',
      value: '1',
      version: 1,
      updatedAt: new Date(0),
      updatedBy: null,
      defaultHash: null,
    });
    repository.rows.set(LIMIT, {
      ...(repository.rows.get(LIMIT) as StoredSettingRow),
      value: '7',
      defaultHash: hashSettingText('7'),
    });

    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});

    await expect(seeder.seed()).resolves.toBe(0);

    const warnings = warn.mock.calls.map((call) => String(call[0]));
    expect(
      warnings.some((line) => line.includes('no definition') && line.includes('demo.removed')),
    ).toBe(true);
    expect(
      warnings.some((line) => line.includes('superseded default') && line.includes(LIMIT)),
    ).toBe(true);
    warn.mockRestore();
  });
});
