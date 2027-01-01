import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  makeConnector,
  makeObject,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { AccountDeletionRepository } from '../account-deletion.repository';

describe.skipIf(!specDatabaseUrl)('AccountDeletionRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: AccountDeletionRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new AccountDeletionRepository(prisma);
  });

  afterAll(async () => close());

  const populate = async (userId: string) => {
    const orm = prisma.orm.public;
    const connector = await makeConnector(prisma, { userId, encryptedTokens: 'sealed' });
    const connectorId = connector.id;
    await makeObject(prisma, connector);
    await orm.WorkspaceAction.create({
      userId,
      connectorId,
      actionType: 'CREATE_ISSUE',
      payload: {},
    });
    await orm.WorkspaceSyncRun.create({ connectorId, status: 'COMPLETED', objectType: 'ISSUE' });
    await orm.WorkspaceHealthEvent.create({ connectorId, status: 'CONNECTED' });
    await orm.WebhookDelivery.create({ connectorId, provider: 'GITHUB', rawPayload: {} });
    await orm.WorkspaceEvent.create({
      connectorId,
      provider: 'GITHUB',
      eventType: 'e',
      correlationId: 'c',
      idempotencyKey: uid('key'),
      payload: {},
      payloadHash: 'h',
    });
    await orm.WorkspaceConnectorGrant.create({ connectorId, userId: 'peer', grantedBy: userId });
    const chain = await orm.WorkspaceChain.create({ userId, name: uid('chain'), dsl: {} });
    await orm.WorkspaceChainRun.create({ chainId: chain.id, userId, dslSnapshot: {} });
    await orm.AiActionApprovalQueue.create({ userId, actionKind: 'DRAFT', draftPayload: {} });
    await orm.UserDigestPreference.create({ userId });
    await orm.UserEmailSignature.create({ userId, name: 'n', body: 'b' });
    return connector;
  };

  it('removes everything of one user and leaves another user alone', async () => {
    const userId = uid('user');
    const bystander = uid('user');
    const connector = await populate(userId);
    const kept = await populate(bystander);

    const batch = await repository.findConnectorBatch(userId, 10);
    expect(batch).toEqual([{ id: connector.id, provider: 'GITHUB', encryptedTokens: 'sealed' }]);
    const connectors = await repository.purgeConnectors(userId, [connector.id]);
    const rows = await repository.purgeUserRows(userId);

    expect(connectors).toMatchObject({ complete: true, removed: 8 });
    expect(rows).toMatchObject({ complete: true, removed: 5 });
    expect(await repository.findConnectorBatch(userId, 10)).toEqual([]);
    expect(await repository.findConnectorBatch(bystander, 10)).toHaveLength(1);
    expect(
      await prisma.orm.public.WorkspaceObject.where({ connectorId: kept.id }).all(),
    ).toHaveLength(1);
    expect(await prisma.orm.public.WorkspaceChain.where({ userId: bystander }).all()).toHaveLength(
      1,
    );
    expect((await repository.purgeUserRows(userId)).removed).toBe(0);
  });

  it('replaces the user id on rows other people keep', async () => {
    const userId = uid('user');
    const orm = prisma.orm.public;
    const { id: connectorId } = await makeConnector(prisma);
    const policy = await orm.AiActionPolicy.create({
      name: uid('policy'),
      kind: 'ALLOW',
      createdBy: userId,
    });
    await orm.WorkspaceConnectorGrantAuditLog.create({
      connectorId,
      granteeUserId: 'peer',
      accessLevel: 'FULL',
      grantedBy: userId,
      grantedAt: new Date(),
      revokedBy: userId,
    });

    expect(await repository.detachUserReferences(userId, 'deleted-user-x')).toBe(3);

    expect((await orm.AiActionPolicy.where({ id: policy.id }).first())?.createdBy).toBeNull();
    expect(await orm.WorkspaceConnectorGrantAuditLog.where({ connectorId }).first()).toMatchObject({
      grantedBy: 'deleted-user-x',
      revokedBy: 'deleted-user-x',
    });
  });
});
