import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ServerState } from '../../../../common/enums/server-status.enum';
import {
  serverRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { PendingServersRepository } from '../pending-servers.repository';

describe.skipIf(!specDatabaseUrl)('PendingServersRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: PendingServersRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PendingServersRepository(prisma);
  });

  afterAll(async () => close());

  it('lists the queue oldest first with tools and only the presence of a credential', async () => {
    const userId = uid('user');
    const at = (day: number): Date => new Date(Date.UTC(2020, 0, day));
    const later = await serverRow(prisma, userId, { createdAt: at(2) });
    const earlier = await serverRow(prisma, userId, { createdAt: at(1) });
    await prisma.orm.public.McpServerCredential.create({
      userId,
      serverId: earlier.id,
      kind: 'BEARER_TOKEN',
      headerName: 'Authorization',
      ciphertext: 'secret',
    });
    for (const localName of ['b', 'a']) {
      await prisma.orm.public.McpServerTool.create({
        serverId: earlier.id,
        name: localName,
        localName,
        description: 'd',
        inputSchema: {},
        schemaHash: 'h',
      });
    }

    const mine = (await repository.findByStatus(ServerState.PENDING_APPROVAL)).filter(
      (row) => row.ownerUserId === userId,
    );

    expect(mine.map((row) => row.id)).toEqual([earlier.id, later.id]);
    expect(mine[0]).toMatchObject({
      hasCredential: true,
      tools: [{ name: 'a' }, { name: 'b' }],
      decidedAt: null,
    });
    expect(mine[1]?.hasCredential).toBe(false);
    expect(JSON.stringify(mine)).not.toContain('secret');
    expect((await repository.findById(earlier.id))?.createdAt).toEqual(at(1));
    expect(await repository.findById(uid('server'))).toBeNull();
  });

  it('lets one admin decide, only from an allowed state', async () => {
    const { id } = await serverRow(prisma, uid('user'));
    const decide = (admin: string): Promise<boolean> =>
      repository.decide(id, [ServerState.PENDING_APPROVAL], ServerState.REJECTED, admin, 'no');

    const results = await Promise.all([decide('one'), decide('two')]);

    expect([...results].sort()).toEqual([false, true]);
    const row = await repository.findById(id);
    expect(row).toMatchObject({ status: ServerState.REJECTED, decisionReason: 'no' });
    expect(row?.decidedAt).toBeInstanceOf(Date);
  });
});
