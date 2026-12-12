import { vi } from 'vitest';
import { SettingSource, type StoredSettingRow } from '@claw/shared-settings';

import { InMemorySettingsRepository } from '../../__tests__/support/in-memory-settings-repository.helper';
import { createSettingsReader } from '../../__tests__/support/settings-reader.helper';
import { chatSettingsRegistry } from '../../settings/chat.settings';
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

    await expect(seeder.seed()).resolves.toBe(chatSettingsRegistry.definitions.length);

    expect(repository.rows.get('chat.generationConcurrencyMaxPerUser')).toMatchObject({
      value: '10',
      version: 1,
      updatedBy: null,
    });
    expect(repository.rows.get('chat.generationConcurrencySlotTtlMs')?.value).toBe('600000');
    expect(repository.rows.get('chat.maxPromptTemplatesPerUser')?.value).toBe('200');
    expect(repository.rows.get('chat.webFetchesPerAnswer')?.value).toBe('8');
    expect(repository.rows.get('chat.webSearchesPerAnswer')?.value).toBe('4');
    expect(repository.rows.get('chat.webSearchesPerAnswer')?.defaultHash).toMatch(
      /^[0-9a-f]{16}$/u,
    );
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
    repository.rows.set('chat.maxPromptTemplatesPerUser', {
      ...(repository.rows.get('chat.maxPromptTemplatesPerUser') as StoredSettingRow),
      value: '250',
      version: 4,
    });
    repository.rows.delete('chat.webSearchesPerAnswer');

    await expect(seeder.seed()).resolves.toBe(1);

    expect(repository.rows.get('chat.maxPromptTemplatesPerUser')).toMatchObject({
      value: '250',
      version: 4,
    });
    expect(repository.rows.get('chat.webSearchesPerAnswer')?.value).toBe('4');
  });

  it('hands only the missing rows to the INSERT, never the whole registry', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    const insert = vi.spyOn(repository, 'insertDefaults');
    repository.rows.delete('chat.webSearchesPerAnswer');

    await seeder.seed();

    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]?.[0].map((row) => row.key)).toEqual(['chat.webSearchesPerAnswer']);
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

    expect(reader.get(chatSettingsRegistry.settings.webSearchesPerAnswer)).toBe(4);
    expect(reader.inspect('chat.webSearchesPerAnswer').source).toBe(SettingSource.Default);
    // Every chat key fails to its default: with no table ever read, no key throws and none is guessed.
    for (const definition of chatSettingsRegistry.definitions) {
      expect(reader.get(definition)).toBe(definition.default);
    }
  });

  it('loads the reader on boot so the first read already sees stored values', async () => {
    const { repository, reader, seeder } = build();
    await seeder.seed();
    repository.rows.set('chat.webSearchesPerAnswer', {
      ...(repository.rows.get('chat.webSearchesPerAnswer') as StoredSettingRow),
      value: '9',
    });

    await seeder.onModuleInit();

    expect(reader.get(chatSettingsRegistry.settings.webSearchesPerAnswer)).toBe(9);
  });
});
