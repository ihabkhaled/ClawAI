import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { type PrismaModels } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { CONNECT_ENTRY_COLUMNS } from '../constants/connect-requests.constants';
import type {
  EntryDb,
  PlatformEntryRecord,
  PlatformInstallRecord,
} from '../types/connect-request.types';
import { toPlatformEntry } from '../utilities/to-platform-entry.utility';

/** Catalog entries a user could connect, and the user's own installs. Read only. */
@Injectable()
export class PlatformsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Published, switched on, not deleted, with a current version. Bounded by `limit`. */
  async listAvailable(limit: number): Promise<PlatformEntryRecord[]> {
    const rows = await this.publishedEntries()
      .select(...CONNECT_ENTRY_COLUMNS)
      .include('versions', (versions) => versions.select('id', 'manifest'))
      .orderBy([
        // A boolean column has no order of its own in the ORM.
        (entry, { fns }) => fns.raw`${entry.featured}::int`.returns('pg/int4@1').desc(),
        (entry) => entry.slug.asc(),
      ])
      .limit(limit)
      .all();
    return rows.map((row) => toPlatformEntry(row as unknown as EntryDb));
  }

  async findAvailable(slug: string): Promise<PlatformEntryRecord | null> {
    const row = await this.publishedEntries()
      .where({ slug })
      .select(...CONNECT_ENTRY_COLUMNS)
      .include('versions', (versions) => versions.select('id', 'manifest'))
      .first();
    return row === null ? null : toPlatformEntry(row as unknown as EntryDb);
  }

  private publishedEntries(): PrismaModels['PluginCatalogEntry'] {
    return this.prisma.orm.public.PluginCatalogEntry.where({
      status: CatalogStatus.PUBLISHED,
      globallyEnabled: true,
      deletedAt: null,
    }).where((entry) => entry.currentVersionId.isNotNull());
  }

  async installsOf(userId: string): Promise<PlatformInstallRecord[]> {
    const rows = await this.prisma.orm.public.PluginInstall.where({ userId })
      .select('id', 'status')
      .include('plugin', (plugin) => plugin.select('slug'))
      .include('credential', (credential) => credential.select('id'))
      .limit(500)
      .all();
    return rows.map((row) => ({
      id: row.id,
      slug: withRelation(row, 'plugin').plugin.slug,
      enabled: row.status === 'ENABLED',
      hasCredential: row.credential !== null,
    }));
  }

  /** Slugs an admin has registered a sign-in app for (read only; K1 owns the table). */
  async slugsWithOAuthApp(slugs: readonly string[]): Promise<Set<string>> {
    if (slugs.length === 0) return new Set();
    const rows = await this.prisma.orm.public.PluginOAuthAppSlug.where((slug) =>
      slug.slug.in([...slugs]),
    )
      .select('slug')
      .all();
    return new Set(rows.map((row) => row.slug));
  }
}
