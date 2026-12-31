import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import { ChainRepository } from '../chain.repository';
import { ChainTemplateRepository } from '../chain-template.repository';

describe.skipIf(!specDatabaseUrl)('chain repositories on PostgreSQL', () => {
  let repository: ChainRepository;
  let templates: ChainTemplateRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new ChainRepository(database.prisma);
    templates = new ChainTemplateRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const chain = (userId: string, name: string) =>
    repository.create({ userId, name, dsl: { steps: [] } });

  it('keeps chains per user by name and bumps the version in the same update', async () => {
    const userId = uid('user');
    const b = await chain(userId, 'b');
    const a = await chain(userId, 'a');
    await chain(uid('user'), 'a');

    expect((await repository.listForUser(userId)).map((c) => c.id)).toEqual([a.id, b.id]);
    expect((await repository.findByName(userId, 'b'))?.id).toBe(b.id);
    expect((await repository.findById(b.id))?.dsl).toEqual({ steps: [] });
    expect((await repository.update(b.id, { description: 'd' })).version).toBe(1);
    const bumped = await repository.update(b.id, { description: 'e' }, { bumpVersion: true });
    expect(bumped).toMatchObject({ version: 2, description: 'e' });
    await repository.deleteById(b.id);
    await expect(repository.deleteById(b.id)).rejects.toThrow('WorkspaceChain');
    await expect(repository.update(b.id, {}, { bumpVersion: true })).rejects.toThrow();
  });

  it('runs: steps in order, heartbeat and resume only in the right state', async () => {
    const userId = uid('user');
    const { id: chainId } = await chain(userId, 'c');
    const run = await repository.createRun({ chainId, userId, dslSnapshot: {}, status: 'FAILED' });
    const step = { runId: run.id, connectorId: 'c1', actionType: 'X' };
    const second = await repository.createStep({ ...step, stepId: 'two', stepIndex: 1 });
    await repository.createStep({ ...step, stepId: 'one', stepIndex: 0 });

    const found = await repository.findRunWithSteps(run.id);
    expect(found?.steps.map((s) => s.stepId)).toEqual(['one', 'two']);
    expect((await repository.updateStep(second.id, { output: { ok: true } })).output).toEqual({
      ok: true,
    });
    await repository.touchRunningRun(run.id);
    expect((await repository.findRunWithSteps(run.id))?.updatedAt).toEqual(run.updatedAt);

    expect(await repository.claimFailedRunForResume(run.id)).toBe(true);
    expect(await repository.claimFailedRunForResume(run.id)).toBe(false);
    expect((await repository.listRunsForChain(chainId, 5))[0]).toMatchObject({
      status: 'RUNNING',
      wasResumed: true,
    });
    expect((await repository.updateRun(run.id, { status: 'COMPLETED' })).status).toBe('COMPLETED');
    await expect(repository.updateRun('missing', {})).rejects.toThrow('WorkspaceChainRun');
    await expect(repository.updateStep('missing', {})).rejects.toThrow('WorkspaceChainRunStep');
  });

  it('fails only the silent running runs, and the step each was in', async () => {
    const userId = uid('user');
    const { id: chainId } = await chain(userId, 'o');
    const old = new Date('2000-01-01T00:00:00Z');
    const base = { chainId, userId, dslSnapshot: {}, status: 'RUNNING' } as const;
    const silent = await repository.createRun({ ...base, updatedAt: old });
    const alive = await repository.createRun(base);
    const step = { connectorId: 'c1', actionType: 'X', stepId: 's', stepIndex: 0 } as const;
    await repository.createStep({ ...step, runId: silent.id, status: 'RUNNING' });
    await repository.createStep({ ...step, runId: alive.id, status: 'RUNNING' });

    expect(
      await repository.markOrphanedRunsAsFailed(new Date('2001-01-01T00:00:00Z'), 'gone'),
    ).toBeGreaterThanOrEqual(1);

    expect(await repository.findRunWithSteps(silent.id)).toMatchObject({
      status: 'FAILED',
      error: 'gone',
      steps: [{ status: 'FAILED', errorClass: 'PERMANENT' }],
    });
    expect(await repository.findRunWithSteps(alive.id)).toMatchObject({
      status: 'RUNNING',
      steps: [{ status: 'RUNNING' }],
    });
  });

  it('upserts a template by key with its provider list', async () => {
    const key = uid('tpl');
    const data = {
      key,
      name: key,
      description: 'd',
      category: 'c',
      requiredProviders: ['GITHUB', 'SLACK'],
      dslTemplate: { a: 1 },
      version: 1,
    } as const;
    const first = await templates.upsert(key, { ...data, requiredProviders: ['GITHUB', 'SLACK'] });
    const second = await templates.upsert(key, {
      ...data,
      version: 2,
      requiredProviders: ['JIRA'],
    });

    expect(first.requiredProviders).toEqual(['GITHUB', 'SLACK']);
    expect(second).toMatchObject({ id: first.id, version: 2, requiredProviders: ['JIRA'] });
    expect((await templates.findByKey(key))?.id).toBe(first.id);
    expect((await templates.findAll()).map((t) => t.id)).toContain(first.id);
  });
});
