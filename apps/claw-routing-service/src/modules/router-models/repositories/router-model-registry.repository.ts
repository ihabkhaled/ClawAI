import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import { and, optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import type { Expression } from '@prisma/orm-family-sql/relational-core/expression';
import { ModelLifecycle } from '../../../generated/prisma';
import { withDecimals } from '../../../common/utilities/decimal.utility';
import { MODEL_IMPORT_TRANSACTION_TIMEOUT_MS } from '../constants/model-import.constants';
import {
  MEDIA_MODALITY_KINDS,
  REGISTRY_DECIMAL_FIELDS,
} from '../constants/router-models.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type RouterModelCatalogEntry } from '../types/model-cost-catalog.types';
import { type RouterModelSizeRow } from '../types/model-size.types';
import {
  type FindExecutionCandidatesFilter,
  type RouterModelRegistryCreate,
  type RouterModelRegistryRecord,
  type RouterModelRegistryUpdate,
  type RouterModelRegistryUpsert,
} from '../types/router-model-registry.types';
import { matchesKeys } from '../utilities/model-import.utility';
import { mapPrismaToRecord } from '../utilities/router-model-record.utility';

@Injectable()
export class RouterModelRegistryRepository {
  private readonly logger = new Logger(RouterModelRegistryRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<RouterModelRegistryRecord | null> {
    this.logger.debug(`findById id=${id}`);
    const row = await this.prisma.orm.public.RouterModelRegistry.where({ id }).first();
    return row ? mapPrismaToRecord(row) : null;
  }

  async findByProviderAndModelKey(
    provider: string,
    modelKey: string,
  ): Promise<RouterModelRegistryRecord | null> {
    this.logger.debug(`findByProviderAndModelKey provider=${provider} modelKey=${modelKey}`);
    const row = await this.prisma.orm.public.RouterModelRegistry.where({
      provider,
      modelKey,
    }).first();
    return row ? mapPrismaToRecord(row) : null;
  }

  /** The stored rows of many models, in one read. */
  async findManyByKeys(
    keys: ReadonlyArray<{ provider: string; modelKey: string }>,
  ): Promise<RouterModelRegistryRecord[]> {
    if (keys.length === 0) return [];
    const rows = await this.prisma.orm.public.RouterModelRegistry.where((registry) =>
      matchesKeys(registry, keys),
    ).all();
    return rows.map(mapPrismaToRecord);
  }

  /** The stored result of upserting every row, with as few statements as that takes. */
  async upsertMany(rows: readonly RouterModelRegistryUpsert[]): Promise<void> {
    const added = rows.filter((row) => row.state === 'NEW');
    const changed = rows.filter((row) => row.state === 'CHANGED');
    const same = rows.filter((row) => row.state === 'SAME');
    const enriched = same.filter((row) => row.update.lastEnrichedAt !== undefined);
    const plain = same.filter((row) => row.update.lastEnrichedAt === undefined);
    await this.prisma.transaction(
      async (tx) => {
        if (added.length > 0) {
          await tx.orm.public.RouterModelRegistry.createAndCount(
            added.map((row) => withDecimals(row.create, REGISTRY_DECIMAL_FIELDS)),
          );
        }
        for (const { create, update } of changed) {
          await tx.orm.public.RouterModelRegistry.upsert({
            create: withDecimals(create, REGISTRY_DECIMAL_FIELDS),
            update: withDecimals(update, REGISTRY_DECIMAL_FIELDS),
            conflictOn: ['provider', 'modelKey'],
          });
        }
        for (const group of [plain, enriched].filter((candidate) => candidate.length > 0)) {
          await tx.orm.public.RouterModelRegistry.where((registry) =>
            matchesKeys(registry, group),
          ).updateAndCount({
            lastSyncedAt: new Date(),
            ...(group === enriched ? { lastEnrichedAt: new Date() } : {}),
          });
        }
      },
      { timeout: MODEL_IMPORT_TRANSACTION_TIMEOUT_MS },
    );
  }

  async list(filters: {
    provider?: string;
    lifecycle?: ModelLifecycle;
    isLocal?: boolean;
    isRouterOnly?: boolean;
    isExecutionCapable?: boolean;
    search?: string;
    skip: number;
    take: number;
  }): Promise<{ items: RouterModelRegistryRecord[]; total: number }> {
    const { search } = filters;
    const [rows, total] = await this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.RouterModelRegistry.with(
        optionalFilters({
          provider: filters.provider,
          lifecycle: filters.lifecycle,
          isLocal: filters.isLocal,
          isRouterOnly: filters.isRouterOnly,
          isExecutionCapable: filters.isExecutionCapable,
        }),
      ).with((query) =>
        search
          ? query.where((registry) =>
              or(
                registry.displayName.ilike(`%${search}%`),
                registry.modelKey.ilike(`%${search}%`),
                registry.family.ilike(`%${search}%`),
              ),
            )
          : query,
      );
      const page = await matching
        .orderBy([(registry) => registry.provider.asc(), (registry) => registry.displayName.asc()])
        .offset(filters.skip)
        .limit(filters.take)
        .all();
      const counted = await matching.aggregate((agg) => ({ total: agg.count() }));
      return [page, counted.total] as const;
    });

    this.logger.debug(`list total=${total} returned=${rows.length}`);
    return { items: rows.map(mapPrismaToRecord), total };
  }

  /**
   * Every model an operator could publish a price for, as a narrow projection.
   *
   * REMOVED rows are excluded: a model that is gone from every provider cannot
   * be billed, so listing it would pad the "needs a price" count with work
   * nobody should do. Unpaginated on purpose — the caller is the admin cost
   * catalogue, which has to count fallbacks across the WHOLE registry to say
   * how many models still need a real rate.
   */
  async listCatalogEntries(): Promise<RouterModelCatalogEntry[]> {
    const rows = await this.prisma.orm.public.RouterModelRegistry.where((registry) =>
      registry.lifecycle.neq(ModelLifecycle.REMOVED),
    )
      .select('provider', 'modelKey', 'displayName')
      .orderBy([(registry) => registry.provider.asc(), (registry) => registry.modelKey.asc()])
      .all();
    this.logger.debug(`listCatalogEntries count=${rows.length}`);
    return rows;
  }

  /**
   * Every live model's size columns, as a narrow projection (ADR-234).
   *
   * REMOVED rows are skipped. Unpaginated on purpose: the model pickers join the
   * WHOLE list, and ~350 rows of five columns is smaller than one page of full
   * records.
   */
  async listSizeRows(): Promise<RouterModelSizeRow[]> {
    const rows = await this.prisma.orm.public.RouterModelRegistry.where((registry) =>
      registry.lifecycle.neq(ModelLifecycle.REMOVED),
    )
      .select(
        'provider',
        'modelKey',
        'contextWindowTokens',
        'maxContextTokens',
        'parameterCountBillions',
        'activeParameterCountBillions',
      )
      .orderBy([(registry) => registry.provider.asc(), (registry) => registry.modelKey.asc()])
      .all();
    this.logger.debug(`listSizeRows count=${rows.length}`);
    return rows;
  }

  async findExecutionCandidates(
    filter: FindExecutionCandidatesFilter,
  ): Promise<RouterModelRegistryRecord[]> {
    let query = this.prisma.orm.public.RouterModelRegistry.where({
      lifecycle: ModelLifecycle.ACTIVE,
      isExecutionCapable: true,
    });
    if (filter.excludeRouterOnly !== false) {
      query = query.where({ isRouterOnly: false });
    }
    // Image / video / audio OUTPUT models cannot answer a chat turn, so a text
    // candidate list leaves them out. Asking for a media output (or opting in
    // with `includeMediaOutput`, as a media-tool target list does) keeps them.
    const wantsMedia = (filter.requiredModalitiesOut ?? []).some((kind) =>
      MEDIA_MODALITY_KINDS.includes(kind),
    );
    const excludedOutputs =
      filter.includeMediaOutput !== true && !wantsMedia ? MEDIA_MODALITY_KINDS : [];
    const { domain, excludeProviders } = filter;
    // List columns have no filter methods in Prisma 8, so each value is asked for with `ANY`.
    query = query.where((registry, { fns }) => {
      const holds = (
        value: string,
        column: typeof registry.modalitiesIn | typeof registry.domainTags,
      ): Expression<{ codecId: 'pg/bool@1'; nullable: boolean }> =>
        fns.raw`${value} = ANY(${column}::text[])`.returns('pg/bool@1');
      return and(
        ...(filter.requiredModalitiesIn ?? []).map((kind) => holds(kind, registry.modalitiesIn)),
        ...(filter.requiredModalitiesOut ?? []).map((kind) => holds(kind, registry.modalitiesOut)),
        ...excludedOutputs.map((media) =>
          fns.raw`NOT (${media} = ANY(${registry.modalitiesOut}::text[]))`.returns('pg/bool@1'),
        ),
        ...(domain === undefined ? [] : [holds(domain, registry.domainTags)]),
      );
    });
    if (excludeProviders !== undefined && excludeProviders.length > 0) {
      query = query.where((registry) => registry.provider.notIn(excludeProviders));
    }
    const rows = await query.all();
    this.logger.debug(`findExecutionCandidates count=${rows.length}`);
    return rows.map(mapPrismaToRecord);
  }

  async create(data: RouterModelRegistryCreate): Promise<RouterModelRegistryRecord> {
    this.logger.log(
      `create provider=${data.provider} modelKey=${data.modelKey} source=${data.metadataSource ?? 'unknown'}`,
    );
    const row = await this.prisma.orm.public.RouterModelRegistry.create(
      withDecimals(data, REGISTRY_DECIMAL_FIELDS),
    );
    return mapPrismaToRecord(row);
  }

  async update(id: string, data: RouterModelRegistryUpdate): Promise<RouterModelRegistryRecord> {
    this.logger.log(`update id=${id}`);
    const row = requireRow(
      await this.prisma.orm.public.RouterModelRegistry.where({ id }).updateFirst(
        withDecimals(data, REGISTRY_DECIMAL_FIELDS),
      ),
      'RouterModelRegistry',
    );
    return mapPrismaToRecord(row);
  }

  async upsert(
    provider: string,
    modelKey: string,
    create: RouterModelRegistryCreate,
    update: RouterModelRegistryUpdate,
  ): Promise<RouterModelRegistryRecord> {
    this.logger.log(`upsert provider=${provider} modelKey=${modelKey}`);
    const row = await this.prisma.orm.public.RouterModelRegistry.upsert({
      create: withDecimals(create, REGISTRY_DECIMAL_FIELDS),
      update: withDecimals(update, REGISTRY_DECIMAL_FIELDS),
      conflictOn: ['provider', 'modelKey'],
    });
    return mapPrismaToRecord(row);
  }

  async softDelete(id: string): Promise<RouterModelRegistryRecord> {
    this.logger.log(`softDelete id=${id} -> lifecycle=REMOVED`);
    const row = requireRow(
      await this.prisma.orm.public.RouterModelRegistry.where({ id }).updateFirst({
        lifecycle: ModelLifecycle.REMOVED,
      }),
      'RouterModelRegistry',
    );
    return mapPrismaToRecord(row);
  }

  /// Phase 3: applies an intelligence enrichment to a row, marking
  /// `lastEnrichedAt = now()`. Sync workers call this with curated /
  /// heuristic blocks; the admin endpoint calls it with a sanitized PATCH
  /// payload. The caller is responsible for stripping protected keys.
  async patchIntelligence(
    id: string,
    enrichment: RouterModelRegistryUpdate,
  ): Promise<RouterModelRegistryRecord> {
    this.logger.log(`patchIntelligence id=${id}`);
    const row = requireRow(
      await this.prisma.orm.public.RouterModelRegistry.where({ id }).updateFirst({
        ...withDecimals(enrichment, REGISTRY_DECIMAL_FIELDS),
        lastEnrichedAt: new Date(),
      }),
      'RouterModelRegistry',
    );
    return mapPrismaToRecord(row);
  }
}
