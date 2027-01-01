import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ScheduledCommandStatus } from '../../../../common/enums/scheduled-command-status.enum';
import {
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { ScheduledCommandRepository } from '../scheduled-command.repository';

describe.skipIf(!specDatabaseUrl)('ScheduledCommandRepository on PostgreSQL', () => {
  let repository: ScheduledCommandRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new ScheduledCommandRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const routine = (userId: string, over: Record<string, unknown> = {}) =>
    repository.create({
      userId,
      name: 'nightly',
      command: 'make',
      intervalMinutes: 60,
      nextRunAt: at(DAY_MS),
      ...over,
    });

  it('stores a routine with its list and reads it only for its owner', async () => {
    const userId = randomUUID();
    const created = await routine(userId, { runnerLabels: ['a', 'b'] });

    expect(created).toMatchObject({ runnerLabels: ['a', 'b'], webhookSecretVersion: 0 });
    expect(await repository.findById(created.id)).toEqual(created);
    expect(await repository.findByIdForUser(created.id, userId)).toEqual(created);
    expect(await repository.findByIdForUser(created.id, randomUUID())).toBeNull();
    expect(await repository.findByIdForUser(randomUUID(), userId)).toBeNull();
  });

  it('returns only enabled, due routines, soonest first', async () => {
    const userId = randomUUID();
    const late = await routine(userId, { nextRunAt: new Date('2000-01-02T00:00:00.000Z') });
    const early = await routine(userId, { nextRunAt: new Date('2000-01-01T00:00:00.000Z') });
    const paused = await routine(userId, {
      nextRunAt: new Date('2000-01-01T00:00:00.000Z'),
      status: ScheduledCommandStatus.PAUSED,
    });
    await routine(userId);

    const due = await repository.findDueForUser(new Date('2001-01-01T00:00:00.000Z'), 50);
    const mine = due.filter((row) => row.userId === userId).map((row) => row.id);
    expect(mine).toEqual([early.id, late.id]);
    expect(mine).not.toContain(paused.id);
  });

  it('changes webhook flags, secret version, status and run marks', async () => {
    const userId = randomUUID();
    const { id } = await routine(userId);
    const next = new Date('2035-05-05T05:05:05.000Z');

    expect((await repository.setWebhookEnabled(id, true)).webhookEnabled).toBe(true);
    expect((await repository.setWebhookSecretsEnabled(id, true)).webhookSecretsEnabled).toBe(true);
    await repository.rotateWebhookSecret(id);
    expect((await repository.rotateWebhookSecret(id)).webhookSecretVersion).toBe(2);
    const ran = await repository.markRun(id, 'command-1', next);
    expect(ran).toMatchObject({ lastCommandId: 'command-1', nextRunAt: next });
    expect(ran.lastRunAt).toBeInstanceOf(Date);
    const disabled = await repository.setStatus(id, ScheduledCommandStatus.DISABLED);
    expect(disabled.status).toBe(ScheduledCommandStatus.DISABLED);
  });

  it('lists by status then next run, deletes, and refuses an unknown id', async () => {
    const userId = randomUUID();
    const paused = await routine(userId, { status: ScheduledCommandStatus.PAUSED });
    const enabled = await routine(userId);

    const list = await repository.listByUser(userId);
    expect(list.map((row) => row.id)).toEqual([enabled.id, paused.id]);
    await repository.deleteById(paused.id);
    expect(await repository.findById(paused.id)).toBeNull();

    const missing = randomUUID();
    await expect(repository.deleteById(missing)).rejects.toThrow('ScheduledCommand');
    await expect(repository.setWebhookEnabled(missing, true)).rejects.toThrow('ScheduledCommand');
    await expect(repository.setWebhookSecretsEnabled(missing, true)).rejects.toThrow(
      'ScheduledCommand',
    );
    await expect(repository.rotateWebhookSecret(missing)).rejects.toThrow('ScheduledCommand');
    await expect(repository.markRun(missing, 'c', new Date())).rejects.toThrow('ScheduledCommand');
    await expect(repository.setStatus(missing, ScheduledCommandStatus.PAUSED)).rejects.toThrow(
      'ScheduledCommand',
    );
  });
});
