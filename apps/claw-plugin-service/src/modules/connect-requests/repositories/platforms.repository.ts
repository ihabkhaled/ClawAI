import { Injectable } from '@nestjs/common';

import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { CONNECT_ENTRY_SELECT } from '../constants/connect-requests.constants';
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
    const rows = await this.prisma.pluginCatalogEntry.findMany({
      where: {
        status: CatalogStatus.PUBLISHED,
        globallyEnabled: true,
        deletedAt: null,
        currentVersionId: { not: null },
      },
      select: CONNECT_ENTRY_SELECT,
      orderBy: [{ featured: 'desc' }, { slug: 'asc' }],
      take: limit,
    });
    return rows.map((row) => toPlatformEntry(row as unknown as EntryDb));
  }

  async findAvailable(slug: string): Promise<PlatformEntryRecord | null> {
    const row = await this.prisma.pluginCatalogEntry.findFirst({
      where: {
        slug,
        status: CatalogStatus.PUBLISHED,
        globallyEnabled: true,
        deletedAt: null,
        currentVersionId: { not: null },
      },
      select: CONNECT_ENTRY_SELECT,
    });
    return row === null ? null : toPlatformEntry(row as unknown as EntryDb);
  }

  async installsOf(userId: string): Promise<PlatformInstallRecord[]> {
    const rows = await this.prisma.pluginInstall.findMany({
      where: { userId },
      select: {
        id: true,
        status: true,
        plugin: { select: { slug: true } },
        credential: { select: { id: true } },
      },
      take: 500,
    });
    return rows.map((row) => ({
      id: row.id,
      slug: row.plugin.slug,
      enabled: row.status === 'ENABLED',
      hasCredential: row.credential !== null,
    }));
  }

  /** Slugs an admin has registered a sign-in app for (read only; K1 owns the table). */
  async slugsWithOAuthApp(slugs: readonly string[]): Promise<Set<string>> {
    if (slugs.length === 0) return new Set();
    const rows = await this.prisma.pluginOAuthAppSlug.findMany({
      where: { slug: { in: [...slugs] } },
      select: { slug: true },
    });
    return new Set(rows.map((row) => row.slug));
  }
}
