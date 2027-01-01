import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  makeConnector,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ConnectorGrantRepository } from '../connector-grant.repository';

describe.skipIf(!specDatabaseUrl)('ConnectorGrantRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: ConnectorGrantRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new ConnectorGrantRepository(prisma);
  });

  afterAll(async () => close());

  it('keeps one grant per user and connector and audits a revocation', async () => {
    const { id: connectorId } = await makeConnector(prisma);
    const userId = uid('user');
    const first = await repository.upsert(connectorId, userId, 'owner', 'READ_ONLY');
    const second = await repository.upsert(connectorId, userId, 'other-owner', 'FULL');
    const peer = await repository.upsert(connectorId, uid('user'), 'owner', 'FULL');

    expect(second).toMatchObject({ id: first.id, accessLevel: 'FULL', grantedBy: 'other-owner' });
    expect((await repository.listForConnector(connectorId)).map((g) => g.id)).toEqual([
      first.id,
      peer.id,
    ]);
    expect((await repository.listForUser(userId)).map((g) => g.id)).toEqual([first.id]);
    expect((await repository.findForUserConnector(userId, connectorId))?.id).toBe(first.id);

    await repository.recordRevocation(second, 'admin');
    await repository.deleteOne(connectorId, userId);

    expect(await repository.findForUserConnector(userId, connectorId)).toBeNull();
    expect(
      await prisma.orm.public.WorkspaceConnectorGrantAuditLog.where({ connectorId }).all(),
    ).toMatchObject([
      {
        granteeUserId: userId,
        accessLevel: 'FULL',
        revokedBy: 'admin',
        grantedAt: second.createdAt,
      },
    ]);
  });
});
