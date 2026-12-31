import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { PageCache, PageCacheCreateInput } from '../../../generated/prisma';
import type { PagePictureRow } from '../types/page-picture.types';

@Injectable()
export class PageCacheRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByKey(key: string): Promise<PageCache | null> {
    return this.prisma.orm.public.PageCache.where({ key }).first();
  }

  /** The pictures of pages still fresh in the cache, found by the address asked for or the one after redirects. */
  async findPictures(keys: readonly string[], urls: readonly string[]): Promise<PagePictureRow[]> {
    const rows = await this.prisma.orm.public.PageCache.where((cache) =>
      and(
        or(cache.key.in([...keys]), cache.finalUrl.in([...urls])),
        cache.pictureUrl.isNotNull(),
        cache.expiresAt.gt(new Date()),
      ),
    )
      .select('key', 'finalUrl', 'pictureUrl')
      .all();
    return rows.flatMap(({ pictureUrl, ...page }) =>
      pictureUrl === null ? [] : [{ ...page, pictureUrl }],
    );
  }

  async upsert(key: string, input: PageCacheCreateInput): Promise<PageCache> {
    const data = withoutNulDeep(input);
    return this.prisma.orm.public.PageCache.upsert({
      create: { ...data, key },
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
      conflictOn: ['key'],
    });
  }

  async deleteExpired(): Promise<number> {
    const result = await this.prisma.orm.public.PageCache.where((cache) =>
      cache.expiresAt.lt(new Date()),
    ).deleteAndCount();
    return result;
  }

  /** One bounded step of the retention sweep: up to `limit` pages that expired before `cutoff`. Returns how many went. */
  async deleteExpiredBatch(cutoff: Date, limit: number): Promise<number> {
    const rows = await this.prisma.orm.public.PageCache.where((cache) => cache.expiresAt.lt(cutoff))
      .select('key')
      .orderBy((cache) => cache.expiresAt.asc())
      .limit(limit)
      .all();
    if (rows.length === 0) {
      return 0;
    }
    const result = await this.prisma.orm.public.PageCache.where((cache) =>
      cache.key.in(rows.map((row) => row.key)),
    ).deleteAndCount();
    return result;
  }
}
