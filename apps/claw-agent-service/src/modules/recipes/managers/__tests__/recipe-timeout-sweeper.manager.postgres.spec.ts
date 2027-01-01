import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { RecipeRunnerManager } from '../recipe-runner.manager';
import { RecipeTimeoutSweeperManager } from '../recipe-timeout-sweeper.manager';

describe.skipIf(!specDatabaseUrl)('RecipeTimeoutSweeperManager on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
  });

  afterAll(async () => close());

  it('times out only running runs past the wall clock, and carries on after a failure', async () => {
    const userId = randomUUID();
    const recipe = await prisma.orm.public.Recipe.create({ userId, name: 'r', dsl: {} });
    const run = (status: 'RUNNING' | 'PENDING', startedAt: Date) =>
      prisma.orm.public.RecipeRun.create({
        recipeId: recipe.id,
        userId,
        deviceId: 'd',
        params: {},
        status,
        startedAt,
      });
    const first = await run('RUNNING', at(-30 * DAY_MS));
    const second = await run('RUNNING', at(-30 * DAY_MS));
    const fresh = await run('RUNNING', at(0));
    const waiting = await run('PENDING', at(-30 * DAY_MS));
    const timeOut = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(undefined);

    await new RecipeTimeoutSweeperManager(prisma, {
      timeOut,
    } as unknown as RecipeRunnerManager).sweep();

    const called = timeOut.mock.calls.map(([id]) => id as string);
    expect(called).toEqual(expect.arrayContaining([first.id, second.id]));
    expect(called).not.toContain(fresh.id);
    expect(called).not.toContain(waiting.id);
  });
});
