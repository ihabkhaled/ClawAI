import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { RecipeRepository } from '../recipe.repository';

describe.skipIf(!specDatabaseUrl)('RecipeRepository on PostgreSQL', () => {
  let repository: RecipeRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new RecipeRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const recipe = (userId: string, name: string, over: Record<string, unknown> = {}) =>
    repository.create({ userId, name, dsl: { steps: [1, 2] }, ...over });

  it('stores a recipe and finds it by id or name only for its owner', async () => {
    const userId = randomUUID();
    const created = await recipe(userId, 'deploy');

    expect(created).toMatchObject({ version: 1, isEnabled: true, dsl: { steps: [1, 2] } });
    expect(await repository.findByIdForUser(created.id, userId)).toEqual(created);
    expect(await repository.findByNameForUser('deploy', userId)).toEqual(created);
    expect(await repository.findByIdForUser(created.id, randomUUID())).toBeNull();
    expect(await repository.findByNameForUser('deploy', randomUUID())).toBeNull();
    await expect(recipe(userId, 'deploy')).rejects.toThrow();
  });

  it('bumps the version only when asked and deletes once', async () => {
    const { id } = await recipe(randomUUID(), 'a');

    expect(await repository.update(id, { description: 'd' })).toMatchObject({ version: 1 });
    expect(await repository.update(id, { description: 'e' }, true)).toMatchObject({
      version: 2,
      description: 'e',
    });
    await repository.deleteById(id);
    await expect(repository.deleteById(id)).rejects.toThrow('Recipe');
    await expect(repository.update(id, { description: 'f' })).rejects.toThrow('Recipe');
  });

  it('lists by last change and searches name or description literally', async () => {
    const userId = randomUUID();
    const percent = await recipe(userId, '100% done', { updatedAt: at(-2 * DAY_MS) });
    const described = await recipe(userId, 'other', {
      description: 'Builds the Docker image',
      updatedAt: at(-DAY_MS),
    });
    const disabled = await recipe(userId, '100 percent', { isEnabled: false });
    await recipe(randomUUID(), '100% done');
    const ids = async (query: Record<string, unknown>): Promise<string[]> =>
      (await repository.list({ page: 1, pageSize: 10, ...query }, userId)).data.map((r) => r.id);

    expect(await ids({})).toEqual([disabled.id, described.id, percent.id]);
    expect(await ids({ search: '100%' })).toEqual([percent.id]);
    expect(await ids({ search: 'docker' })).toEqual([described.id]);
    expect(await ids({ search: '' })).toHaveLength(3);
    expect(await ids({ isEnabled: false })).toEqual([disabled.id]);
    expect((await repository.list({ page: 2, pageSize: 2 }, userId)).total).toBe(3);
  });
});
