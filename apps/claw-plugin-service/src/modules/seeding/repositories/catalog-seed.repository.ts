import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { CatalogSource } from '../../../common/enums/catalog-source.enum';
import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { toJsonValue } from '../../../common/utilities/to-json-value.utility';
import { type PrismaSession } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type ExistingSeedEntry,
  type ExistingSeedVersion,
  type SeedEntryContent,
  type SeedVersionData,
} from '../types/seeding.types';

@Injectable()
export class CatalogSeedRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findEntryBySlug(slug: string): Promise<ExistingSeedEntry | null> {
    const entry = await this.prisma.orm.public.PluginCatalogEntry.where({ slug }).first();
    if (entry === null) return null;
    const current =
      entry.currentVersionId === null
        ? null
        : await this.prisma.orm.public.PluginVersion.where({ id: entry.currentVersionId })
            .select('id', 'version')
            .first();
    return {
      id: entry.id,
      category: entry.category,
      publisher: entry.publisher,
      iconKey: entry.iconKey,
      homepageUrl: entry.homepageUrl,
      translations: entry.translations,
      currentVersion: current,
    };
  }

  /** Creates a published first-party entry with its first version and tools. */
  async createEntryWithVersion(
    slug: string,
    content: SeedEntryContent,
    version: SeedVersionData,
  ): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      const entry = await tx.orm.public.PluginCatalogEntry.select('id').create({
        slug,
        source: CatalogSource.FIRST_PARTY,
        status: CatalogStatus.PUBLISHED,
        category: content.category,
        publisher: content.publisher,
        iconKey: content.iconKey,
        homepageUrl: content.homepageUrl,
        translations: toJsonValue(content.translations),
      });
      const versionId = await this.createVersion(tx, entry.id, version);
      requireRow(
        await tx.orm.public.PluginCatalogEntry.where({ id: entry.id }).updateFirst({
          currentVersionId: versionId,
        }),
        'PluginCatalogEntry',
      );
    });
  }

  /** Updates only the descriptive fields. Status, kill switch and featured are admin-owned. */
  async updateEntryContent(entryId: string, content: SeedEntryContent): Promise<void> {
    requireRow(
      await this.prisma.orm.public.PluginCatalogEntry.where({ id: entryId }).updateFirst({
        category: content.category,
        publisher: content.publisher,
        iconKey: content.iconKey,
        homepageUrl: content.homepageUrl,
        translations: toJsonValue(content.translations),
      }),
      'PluginCatalogEntry',
    );
  }

  async findVersion(entryId: string, version: string): Promise<ExistingSeedVersion | null> {
    return this.prisma.orm.public.PluginVersion.where({ entryId, version })
      .select('id', 'manifestHash')
      .first();
  }

  /** Adds a version; when `makeCurrent` is set the entry points at it in the same transaction. */
  async addVersion(entryId: string, version: SeedVersionData, makeCurrent: boolean): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      const versionId = await this.createVersion(tx, entryId, version);
      if (makeCurrent) {
        requireRow(
          await tx.orm.public.PluginCatalogEntry.where({ id: entryId }).updateFirst({
            currentVersionId: versionId,
          }),
          'PluginCatalogEntry',
        );
      }
    });
  }

  async setCurrentVersion(entryId: string, versionId: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.PluginCatalogEntry.where({ id: entryId }).updateFirst({
        currentVersionId: versionId,
      }),
      'PluginCatalogEntry',
    );
  }

  private async createVersion(
    tx: PrismaSession,
    entryId: string,
    version: SeedVersionData,
  ): Promise<string> {
    const created = await tx.orm.public.PluginVersion.select('id').create({
      entryId,
      version: version.version,
      runtimeKind: version.runtimeKind,
      manifest: toJsonValue(version.manifest),
      manifestHash: version.manifestHash,
    });
    if (version.tools.length > 0) {
      await tx.orm.public.PluginTool.createAndCount(
        version.tools.map((tool) => ({ ...tool, versionId: created.id })),
      );
    }
    return created.id;
  }
}
