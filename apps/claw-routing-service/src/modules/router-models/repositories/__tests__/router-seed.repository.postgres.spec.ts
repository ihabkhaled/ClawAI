import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SeedApplyOutcome } from '../../../../common/enums';
import {
  BillingModel,
  DeploymentType,
  LowConfidenceAction,
  RouterChainEntryRole,
  RouterConfigurationMode,
  RouterProvider,
} from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type ChainSeedInput } from '../../types/router-chain-seed.types';
import { type SeedApplyInput } from '../../types/deployment-seed.types';
import { DeploymentSeedRepository } from '../deployment-seed.repository';
import { RouterChainSeedRepository } from '../router-chain-seed.repository';

describe.skipIf(!specDatabaseUrl)('Router seed repositories on PostgreSQL', () => {
  let chain: RouterChainSeedRepository;
  let seed: DeploymentSeedRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    chain = new RouterChainSeedRepository(prisma);
    seed = new DeploymentSeedRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const chainSeed = (name: string, scope: string, checksum = 'one'): ChainSeedInput => ({
    name,
    version: 1,
    checksum,
    configuration: {
      scope,
      revision: 1,
      mode: RouterConfigurationMode.CLOUD_FIRST,
      enabled: false,
      totalDeadlineMs: 5000,
      maxAttempts: 3,
      maxRouterInputTokens: 100,
      maxRouterOutputTokens: 100,
      minConfidence: 0.6,
      lowConfidenceAction: LowConfidenceAction.DETERMINISTIC_ONLY,
      failClosedWhenNoEligibleRouter: false,
      skipProviderOnProviderWideFailure: true,
      safeTraceLevel: 'FULL',
      legacyLocalRollbackEnabled: false,
    } as ChainSeedInput['configuration'],
    entries: [1, 2].map((order) => ({
      order,
      role: RouterChainEntryRole.PRIMARY,
      provider: RouterProvider.GEMINI,
      modelAlias: `alias-${String(order)}`,
      attemptTimeoutMs: 1000,
      retries: 0,
      triggers: [],
      billingModel: BillingModel.TOKEN,
    })),
  });
  const configurations = async (scope: string): Promise<Array<{ id: string; status: string }>> =>
    prisma.orm.public.RouterConfiguration.where({ scope }).all();

  it('seeds a published, disabled chain once', async () => {
    const [name, scope] = [randomUUID(), randomUUID()];

    expect(await chain.applyOnce(chainSeed(name, scope))).toBe(SeedApplyOutcome.APPLIED);
    expect(await chain.applyOnce(chainSeed(name, scope))).toBe(SeedApplyOutcome.ALREADY_APPLIED);
    expect(await chain.applyOnce(chainSeed(name, scope, 'two'))).toBe(
      SeedApplyOutcome.CHECKSUM_MISMATCH,
    );
    expect(await chain.applyOnce(chainSeed(randomUUID(), scope))).toBe(
      SeedApplyOutcome.ALREADY_APPLIED,
    );

    const [configuration, ...rest] = await configurations(scope);
    expect(rest).toEqual([]);
    expect(configuration).toMatchObject({ status: 'PUBLISHED', enabled: false });
    const entries = await prisma.orm.public.RouterChainEntry.where({
      configurationId: configuration?.id ?? '',
    }).all();
    expect(entries).toHaveLength(2);
  });

  it('writes nothing when a chain entry cannot be written', async () => {
    const [name, scope] = [randomUUID(), randomUUID()];
    const input = chainSeed(name, scope);
    const [entry] = input.entries;

    await expect(
      chain.applyOnce({ ...input, entries: entry === undefined ? [] : [entry, entry] }),
    ).rejects.toThrow(/duplicate|unique/i);

    expect(await configurations(scope)).toEqual([]);
    expect(await prisma.orm.public.SeedExecution.where({ name }).all()).toEqual([]);
  });

  it('backfills deployments once per version and only fills gaps on a new one', async () => {
    const modelKey = `model-${randomUUID()}`;
    const definition = await prisma.orm.public.RouterModelRegistry.create({
      provider: 'seed',
      modelKey,
      displayName: modelKey,
    });
    const found = (await seed.findDefinitionsForBackfill()).filter((r) => r.id === definition.id);
    expect(found).toMatchObject([{ modelKey, isLocal: false }]);
    const name = randomUUID();
    const input = (version: number, checksum: string, keys: string[]): SeedApplyInput => ({
      name,
      version,
      checksum,
      deployments: keys.map((deploymentKey) => ({
        definitionId: definition.id,
        deploymentKey,
        provider: RouterProvider.GEMINI,
        providerModelId: modelKey,
        deploymentType: DeploymentType.CLOUD_API,
      })) as SeedApplyInput['deployments'],
    });
    const rows = async (): Promise<Array<{ id: string; providerModelId: string }>> =>
      prisma.orm.public.ModelDeployment.where({ definitionId: definition.id }).all();

    expect(await seed.applyOnce(input(1, 'a', [`${modelKey}-1`]))).toBe(SeedApplyOutcome.APPLIED);
    expect(await seed.applyOnce(input(1, 'a', []))).toBe(SeedApplyOutcome.ALREADY_APPLIED);
    expect(await seed.applyOnce(input(1, 'b', []))).toBe(SeedApplyOutcome.CHECKSUM_MISMATCH);
    const [first] = await rows();
    await prisma.orm.public.ModelDeployment.where({ id: first?.id ?? '' }).updateFirst({
      providerModelId: 'admin-edit',
    });

    expect(await seed.applyOnce(input(2, 'c', [`${modelKey}-1`, `${modelKey}-2`]))).toBe(
      SeedApplyOutcome.APPLIED,
    );

    const after = await rows();
    expect(after).toHaveLength(2);
    expect(after.find((row) => row.id === first?.id)?.providerModelId).toBe('admin-edit');
  });
});
