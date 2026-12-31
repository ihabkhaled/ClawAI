import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { PageCache, Prisma } from '../../../generated/prisma';
import type { PagePictureRow } from '../types/page-picture.types';

@Injectable()
export class PageCacheRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByKey(key: string): Promise<PageCache | null> {
    return this.prisma.pageCache.findUnique({ where: { key } });
  }

  /** The pictures of pages still fresh in the cache, found by the address asked for or the one after redirects. */
  async findPictures(keys: readonly string[], urls: readonly string[]): Promise<PagePictureRow[]> {
    const rows = await this.prisma.pageCache.findMany({
      where: {
        OR: [{ key: { in: [...keys] } }, { finalUrl: { in: [...urls] } }],
        pictureUrl: { not: null },
        expiresAt: { gt: new Date() },
      },
      select: { key: true, finalUrl: true, pictureUrl: true },
    });
    return rows.flatMap(({ pictureUrl, ...page }) =>
      pictureUrl === null ? [] : [{ ...page, pictureUrl }],
    );
  }

  async upsert(key: string, input: Prisma.PageCacheCreateInput): Promise<PageCache> {
    const data = withoutNulDeep(input);
    return this.prisma.pageCache.upsert({
      where: { key },
      create: data,
      update: {
        finalUrl: data.finalUrl,
        httpStatus: data.httpStatus,
        mimeType: data.mimeType,
        title: data.title,
        content: data.content,
        links: data.links,
        // A read that found no picture (a cut or text-only reader) clears an older one: the page changed.
        pictureUrl: data.pictureUrl ?? null,
        byteSize: data.byteSize,
        fetchedAt: new Date(),
        expiresAt: data.expiresAt,
      },
    });
  }

  async deleteExpired(): Promise<number> {
    const result = await this.prisma.pageCache.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return result.count;
  }

  /** One bounded step of the retention sweep: up to `limit` pages that expired before `cutoff`. Returns how many went. */
  async deleteExpiredBatch(cutoff: Date, limit: number): Promise<number> {
    const rows = await this.prisma.pageCache.findMany({
      where: { expiresAt: { lt: cutoff } },
      select: { key: true },
      orderBy: { expiresAt: 'asc' },
      take: limit,
    });
    if (rows.length === 0) {
      return 0;
    }
    const result = await this.prisma.pageCache.deleteMany({
      where: { key: { in: rows.map((row) => row.key) } },
    });
    return result.count;
  }
}
