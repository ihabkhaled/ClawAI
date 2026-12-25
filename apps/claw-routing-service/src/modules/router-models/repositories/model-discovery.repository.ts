import { Injectable, Logger } from '@nestjs/common';
import { type Prisma, type RouterProvider } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DISCOVERY_METADATA_SOURCE } from '../constants/model-discovery.constants';
import {
  MODEL_IMPORT_CHUNK_SIZE,
  MODEL_IMPORT_TRANSACTION_TIMEOUT_MS,
} from '../constants/model-import.constants';
import { byProvider, inChunks, registryKey, toImportRow } from '../utilities/model-import.utility';
import type {
  AliasMatchCandidate,
  DiscoveredModel,
  DiscoveryImportResult,
  ModelImportRow,
} from '../types/model-discovery.types';

@Injectable()
export class ModelDiscoveryRepository {
  private readonly logger = new Logger(ModelDiscoveryRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Imports a connector catalogue as definitions and their endpoints.
   *
   * A ModelDeployment needs a RouterModelRegistry definition to point at, and on
   * this installation the registry is empty, so discovery creates both. The
   * definition is upserted by its natural key and the deployment by its
   * deploymentKey, making a re-import a no-op rather than a duplicate.
   *
   * Every deployment lands in the schema's REQUIRES_VALIDATION default.
   * Discovery proves a model is LISTED; only a health check proves it is
   * USABLE, and conflating the two would make an unreachable endpoint routable.
   */
  async importModels(models: readonly DiscoveredModel[]): Promise<DiscoveryImportResult> {
    const rows = models.map(toImportRow).filter((row): row is ModelImportRow => row !== null);
    const skipped = models.length - rows.length;

    // All or nothing: a failed import leaves the registry as it was.
    const definitionsCreated = await this.prisma.$transaction(
      async (tx) => {
        let discovered = 0;
        for (const chunk of inChunks(rows, MODEL_IMPORT_CHUNK_SIZE)) {
          const sources = await this.importChunk(tx, chunk);
          discovered += sources.filter((source) => source === DISCOVERY_METADATA_SOURCE).length;
        }
        return discovered;
      },
      { timeout: MODEL_IMPORT_TRANSACTION_TIMEOUT_MS },
    );

    const deploymentsCreated = rows.length;
    this.logger.log(
      `importModels: definitions=${String(definitionsCreated)} deployments=${String(deploymentsCreated)} skipped=${String(skipped)}`,
    );
    return { definitionsCreated, deploymentsCreated, skipped };
  }

  /** Stores one chunk; returns the metadata source of each row's definition. */
  private async importChunk(
    tx: Prisma.TransactionClient,
    rows: readonly ModelImportRow[],
  ): Promise<Array<string | undefined>> {
    const keys = byProvider(rows.map((row) => row.definition));
    const stored = await tx.routerModelRegistry.findMany({
      where: { OR: keys },
      select: { provider: true, modelKey: true },
    });
    const seen = new Set(stored.map(registryKey));
    const added: ModelImportRow['definition'][] = [];
    const listedAgain: ModelImportRow['definition'][] = [];
    for (const { definition } of rows) {
      const key = registryKey(definition);
      (seen.has(key) ? listedAgain : added).push(definition);
      seen.add(key);
    }
    if (added.length > 0) await tx.routerModelRegistry.createMany({ data: added });
    // Never clobber curated or admin-edited metadata on a re-import.
    if (listedAgain.length > 0) {
      await tx.routerModelRegistry.updateMany({
        where: { OR: byProvider(listedAgain) },
        data: { lastSyncedAt: new Date() },
      });
    }

    const definitions = await tx.routerModelRegistry.findMany({
      where: { OR: keys },
      select: { id: true, provider: true, modelKey: true, metadataSource: true },
    });
    const byKey = new Map(definitions.map((row) => [registryKey(row), row]));
    await this.importDeployments(
      tx,
      rows.map((row) => ({
        ...row.deployment,
        definitionId: byKey.get(registryKey(row.definition))?.id ?? '',
      })),
    );
    return rows.map((row) => byKey.get(registryKey(row.definition))?.metadataSource);
  }

  private async importDeployments(
    tx: Prisma.TransactionClient,
    deployments: readonly Prisma.ModelDeploymentCreateManyInput[],
  ): Promise<void> {
    const stored = await tx.modelDeployment.findMany({
      where: { deploymentKey: { in: deployments.map((row) => row.deploymentKey) } },
      select: { deploymentKey: true },
    });
    const seen = new Set(stored.map((row) => row.deploymentKey));
    const added: Prisma.ModelDeploymentCreateManyInput[] = [];
    const listedAgain = new Map<string | null, string[]>();
    for (const row of deployments) {
      if (seen.has(row.deploymentKey)) {
        const provider = row.runtimeProviderKey ?? null;
        listedAgain.set(provider, [...(listedAgain.get(provider) ?? []), row.deploymentKey]);
      } else {
        added.push(row);
        seen.add(row.deploymentKey);
      }
    }
    if (added.length > 0) await tx.modelDeployment.createMany({ data: added });
    for (const [runtimeProviderKey, deploymentKeys] of listedAgain) {
      await tx.modelDeployment.updateMany({
        where: { deploymentKey: { in: deploymentKeys } },
        data: { runtimeProviderKey },
      });
    }
  }

  /** Deployments a chain alias may resolve to. */
  async findAliasCandidates(): Promise<AliasMatchCandidate[]> {
    const rows = await this.prisma.modelDeployment.findMany({
      select: { id: true, provider: true, providerModelId: true },
    });
    return rows.map((row) => ({
      deploymentId: row.id,
      provider: row.provider,
      providerModelId: row.providerModelId,
    }));
  }

  /** Chain entries still waiting for their alias to resolve. */
  async findUnresolvedChainEntries(): Promise<
    Array<{ id: string; order: number; provider: RouterProvider; modelAlias: string }>
  > {
    return this.prisma.routerChainEntry.findMany({
      where: { deploymentId: null },
      select: { id: true, order: true, provider: true, modelAlias: true },
      orderBy: { order: 'asc' },
    });
  }

  async linkChainEntry(entryId: string, deploymentId: string): Promise<void> {
    await this.prisma.routerChainEntry.update({
      where: { id: entryId },
      data: { deploymentId, lastValidatedAt: new Date() },
    });
  }

  /**
   * Promotes listed endpoints to routable.
   *
   * Separate from import on purpose: being in a provider's catalogue is not
   * evidence that a call to it will succeed. Kept narrow — only rows still in
   * REQUIRES_VALIDATION move, so a QUARANTINED or RETIRED endpoint is never
   * silently revived.
   */
  async activateDeployments(deploymentIds: readonly string[]): Promise<number> {
    if (deploymentIds.length === 0) {
      return 0;
    }
    const result = await this.prisma.modelDeployment.updateMany({
      where: { id: { in: [...deploymentIds] }, activationState: 'REQUIRES_VALIDATION' },
      // lastHealthyAt is deliberately NOT set: discovery proves a model is
      // LISTED, and no request has been made to this endpoint. Claiming health
      // here would contradict this method's own contract and make an
      // unreachable endpoint look recently verified.
      data: { activationState: 'ACTIVE', lastValidatedAt: new Date() },
    });
    return result.count;
  }
}
