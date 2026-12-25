import { isUnchanged } from '../utilities/unchanged-row.utility';
import { inChunks, registryKey } from '../../router-models/utilities/model-import.utility';
import { SYNC_WRITE_CHUNK_SIZE, UPSTREAM_SNAPSHOT_ENDPOINTS } from '../constants/sync.constants';
import {
  type PreparedSyncRow,
  type SyncProviderResult,
  type SyncRunResult,
  type UpstreamModelSnapshot,
} from '../types/sync.types';
import { recordGet } from '../../../common/utilities/record-lookup.utility';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { CachedSettingsReader } from '@claw/shared-settings';
import { RouterModelRegistryRepository } from '../../router-models/repositories/router-model-registry.repository';
import { RouterModelRegistryManager } from '../../router-models/managers/router-model-registry.manager';
import { ModelCostCatalogService } from '../../router-models/services/model-cost-catalog.service';
import { ModelCostService } from '../../router-models/services/model-cost.service';
import { type ModelIntelligenceEnrichment } from '../../router-models/types/model-intelligence.types';
import {
  lookupCuratedCloudEnrichment,
  lookupLocalFamilyEnrichment,
  mergeEnrichmentRespectingOverrides,
} from '../../router-models/utilities/model-intelligence-merge.utility';
import { routingSettingsRegistry } from '../../tunable-settings/settings/routing.settings';
import { toPublishedLongContext } from '../utilities/published-long-context.utility';
import { fetchSnapshot } from '../utilities/snapshot-fetcher.utility';
import {
  buildCreateInput,
  buildUpdateInput,
  enrichmentEntries,
  parameterCountColumns,
} from '../utilities/upsert-input-builder.utility';

@Injectable()
export class RouterSyncManager {
  private readonly logger = new Logger(RouterSyncManager.name);

  constructor(
    private readonly registryRepo: RouterModelRegistryRepository,
    private readonly registryManager: RouterModelRegistryManager,
    private readonly costs: ModelCostService,
    private readonly costCatalog: ModelCostCatalogService,
    private readonly settings: CachedSettingsReader,
    @Optional() private readonly rabbitMQ?: RabbitMQService,
  ) {}

  async syncAll(): Promise<SyncRunResult> {
    const startedAt = new Date();
    this.logger.debug(`syncAll: started at ${startedAt.toISOString()}`);

    const baseConnector = this.serviceBaseUrl(
      'CONNECTOR_SERVICE_URL',
      'http://connector-service:4003',
    );
    const baseOllama = this.serviceBaseUrl('OLLAMA_SERVICE_URL', 'http://ollama-service:4008');
    const baseLlamacpp = this.serviceBaseUrl(
      'LLAMACPP_SERVICE_URL',
      'http://llamacpp-service:4017',
    );

    // Read ONCE for the whole run (appliesAt NextRun), never per model.
    const maxPriceChangeFactor = this.readPriceGuard();
    const perProvider: SyncProviderResult[] = [];
    perProvider.push(
      await this.syncOne(
        'CLOUD',
        `${baseConnector}${UPSTREAM_SNAPSHOT_ENDPOINTS.CONNECTOR}`,
        maxPriceChangeFactor,
      ),
    );
    perProvider.push(
      await this.syncOne(
        'OLLAMA',
        `${baseOllama}${UPSTREAM_SNAPSHOT_ENDPOINTS.OLLAMA}`,
        maxPriceChangeFactor,
      ),
    );
    perProvider.push(
      await this.syncOne(
        'LLAMACPP',
        `${baseLlamacpp}${UPSTREAM_SNAPSHOT_ENDPOINTS.LLAMACPP}`,
        maxPriceChangeFactor,
      ),
    );

    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startedAt.getTime();
    const totals = perProvider.reduce(
      (acc, p) => ({
        upstreamCount: acc.upstreamCount + p.upstreamCount,
        upsertedCount: acc.upsertedCount + p.upsertedCount,
        skippedCount: acc.skippedCount + p.skippedCount,
      }),
      { upstreamCount: 0, upsertedCount: 0, skippedCount: 0 },
    );
    this.logger.log(
      `syncAll: finished in ${durationMs}ms — upstream=${totals.upstreamCount} upserted=${totals.upsertedCount} skipped=${totals.skippedCount}`,
    );

    const result: SyncRunResult = {
      runStartedAt: startedAt.toISOString(),
      runFinishedAt: finishedAt.toISOString(),
      durationMs,
      totals,
      perProvider,
    };
    await this.auditPriceCoverage();
    await this.publishSyncCompleted(result);
    return result;
  }

  /**
   * Hosts of the hardcoded service defaults, collected as they are resolved.
   *
   * Only ever populated from literals in this file — never from a URL that
   * arrived from outside.
   */
  private readonly fallbackHosts = new Set<string>();

  // The price guard fails closed (failMode Refuse, ADR-299): when the registry cannot be read
  // no listing price is written this run, because a guess could loosen the guard. The registry
  // upserts still run, and the next run retries.
  private readPriceGuard(): number | null {
    try {
      return this.settings.get(routingSettingsRegistry.settings.syncedPriceMaxChangeFactor);
    } catch (error) {
      this.logger.warn(
        `syncAll: provider prices not applied this run — price guard setting unreadable: ${(error as Error).message}`,
      );
      return null;
    }
  }

  // A coverage hole (an exposed paid model nobody priced) is logged the day it
  // appears. Never allowed to fail the sync itself.
  private async auditPriceCoverage(): Promise<void> {
    try {
      await this.costCatalog.auditCoverage();
    } catch (error) {
      this.logger.warn(`auditPriceCoverage: skipped — ${(error as Error).message}`);
    }
  }

  // Provider-published prices flow into the price book here. A failure to
  // price one model never fails its registry upsert.
  private async applyPublishedPrices(
    upstream: UpstreamModelSnapshot,
    maxPriceChangeFactor: number | null,
  ): Promise<void> {
    if (
      maxPriceChangeFactor === null ||
      upstream.isLocal === true ||
      upstream.inputCostPerMTokMicroUsd === undefined ||
      upstream.outputCostPerMTokMicroUsd === undefined
    ) {
      return;
    }
    try {
      const outcome = await this.costs.applyPublishedPrices(
        {
          provider: upstream.provider,
          modelKey: upstream.modelKey,
          inputPerMillionMicroUsd: upstream.inputCostPerMTokMicroUsd,
          outputPerMillionMicroUsd: upstream.outputCostPerMTokMicroUsd,
          cachedInputPerMillionMicroUsd: upstream.cachedInputCostPerMTokMicroUsd,
          audioInputPerMillionMicroUsd: upstream.audioInputCostPerMTokMicroUsd,
          cachedAudioInputPerMillionMicroUsd: upstream.cachedAudioInputCostPerMTokMicroUsd,
          imageOutputPerMillionMicroUsd: upstream.imageOutputCostPerMTokMicroUsd,
          longContext: toPublishedLongContext(upstream.longContextPrices),
        },
        maxPriceChangeFactor,
      );
      if (outcome.applied) {
        this.logger.log(
          `applyPublishedPrices: ${upstream.provider}/${upstream.modelKey} priced from provider listing v${String(outcome.version)}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `applyPublishedPrices: ${upstream.provider}/${upstream.modelKey} not priced — ${(error as Error).message}`,
      );
    }
  }

  private async publishSyncCompleted(result: SyncRunResult): Promise<void> {
    if (this.rabbitMQ === undefined) return;
    try {
      await this.rabbitMQ.publish(EventPattern.ROUTING_MODELS_SYNCED, {
        runStartedAt: result.runStartedAt,
        runFinishedAt: result.runFinishedAt,
        durationMs: result.durationMs,
        totals: result.totals,
        perProvider: result.perProvider.map((p) => ({
          provider: p.provider,
          status: p.status,
          upstreamCount: p.upstreamCount,
          upsertedCount: p.upsertedCount,
          skippedCount: p.skippedCount,
        })),
      });
    } catch (error) {
      this.logger.warn(`publishSyncCompleted: event publish failed — ${(error as Error).message}`);
    }
  }

  private async syncOne(
    source: string,
    url: string,
    maxPriceChangeFactor: number | null,
  ): Promise<SyncProviderResult> {
    this.logger.debug(`syncOne: source=${source} url=${url}`);
    const outcome = await fetchSnapshot(url, this.fallbackHosts);
    if (outcome.status === 'UPSTREAM_404') {
      return {
        provider: source,
        source: url,
        upstreamCount: 0,
        upsertedCount: 0,
        skippedCount: 0,
        status: 'UPSTREAM_404',
      };
    }
    if (outcome.status === 'UPSTREAM_ERROR') {
      this.logger.warn(`syncOne(${source}): upstream error — ${outcome.message}`);
      return {
        provider: source,
        source: url,
        upstreamCount: 0,
        upsertedCount: 0,
        skippedCount: 0,
        status: 'UPSTREAM_ERROR',
        errorMessage: outcome.message,
      };
    }
    return this.applySnapshot(source, url, outcome.models, maxPriceChangeFactor);
  }

  private async applySnapshot(
    source: string,
    url: string,
    snapshots: ReadonlyArray<UpstreamModelSnapshot>,
    maxPriceChangeFactor: number | null,
  ): Promise<SyncProviderResult> {
    let upserted = 0;
    let skipped = 0;
    for (const chunk of inChunks(snapshots, SYNC_WRITE_CHUNK_SIZE)) {
      const { rows, failed } = await this.prepareChunk(source, chunk);
      const written = await this.writeChunk(source, rows);
      upserted += written.length;
      skipped += failed + rows.length - written.length;
      for (const { upstream } of written) {
        await this.applyPublishedPrices(upstream, maxPriceChangeFactor);
      }
    }
    return {
      provider: source,
      source: url,
      upstreamCount: snapshots.length,
      upsertedCount: upserted,
      skippedCount: skipped,
      status: 'OK',
    };
  }

  /** Reads what the chunk needs once, then builds each row's upsert. */
  private async prepareChunk(
    source: string,
    chunk: ReadonlyArray<UpstreamModelSnapshot>,
  ): Promise<{ rows: PreparedSyncRow[]; failed: number }> {
    const stored = new Map(
      (await this.registryRepo.findManyByKeys(chunk)).map((row) => [registryKey(row), row]),
    );
    const pinned = await this.registryManager.getProtectedFieldNamesByProfile(
      [...stored.values()].map((row) => row.id),
    );
    const rows: PreparedSyncRow[] = [];
    const prepared = new Set<string>();
    let failed = 0;
    for (const upstream of chunk) {
      try {
        const existing = stored.get(registryKey(upstream)) ?? null;
        const protectedFields = pinned.get(existing?.id ?? '') ?? new Set<string>();
        const overrideKeys = new Set<string>(Object.keys(existing?.adminOverrideJson ?? {}));
        const enrichment = mergeEnrichmentRespectingOverrides(
          {},
          this.resolveEnrichment(upstream, existing),
          overrideKeys,
        );
        const input = this.toUpsertInput(upstream, protectedFields, enrichment);
        const key = registryKey(upstream);
        // A model listed twice is written twice, in order, as one upsert each.
        const state = prepared.has(key) ? 'CHANGED' : this.rowState(existing, input.update);
        prepared.add(key);
        rows.push({
          state,
          upstream,
          provider: upstream.provider,
          modelKey: upstream.modelKey,
          create: { ...input.create, metadataSource: `sync:${source}`, lastSyncedAt: new Date() },
          update: { ...input.update, lastSyncedAt: new Date() },
        });
      } catch (error) {
        this.logSkipped(source, upstream, error);
        failed += 1;
      }
    }
    return { rows, failed };
  }

  private rowState(existing: object | null, update: object): PreparedSyncRow['state'] {
    if (existing === null) return 'NEW';
    return isUnchanged(existing, update) ? 'SAME' : 'CHANGED';
  }

  /** One transaction for the chunk; if a row breaks it, write one by one and skip only that row. */
  private async writeChunk(source: string, rows: PreparedSyncRow[]): Promise<PreparedSyncRow[]> {
    try {
      await this.registryRepo.upsertMany(rows);
      return rows;
    } catch (error) {
      this.logger.warn(`syncOne(${source}): a batch failed, writing its rows one by one`);
      this.logger.debug((error as Error).message);
    }
    const written: PreparedSyncRow[] = [];
    for (const row of rows) {
      try {
        await this.registryRepo.upsert(row.provider, row.modelKey, row.create, row.update);
        written.push(row);
      } catch (error) {
        this.logSkipped(source, row.upstream, error);
      }
    }
    return written;
  }

  private logSkipped(source: string, upstream: UpstreamModelSnapshot, error: unknown): void {
    this.logger.error(
      `syncOne(${source}): failed to upsert ${upstream.provider}/${upstream.modelKey}: ${(error as Error).message}`,
    );
  }

  /// Phase 3: Resolves the enrichment block to apply to this row. Priority
  /// (highest wins): explicit `snapshot.intelligence` → curated cloud table
  /// → local-family heuristic (matched against family / modelKey for local
  /// models) → existing adminOverrideJson (so a row pinned by an admin
  /// keeps its pins even when no upstream source has anything to say) →
  /// empty. `adminOverrideJson` is enforced separately by the caller via
  /// `mergeEnrichmentRespectingOverrides`.
  private resolveEnrichment(
    upstream: UpstreamModelSnapshot,
    existing: { adminOverrideJson: Record<string, unknown> | null } | null,
  ): ModelIntelligenceEnrichment {
    if (upstream.intelligence !== undefined) return upstream.intelligence;
    if (upstream.isLocal === true) {
      const local = lookupLocalFamilyEnrichment(upstream.family ?? upstream.modelKey);
      if (local !== undefined) return local;
    }
    const curated = lookupCuratedCloudEnrichment(upstream.provider, upstream.modelKey);
    if (curated !== undefined) return curated;
    return existing?.adminOverrideJson !== null && existing?.adminOverrideJson !== undefined
      ? (existing.adminOverrideJson as ModelIntelligenceEnrichment)
      : {};
  }

  private toUpsertInput(
    upstream: UpstreamModelSnapshot,
    protectedFields: ReadonlySet<string>,
    enrichment: ModelIntelligenceEnrichment,
  ): {
    create: ReturnType<typeof buildCreateInput>;
    update: ReturnType<typeof buildUpdateInput>;
  } {
    const entries = enrichmentEntries(enrichment);
    const sizeColumns = parameterCountColumns(upstream);
    const create = buildCreateInput(upstream, entries, sizeColumns);
    const update = buildUpdateInput(upstream, protectedFields, entries, sizeColumns);
    return { create, update };
  }

  private serviceBaseUrl(envVar: string, fallback: string): string {
    const value = recordGet(process.env, envVar);
    const resolved = value !== undefined && value.length > 0 ? value : fallback;
    // The outbound guard builds its allowlist from the ENVIRONMENT, so a
    // deployment that never set this variable would have its sync refused —
    // the fallback is a compile-time constant that no environment names. It is
    // recorded here so the call can declare it, which is a different thing from
    // declaring the host of an arbitrary URL: this one is a literal we ship.
    try {
      this.fallbackHosts.add(new URL(resolved).host);
    } catch {
      // A malformed default is a configuration bug the guard should catch, not
      // something to pre-authorise.
    }
    return resolved;
  }
}
