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
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { RecipeRunRepository } from '../recipe-run.repository';

describe.skipIf(!specDatabaseUrl)('RecipeRunRepository on PostgreSQL', () => {
  let repository: RecipeRunRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new RecipeRunRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const run = async (userId: string, recipeId?: string, over: Record<string, unknown> = {}) => {
    const owner =
      recipeId ??
      (await prisma.orm.public.Recipe.create({ userId, name: randomUUID(), dsl: {} })).id;
    return repository.createRun({
      recipeId: owner,
      userId,
      deviceId: 'device',
      params: { a: 1 },
      ...over,
    });
  };

  it('stores a run with ordered steps, scoped to its owner unless internal', async () => {
    const userId = randomUUID();
    const created = await run(userId);
    expect(
      await repository.createSteps([
        { recipeRunId: created.id, stepId: 'b', stepIndex: 1 },
        { recipeRunId: created.id, stepId: 'a', stepIndex: 0 },
      ]),
    ).toBe(2);

    expect(await repository.findRunByIdForUser(created.id, userId)).toEqual(created);
    expect(await repository.findRunByIdForUser(created.id, randomUUID())).toBeNull();
    const internal = await repository.findRunByIdInternal(created.id);
    expect(internal?.steps.map((step) => step.stepId)).toEqual(['a', 'b']);
    const owned = await repository.findRunWithSteps(created.id, userId);
    expect(owned?.steps.map((step) => step.stepId)).toEqual(['a', 'b']);
    expect(await repository.findRunWithSteps(created.id, randomUUID())).toBeNull();
    expect((await repository.findStepsForRun(created.id)).map((s) => s.stepIndex)).toEqual([0, 1]);
  });

  it('claims a pending step exactly once, then records its result', async () => {
    const { id } = await run(randomUUID());
    await repository.createSteps([{ recipeRunId: id, stepId: 'a', stepIndex: 0 }]);
    const [step] = await repository.findStepsForRun(id);
    const stepId = step?.id ?? '';
    const invocationId = randomUUID();

    const claims = await Promise.all([
      repository.claimPendingStep(stepId),
      repository.claimPendingStep(stepId),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    await repository.updateStep(stepId, { invocationId, output: { ok: true } });
    expect(await repository.findStepByInvocationId(invocationId)).toMatchObject({
      id: stepId,
      status: 'RUNNING',
      output: { ok: true },
    });
    expect((await repository.updateStepMetadata(stepId, { tries: [1] })).metadata).toEqual({
      tries: [1],
    });
    expect((await repository.updateRun(id, { status: 'RUNNING' })).status).toBe('RUNNING');
    await expect(repository.updateRun(randomUUID(), { status: 'FAILED' })).rejects.toThrow(
      'RecipeRun',
    );
    await expect(repository.updateStep(randomUUID(), {})).rejects.toThrow('RecipeRunStep');
    await expect(repository.updateStepMetadata(randomUUID(), {})).rejects.toThrow('RecipeRunStep');
  });

  it('pages one recipe’s runs newest first for their owner', async () => {
    const userId = randomUUID();
    const old = await run(userId, undefined, { createdAt: at(-DAY_MS) });
    const fresh = await run(userId, old.recipeId);
    await run(userId);

    const page = await repository.listRunsForRecipe(old.recipeId, userId, 1, 10);
    expect(page.total).toBe(2);
    expect(page.data.map((row) => row.id)).toEqual([fresh.id, old.id]);
    expect((await repository.listRunsForRecipe(old.recipeId, randomUUID(), 1, 10)).total).toBe(0);
  });
});
