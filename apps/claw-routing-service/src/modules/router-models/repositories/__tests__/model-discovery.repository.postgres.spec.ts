import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  BillingModel,
  DeploymentActivationState,
  RouterChainEntryRole,
  RouterProvider,
} from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type DiscoveredModel } from '../../types/model-discovery.types';
import { ModelDiscoveryRepository } from '../model-discovery.repository';

describe.skipIf(!specDatabaseUrl)('ModelDiscoveryRepository on PostgreSQL', () => {
  let repository: ModelDiscoveryRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new ModelDiscoveryRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const listed = (provider: string, modelKey: string): DiscoveredModel =>
    ({
      provider,
      modelKey,
      displayName: modelKey,
      adapterFamily: 'OPENAI_COMPATIBLE',
    }) as DiscoveredModel;
  const deployments = async (
    modelKey: string,
  ): Promise<Array<{ id: string; activationState: string; runtimeProviderKey: string | null }>> =>
    prisma.orm.public.ModelDeployment.where({ providerModelId: modelKey }).all();

  it('imports a catalogue once and keeps curated names on a re-import', async () => {
    const provider = `vendor-${randomUUID()}`;
    const modelKey = `model-${randomUUID()}`;
    const models = [listed(provider, modelKey), listed(provider, '  ')];

    expect(await repository.importModels(models)).toEqual({
      definitionsCreated: 1,
      deploymentsCreated: 1,
      skipped: 1,
    });
    await prisma.orm.public.RouterModelRegistry.where({ provider, modelKey }).updateFirst({
      displayName: 'Curated',
    });
    await repository.importModels(models);

    const definition = await prisma.orm.public.RouterModelRegistry.where({ provider }).all();
    expect(definition).toMatchObject([{ displayName: 'Curated' }]);
    expect(definition[0]?.lastSyncedAt).toBeInstanceOf(Date);
    expect(await deployments(modelKey)).toMatchObject([
      {
        activationState: DeploymentActivationState.REQUIRES_VALIDATION,
        runtimeProviderKey: provider.toUpperCase(),
      },
    ]);
  });

  it('activates only endpoints still waiting for validation', async () => {
    const modelKey = `model-${randomUUID()}`;
    await repository.importModels([listed('vendor', modelKey)]);
    const [row] = await deployments(modelKey);
    const id = row?.id ?? '';

    expect(await repository.activateDeployments([])).toBe(0);
    expect(await repository.activateDeployments([id])).toBe(1);
    expect(await repository.activateDeployments([id])).toBe(0);
    expect(await repository.findAliasCandidates()).toContainEqual({
      deploymentId: id,
      provider: RouterProvider.CUSTOM_OPENAI_COMPATIBLE,
      providerModelId: modelKey,
    });
  });

  it('links an unresolved chain entry to a deployment', async () => {
    const configuration = await prisma.orm.public.RouterConfiguration.create({
      scope: randomUUID(),
      revision: 1,
    });
    const entry = await prisma.orm.public.RouterChainEntry.create({
      configurationId: configuration.id,
      order: 1,
      role: RouterChainEntryRole.PRIMARY,
      provider: RouterProvider.GEMINI,
      modelAlias: 'alias',
      billingModel: BillingModel.UNKNOWN,
    });
    const unresolved = async (): Promise<string[]> =>
      (await repository.findUnresolvedChainEntries()).map((row) => row.id);
    expect(await unresolved()).toContain(entry.id);

    await repository.linkChainEntry(entry.id, 'deployment-1');

    expect(await unresolved()).not.toContain(entry.id);
    await expect(repository.linkChainEntry('missing', 'd')).rejects.toThrow('RouterChainEntry');
  });
});
