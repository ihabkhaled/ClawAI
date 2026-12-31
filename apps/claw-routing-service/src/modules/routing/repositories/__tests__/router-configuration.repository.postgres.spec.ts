import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  BillingModel,
  DeploymentType,
  RouterChainEntryRole,
  RouterConfigurationMode,
  RouterConfigurationStatus,
  RouterProvider,
} from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { ChainEntryInput } from '../../../router-configuration-admin/types/router-configuration-admin.types';
import { RouterConfigurationRepository } from '../router-configuration.repository';

describe.skipIf(!specDatabaseUrl)('RouterConfigurationRepository on PostgreSQL', () => {
  let repository: RouterConfigurationRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new RouterConfigurationRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const chainEntry = (modelAlias: string, over: Partial<ChainEntryInput> = {}): ChainEntryInput =>
    ({
      enabled: true,
      role: RouterChainEntryRole.PRIMARY,
      modelAlias,
      provider: RouterProvider.GEMINI,
      attemptTimeoutMs: 1000,
      retries: 0,
      triggers: [],
      skipWhenProviderCircuitOpen: true,
      billingModel: BillingModel.UNKNOWN,
      ...over,
    }) as ChainEntryInput;

  const deployment = async (): Promise<string> => {
    const modelKey = randomUUID();
    const definition = await prisma.orm.public.RouterModelRegistry.create({
      provider: 'config',
      modelKey,
      displayName: modelKey,
    });
    const row = await prisma.orm.public.ModelDeployment.create({
      definitionId: definition.id,
      deploymentKey: modelKey,
      provider: RouterProvider.GEMINI,
      providerModelId: 'flash',
      deploymentType: DeploymentType.CLOUD_API,
    });
    return row.id;
  };

  it('drafts, edits, publishes and copies revisions of a scope', async () => {
    const scope = randomUUID();
    expect(await repository.findPublishedSnapshot(scope)).toBeNull();
    expect(await repository.findPublishedRevision(scope)).toBeNull();
    expect(await repository.setEnabled(scope, true)).toBeNull();

    const draft = await repository.createDraft(scope);
    expect(draft).toMatchObject({
      revision: 1,
      status: RouterConfigurationStatus.DRAFT,
      enabled: false,
      entries: [],
    });
    const deploymentId = await deployment();
    const replaced = await repository.replaceEntries(draft.id, [
      chainEntry('first', {
        deploymentId,
        minConfidence: 0.5,
        maxCostMicroUsd: 7,
        triggers: [],
      }),
      chainEntry('second', { deploymentId: 'dangling' }),
    ]);
    expect(replaced?.entries.map((entry) => [entry.order, entry.modelAlias])).toEqual([
      [1, 'first'],
      [2, 'second'],
    ]);
    const edited = await repository.updateFields(draft.id, {
      mode: RouterConfigurationMode.HYBRID,
      minConfidence: 0.8,
    });
    expect(edited).toMatchObject({
      mode: RouterConfigurationMode.HYBRID,
      totalDeadlineMs: draft.totalDeadlineMs,
      maxAttempts: draft.maxAttempts,
    });
    expect((await repository.updateFields(draft.id, { maxAttempts: 2 }))?.maxAttempts).toBe(2);
    expect(await repository.updateFields('missing', {})).toBeNull();

    expect((await repository.publish(draft.id, 'admin'))?.status).toBe(
      RouterConfigurationStatus.PUBLISHED,
    );
    expect(await repository.publish(draft.id, 'admin')).toBeNull();
    expect(await repository.publish('missing', 'admin')).toBeNull();
    expect((await repository.setEnabled(scope, true))?.enabled).toBe(true);

    const snapshot = await repository.findPublishedSnapshot(scope);
    expect(snapshot).toMatchObject({ revision: 1, enabled: true, minConfidence: 0.8 });
    expect(snapshot?.entries).toMatchObject([
      { order: 1, deploymentId, deploymentProviderModelId: 'flash' },
      { order: 2, deploymentId: null, deploymentActivationState: null },
    ]);

    const next = await repository.createDraft(scope);
    expect(next).toMatchObject({ revision: 2, mode: RouterConfigurationMode.HYBRID });
    expect(next.entries.map((entry) => entry.modelAlias)).toEqual(['first', 'second']);
    await repository.publish(next.id, 'admin');

    const revisions = await repository.listRevisions({ scope, skip: 0, take: 10 });
    expect(revisions.total).toBe(2);
    expect(revisions.items.map((item) => item.revision)).toEqual([2, 1]);
    const superseded = await repository.listRevisions({
      scope,
      status: RouterConfigurationStatus.SUPERSEDED,
      skip: 0,
      take: 1,
    });
    expect(superseded).toMatchObject({ total: 1, items: [{ id: draft.id }] });
    expect((await repository.findRevisionById(draft.id))?.entries).toHaveLength(2);
    expect(await repository.findRevisionById('missing')).toBeNull();
    expect((await repository.findPublishedRevision(scope))?.id).toBe(next.id);
    expect((await repository.replaceEntries(next.id, []))?.entries).toEqual([]);
  });
});
