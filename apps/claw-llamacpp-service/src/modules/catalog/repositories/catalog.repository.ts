import { requireRow } from '@claw/shared-utilities';
import { or } from '@prisma/orm-postgres/orm-client';
import { Injectable, Logger } from '@nestjs/common';
import { type FrontierCatalogEntry as PrismaCatalogRow } from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import {
  type DownloadStatus,
  type LoadStatus,
  type ModelCategory,
  type QualityTier,
} from '../../../common/enums';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type CatalogEntry, type CatalogListFilters } from '../types/catalog.types';

@Injectable()
export class CatalogRepository {
  private readonly logger = new Logger(CatalogRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async list(filters: CatalogListFilters): Promise<{ rows: CatalogEntry[]; total: number }> {
    this.logger.debug(`list: filters=${JSON.stringify(filters)}`);
    const [rows, { total }] = await Promise.all([
      this.filtered(filters)
        .orderBy([
          (entry, { fns }) => fns.raw`${entry.isRecommended}::int`.returns('pg/int4@1').desc(),
          (entry) => entry.totalParamsB.desc(),
          (entry) => entry.name.asc(),
          (entry) => entry.tag.asc(),
        ])
        .limit(filters.limit ?? 50)
        .all(),
      this.filtered(filters).aggregate((agg) => ({ total: agg.count() })),
    ]);
    return { rows: rows.map((row) => this.toDomain(row)), total };
  }

  async findById(id: string): Promise<CatalogEntry | null> {
    const row = await this.prisma.orm.public.FrontierCatalogEntry.where({ id }).first();
    return row ? this.toDomain(row) : null;
  }

  async findByName(name: string, tag: string): Promise<CatalogEntry | null> {
    const row = await this.prisma.orm.public.FrontierCatalogEntry.where({ name, tag }).first();
    return row ? this.toDomain(row) : null;
  }

  async findAllReadyForRouting(): Promise<CatalogEntry[]> {
    const rows = await this.prisma.orm.public.FrontierCatalogEntry.where({
      downloadStatus: 'READY',
      available: true,
    })
      .orderBy([(entry) => entry.name.asc(), (entry) => entry.tag.asc()])
      .all();
    return rows.map((row) => this.toDomain(row));
  }

  async createImported(payload: {
    name: string;
    tag: string;
    displayName: string;
    category: ModelCategory;
    description: string;
    parameterCount: string;
    totalParamsB: number;
    activeParamsB: number;
    contextLength: number;
    capabilities: string[];
    license: string;
    huggingfaceRepo: string;
    filePattern: string;
    fileSizeBytes: bigint;
    requiredRamGb: number;
    recommendedRamGb: number;
    requiredDiskGb: number;
    recommendedGpuVramGb: number;
    qualityTier: QualityTier;
    sourceUrl: string;
  }): Promise<CatalogEntry> {
    this.logger.log(`createImported: ${payload.name}:${payload.tag} ← ${payload.huggingfaceRepo}`);
    const row = await this.prisma.orm.public.FrontierCatalogEntry.upsert({
      create: { ...payload, isRecommended: false, available: true },
      update: {
        displayName: payload.displayName,
        description: payload.description,
        huggingfaceRepo: payload.huggingfaceRepo,
        filePattern: payload.filePattern,
        fileSizeBytes: payload.fileSizeBytes,
        sourceUrl: payload.sourceUrl,
        available: true,
      },
      conflictOn: ['name', 'tag'],
    });
    return this.toDomain(row);
  }

  async updateDownloadStatus(id: string, status: DownloadStatus): Promise<void> {
    this.logger.log(`updateDownloadStatus: ${id} → ${status}`);
    requireRow(
      await this.prisma.orm.public.FrontierCatalogEntry.where({ id }).updateFirst({
        downloadStatus: status,
      }),
      'FrontierCatalogEntry',
    );
  }

  async updateLoadStatus(id: string, status: LoadStatus): Promise<void> {
    this.logger.log(`updateLoadStatus: ${id} → ${status}`);
    requireRow(
      await this.prisma.orm.public.FrontierCatalogEntry.where({ id }).updateFirst({
        loadStatus: status,
      }),
      'FrontierCatalogEntry',
    );
  }

  async updateMetadata(
    id: string,
    payload: { fileSizeBytes?: bigint; manifestSha256?: string | null; available?: boolean },
  ): Promise<void> {
    requireRow(
      await this.prisma.orm.public.FrontierCatalogEntry.where({ id }).updateFirst(payload),
      'FrontierCatalogEntry',
    );
  }

  /** The available entries that match; the search term is a case-insensitive substring of any text field. */
  private filtered(filters: CatalogListFilters): PrismaModels['FrontierCatalogEntry'] {
    const { category, qualityTier, search } = filters;
    return this.prisma.orm.public.FrontierCatalogEntry.where({ available: true })
      .with(
        (query) => category !== undefined && query.where((entry) => entry.category.eq(category)),
      )
      .with(
        (query) =>
          qualityTier !== undefined && query.where((entry) => entry.qualityTier.eq(qualityTier)),
      )
      .with(
        (query) =>
          search !== undefined &&
          search.length > 0 &&
          query.where((entry) =>
            or(
              entry.name.ilike(`%${search}%`),
              entry.displayName.ilike(`%${search}%`),
              entry.tag.ilike(`%${search}%`),
              entry.description.ilike(`%${search}%`),
            ),
          ),
      );
  }

  private toDomain(row: PrismaCatalogRow): CatalogEntry {
    return {
      id: row.id,
      name: row.name,
      tag: row.tag,
      displayName: row.displayName,
      category: row.category as ModelCategory,
      description: row.description,
      parameterCount: row.parameterCount,
      totalParamsB: row.totalParamsB,
      activeParamsB: row.activeParamsB,
      contextLength: row.contextLength,
      capabilities: [...row.capabilities],
      license: row.license,
      huggingfaceRepo: row.huggingfaceRepo,
      filePattern: row.filePattern,
      manifestSha256: row.manifestSha256,
      fileSizeBytes: row.fileSizeBytes,
      requiredRamGb: row.requiredRamGb,
      recommendedRamGb: row.recommendedRamGb,
      requiredDiskGb: row.requiredDiskGb,
      recommendedGpuVramGb: row.recommendedGpuVramGb,
      isRecommended: row.isRecommended,
      qualityTier: row.qualityTier as QualityTier,
      sourceUrl: row.sourceUrl,
      chatTemplate: row.chatTemplate,
      available: row.available,
      downloadStatus: row.downloadStatus as DownloadStatus,
      loadStatus: row.loadStatus as LoadStatus,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
