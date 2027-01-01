import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import { EmailTemplateRepository } from '../email-template.repository';

describe.skipIf(!specDatabaseUrl)('EmailTemplateRepository on PostgreSQL', () => {
  let repository: EmailTemplateRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new EmailTemplateRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const add = (userId: string, name: string, isDefault = false) =>
    repository.create({ userId, name, subject: 's', body: 'b', isDefault });

  it('lists defaults first, then by name, only for the user', async () => {
    const userId = uid('user');
    await add(userId, 'b');
    await add(userId, 'c', true);
    await add(userId, 'a');
    await add(uid('user'), 'z', true);

    expect((await repository.listForUser(userId)).map((r) => r.name)).toEqual(['c', 'a', 'b']);
    expect((await repository.findDefaultForUser(userId))?.name).toBe('c');
    expect((await repository.findByName(userId, 'a'))?.body).toBe('b');
    expect(await repository.findByName(uid('user'), 'a')).toBeNull();
    await expect(add(userId, 'a')).rejects.toThrow();
  });

  it('clears the other defaults of one user, updates and deletes', async () => {
    const userId = uid('user');
    const keep = await add(userId, 'keep', true);
    const drop = await add(userId, 'drop', true);
    const foreign = await add(uid('user'), 'other', true);

    await repository.clearDefaultsForUser(userId, keep.id);

    expect((await repository.findById(keep.id))?.isDefault).toBe(true);
    expect((await repository.findById(drop.id))?.isDefault).toBe(false);
    expect((await repository.findById(foreign.id))?.isDefault).toBe(true);
    expect((await repository.update(drop.id, { body: 'new' })).body).toBe('new');
    await repository.deleteById(drop.id);
    expect(await repository.findById(drop.id)).toBeNull();
    await expect(repository.deleteById(drop.id)).rejects.toThrow('UserEmailTemplate');
    await expect(repository.update(drop.id, {})).rejects.toThrow();
  });
});
