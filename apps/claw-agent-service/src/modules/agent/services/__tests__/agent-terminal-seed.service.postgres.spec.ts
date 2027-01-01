import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  agentRows,
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { AgentTerminalSeedService } from '../agent-terminal-seed.service';

describe.skipIf(!specDatabaseUrl)('AgentTerminalSeedService on PostgreSQL', () => {
  let service: AgentTerminalSeedService;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    service = new AgentTerminalSeedService(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('queues the brief for approval on the freshest connected session', async () => {
    const userId = randomUUID();
    const rows = agentRows(prisma);
    await rows.session(userId, { lastHeartbeatAt: at(-DAY_MS) });
    const fresh = await rows.session(userId, { lastHeartbeatAt: at(0) });

    const { terminalCommandId } = await service.seedCommand({ userId, brief: 'build it' });

    const command = await prisma.orm.public.TerminalCommand.where({
      id: terminalCommandId,
    }).first();
    expect(command).toMatchObject({
      sessionId: fresh.id,
      status: 'PENDING_APPROVAL',
      timeoutSeconds: 1800,
    });
    expect(command?.command).toContain('build it');
  });

  it('refuses when the user has no connected session', async () => {
    await expect(service.seedCommand({ userId: randomUUID(), brief: 'x' })).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'NO_ACTIVE_AGENT_DEVICE' }),
    });
  });
});
