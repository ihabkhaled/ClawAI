import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TerminalCommandStatus } from '../../../../common/enums/terminal-command-status.enum';
import {
  agentRows,
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { AgentCommandRepository } from '../agent-command.repository';

describe.skipIf(!specDatabaseUrl)('AgentCommandRepository on PostgreSQL', () => {
  let repository: AgentCommandRepository;
  let rows: ReturnType<typeof agentRows>;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new AgentCommandRepository(database.prisma);
    rows = agentRows(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const owner = async (): Promise<{ userId: string; sessionId: string }> => {
    const userId = randomUUID();
    return { userId, sessionId: (await rows.session(userId)).id };
  };

  const ask = (
    { userId, sessionId }: { userId: string; sessionId: string },
    over: Record<string, unknown> = {},
  ) => repository.create({ userId, sessionId, command: 'ls', expiresAt: at(DAY_MS), ...over });

  it('stores a command with defaults and pages the owner’s newest first', async () => {
    const mine = await owner();
    const old = await ask(mine, { requestedAt: at(-DAY_MS) });
    const fresh = await ask(mine, { status: TerminalCommandStatus.APPROVED });
    await ask(await owner());

    expect(await repository.findById(old.id)).toEqual(old);
    expect(old).toMatchObject({ status: TerminalCommandStatus.PENDING_APPROVAL, stdout: null });
    const all = await repository.findAll({ page: 1, pageSize: 10 }, mine.userId);
    expect(all.total).toBe(2);
    expect(all.data.map((row) => row.id)).toEqual([fresh.id, old.id]);
    const filtered = await repository.findAll(
      {
        page: 1,
        pageSize: 10,
        sessionId: mine.sessionId,
        status: TerminalCommandStatus.APPROVED,
      },
      mine.userId,
    );
    expect(filtered.data.map((row) => row.id)).toEqual([fresh.id]);
  });

  it('hands a session at most five approved, unexpired commands in approval order', async () => {
    const mine = await owner();
    const approved = TerminalCommandStatus.APPROVED;
    const ids: string[] = [];
    for (let index = 6; index > 0; index -= 1) {
      ids.push((await ask(mine, { status: approved, approvedAt: at(-index * 1000) })).id);
    }
    await ask(mine, { status: approved, expiresAt: at(-DAY_MS), approvedAt: at(-DAY_MS) });

    const next = await repository.findApprovedForSession(mine.sessionId);
    expect(next.map((row) => row.id)).toEqual(ids.slice(0, 5));
  });

  it('starts an approved command once and only for its session, and updates it', async () => {
    const mine = await owner();
    const { id } = await ask(mine, { status: TerminalCommandStatus.APPROVED });

    expect(await repository.tryStartExecution(id, randomUUID())).toBeNull();
    expect((await repository.tryStartExecution(id, mine.sessionId))?.status).toBe(
      TerminalCommandStatus.EXECUTING,
    );
    expect(await repository.tryStartExecution(id, mine.sessionId)).toBeNull();
    expect(await repository.update(id, { exitCode: 0, stdout: 'ok' })).toMatchObject({
      exitCode: 0,
      stdout: 'ok',
    });
    await expect(repository.update(randomUUID(), { exitCode: 1 })).rejects.toThrow(
      'TerminalCommand',
    );
  });

  it('expires stale approvals and fails stuck runs', async () => {
    const mine = await owner();
    const long = new Date('2003-01-01T00:00:00.000Z');
    const before = new Date('2004-01-01T00:00:00.000Z');
    const stale = await ask(mine, { expiresAt: long });
    const waiting = await ask(mine);
    const stuck = await ask(mine, { status: TerminalCommandStatus.EXECUTING, startedAt: long });

    expect(await repository.expireStaleCommands(before)).toBeGreaterThanOrEqual(1);
    expect(await repository.resetStuckExecuting(before)).toBeGreaterThanOrEqual(1);
    expect((await repository.findById(stale.id))?.status).toBe(TerminalCommandStatus.EXPIRED);
    expect((await repository.findById(waiting.id))?.status).toBe(
      TerminalCommandStatus.PENDING_APPROVAL,
    );
    expect(await repository.findById(stuck.id)).toMatchObject({
      status: TerminalCommandStatus.FAILED,
      stderr: 'Command timed out during execution',
    });
  });
});
