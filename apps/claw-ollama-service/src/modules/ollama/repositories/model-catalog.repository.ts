import { and, optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  CandidateStatus,
  DownloadStatus,
  type ModelCatalogEntry,
  type ModelCatalogEntryCreateInput,
  type ModelCatalogEntryUpdateInput,
  ModelCategory,
  type ModelDiscoveryCandidate,
  RuntimeType,
} from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import { type CatalogEntryInput, type CatalogFilters } from '../types/catalog.types';
import { type CatalogEntryDedupRef } from '../types/ollama.types';
import {
  resolveCatalogDownloadStatus,
  resolveCatalogSourceUrl,
} from '../utilities/catalog-reference.utility';
import { DEPRECATED_DEFAULT_LOCAL_MODEL_KEYS } from '../constants/default-models.constants';
import { CAPABILITY_MATCH } from '../constants/capability-mapping.constants';

@Injectable()
export class ModelCatalogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    filters: CatalogFilters,
    page: number,
    limit: number,
  ): Promise<ModelCatalogEntry[]> {
    const skip = (page - 1) * limit;

    return this.matching(filters)
      .orderBy([
        // A boolean has no order of its own in Prisma 8, so it is ordered as 0 and 1.
        (entry, { fns }) => fns.raw`${entry.isRecommended}::int`.returns('pg/int4@1').desc(),
        (entry) => entry.displayName.asc(),
      ])
      .offset(skip)
      .limit(limit)
      .all();
  }

  async findById(id: string): Promise<ModelCatalogEntry | null> {
    return this.prisma.orm.public.ModelCatalogEntry.where({ id }).first();
  }

  async search(query: string): Promise<ModelCatalogEntry[]> {
    return this.prisma.orm.public.ModelCatalogEntry.where((entry) =>
      or(
        entry.name.ilike(`%${query}%`),
        entry.displayName.ilike(`%${query}%`),
        entry.description.ilike(`%${query}%`),
      ),
    )
      .orderBy([
        (entry, { fns }) => fns.raw`${entry.isRecommended}::int`.returns('pg/int4@1').desc(),
        (entry) => entry.displayName.asc(),
      ])
      .limit(50)
      .all();
  }

  async upsertEntry(entry: CatalogEntryInput): Promise<void> {
    const runtime = entry.runtime as RuntimeType;
    const category = entry.category as ModelCategory;
    const sourceUrl = resolveCatalogSourceUrl({ ...entry, runtime });
    const downloadStatus = resolveCatalogDownloadStatus({ ...entry, runtime });

    await this.prisma.orm.public.ModelCatalogEntry.upsert({
      create: {
        name: entry.name,
        tag: entry.tag,
        displayName: entry.displayName,
        category,
        description: entry.description,
        sizeBytes: entry.sizeBytes ?? null,
        parameterCount: entry.parameterCount,
        runtime,
        ollamaName: entry.ollamaName,
        sourceUrl,
        downloadStatus,
        isRecommended: entry.isRecommended,
        capabilities: [...entry.capabilities],
        businessCategories: entry.businessCategories ? [...entry.businessCategories] : [],
        hardwareProfiles: entry.hardwareProfiles ? [...entry.hardwareProfiles] : [],
      },
      update: {
        displayName: entry.displayName,
        category,
        description: entry.description,
        sizeBytes: entry.sizeBytes ?? null,
        parameterCount: entry.parameterCount,
        ollamaName: entry.ollamaName,
        sourceUrl,
        downloadStatus,
        isRecommended: entry.isRecommended,
        capabilities: [...entry.capabilities],
        businessCategories: entry.businessCategories ? [...entry.businessCategories] : [],
        hardwareProfiles: entry.hardwareProfiles ? [...entry.hardwareProfiles] : [],
      },
      conflictOn: ['name', 'tag', 'runtime'],
    });
  }

  async updateSourceUrlIfChanged(id: string, sourceUrl: string): Promise<void> {
    await this.prisma.orm.public.ModelCatalogEntry.where({ id })
      .where((entry) => or(entry.sourceUrl.isNull(), entry.sourceUrl.neq(sourceUrl)))
      .updateAndCount({ sourceUrl });
  }

  async deleteDeprecatedDefaults(): Promise<number> {
    const keys = [...DEPRECATED_DEFAULT_LOCAL_MODEL_KEYS];
    if (keys.length === 0) {
      return 0;
    }

    return this.prisma.orm.public.ModelCatalogEntry.where({ runtime: RuntimeType.OLLAMA })
      .where((entry) =>
        or(
          ...keys.map((key) => {
            const [name, tag] = key.split(':');
            return name && tag ? and(entry.name.eq(name), entry.tag.eq(tag)) : entry.name.eq(key);
          }),
        ),
      )
      .deleteAndCount();
  }

  async countAll(filters: CatalogFilters): Promise<number> {
    const { total } = await this.matching(filters).aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  async createAdminEntry(data: ModelCatalogEntryCreateInput): Promise<ModelCatalogEntry> {
    return this.prisma.orm.public.ModelCatalogEntry.create(data);
  }

  async updateById(id: string, data: ModelCatalogEntryUpdateInput): Promise<ModelCatalogEntry> {
    return this.prisma.orm.public.ModelCatalogEntry.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'ModelCatalogEntry'));
  }

  async deleteById(id: string): Promise<ModelCatalogEntry | null> {
    return this.prisma.orm.public.ModelCatalogEntry.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'ModelCatalogEntry'))
      .catch(() => null);
  }

  async findByOllamaName(ollamaName: string): Promise<ModelCatalogEntry | null> {
    return this.prisma.orm.public.ModelCatalogEntry.where((entry) =>
      entry.ollamaName.ilike(ollamaName),
    ).first();
  }

  async findByNameTagRuntime(
    name: string,
    tag: string,
    runtime: RuntimeType,
  ): Promise<ModelCatalogEntry | null> {
    return this.prisma.orm.public.ModelCatalogEntry.where({ name, tag, runtime }).first();
  }

  async createAdminEntryAndMarkImported(
    createData: ModelCatalogEntryCreateInput,
    candidateId: string,
  ): Promise<{ entry: ModelCatalogEntry; candidate: ModelDiscoveryCandidate }> {
    return this.prisma.transaction(async (tx) => {
      const entry = await tx.orm.public.ModelCatalogEntry.create(createData);
      const candidate = requireRow(
        await tx.orm.public.ModelDiscoveryCandidate.where({ id: candidateId }).updateFirst({
          status: CandidateStatus.IMPORTED,
          importedEntryId: entry.id,
        }),
        'ModelDiscoveryCandidate',
      );
      return { entry, candidate };
    });
  }

  async findByHardwareProfile(
    profile: string,
    runtime: RuntimeType,
    limit: number,
  ): Promise<ModelCatalogEntry[]> {
    return (
      this.prisma.orm.public.ModelCatalogEntry.where({ runtime })
        // A list column has no filter methods in Prisma 8, so the value is asked for with `ANY`.
        .where((entry, { fns }) =>
          fns.raw`${profile} = ANY(${entry.hardwareProfiles}::text[])`.returns('pg/bool@1'),
        )
        .where((entry) =>
          entry.downloadStatus.in([DownloadStatus.AVAILABLE, DownloadStatus.UNKNOWN]),
        )
        .orderBy([
          (entry, { fns }) => fns.raw`${entry.isRecommended}::int`.returns('pg/int4@1').desc(),
          (entry) => entry.displayName.asc(),
        ])
        .limit(limit)
        .all()
    );
  }

  async listByDownloadStatus(status: DownloadStatus, limit: number): Promise<ModelCatalogEntry[]> {
    return this.prisma.orm.public.ModelCatalogEntry.where({ downloadStatus: status })
      .orderBy([
        (entry, { fns }) => fns.raw`${entry.isRecommended}::int`.returns('pg/int4@1').desc(),
        (entry) => entry.displayName.asc(),
      ])
      .limit(limit)
      .all();
  }

  async findAllForDedup(): Promise<CatalogEntryDedupRef[]> {
    return this.prisma.orm.public.ModelCatalogEntry.select('name', 'tag', 'ollamaName').all();
  }

  async findAllForClassification(): Promise<ModelCatalogEntry[]> {
    return this.prisma.orm.public.ModelCatalogEntry.orderBy((entry) => entry.createdAt.asc()).all();
  }

  async updateSearchBrowserScore(
    id: string,
    score: number,
    reasons: string[],
  ): Promise<ModelCatalogEntry> {
    return this.prisma.orm.public.ModelCatalogEntry.where({ id })
      .updateFirst({
        searchBrowserScore: score,
        searchBrowserScoreAt: new Date(),
        searchBrowserReasons: reasons,
      })
      .then((row) => requireRow(row, 'ModelCatalogEntry'));
  }

  private matching(filters: CatalogFilters): PrismaModels['ModelCatalogEntry'] {
    const { search, capability } = filters;
    const minScore =
      filters.onlySearchBrowser === true || filters.searchBrowserMinScore !== undefined
        ? (filters.searchBrowserMinScore ?? 0.5)
        : undefined;
    return this.prisma.orm.public.ModelCatalogEntry.with(
      optionalFilters({
        category: filters.category,
        runtime: filters.runtime,
        downloadStatus: filters.downloadStatus,
      }),
    )
      .with((query) =>
        search !== undefined && search.length > 0
          ? query.where((entry) =>
              or(
                entry.name.ilike(`%${search}%`),
                entry.displayName.ilike(`%${search}%`),
                entry.description.ilike(`%${search}%`),
              ),
            )
          : query,
      )
      .with((query) =>
        // ModelCapability enum values don't match the raw strings in capabilities[].
        // Look up the known synonyms for this capability and match any of them.
        capability === undefined
          ? query
          : query.where((entry, { fns }) =>
              or(
                ...Reflect.get(CAPABILITY_MATCH, capability).map((match) =>
                  fns.raw`${match} = ANY(${entry.capabilities}::text[])`.returns('pg/bool@1'),
                ),
              ),
            ),
      )
      .with((query) =>
        minScore === undefined
          ? query
          : query.where((entry) => entry.searchBrowserScore.gte(minScore)),
      );
  }
}
