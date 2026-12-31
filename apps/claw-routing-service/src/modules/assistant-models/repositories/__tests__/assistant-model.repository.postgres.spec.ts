import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AssistantModelRole, RouterProvider } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type AssistantModelSeedEntry } from '../../types/assistant-model.types';
import { AssistantModelRepository } from '../assistant-model.repository';

// The only spec that writes assistant models, so each role here is its own.
describe.skipIf(!specDatabaseUrl)('AssistantModelRepository on PostgreSQL', () => {
  let repository: AssistantModelRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new AssistantModelRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const candidate = (modelAlias: string): AssistantModelSeedEntry => ({
    role: AssistantModelRole.FILE_WRITER,
    order: 1,
    provider: RouterProvider.GEMINI,
    modelAlias,
    timeoutMs: 100,
    maxTokens: 10,
  });
  const aliases = async (role: AssistantModelRole): Promise<string[]> =>
    (await repository.findByRole(role)).map((row) => row.modelAlias);

  it('seeds a role only while it is empty, and replaces it wholesale', async () => {
    const role = AssistantModelRole.FILE_WRITER;

    expect(await repository.seedOnce([candidate('seeded')])).toBe(true);
    expect(await repository.seedOnce([candidate('again')])).toBe(false);
    expect(await aliases(role)).toEqual(['seeded']);

    const entry = { ...candidate('b'), enabled: false };
    await repository.replaceRole(role, [entry, { ...candidate('a'), enabled: true }]);
    expect(await repository.findByRole(role)).toMatchObject([
      { order: 1, modelAlias: 'b', enabled: false, deploymentId: null },
      { order: 2, modelAlias: 'a', enabled: true },
    ]);

    await repository.replaceRole(role, []);
    expect(await aliases(role)).toEqual([]);
  });
});
