import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  INBOX_DEFAULT_LOOKBACK_DAYS,
  INBOX_DEFAULT_PAGE_SIZE,
  INBOX_MAX_PAGE_SIZE,
} from '../constants/inbox.constants';
import type { WorkspaceObject } from '../../../generated/prisma';
import type { InboxFilter, InboxItem, InboxPage } from '../types/inbox.types';

@Injectable()
export class InboxService {
  private readonly logger = new Logger(InboxService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Server-paginated cross-provider inbox. Sort key: externalUpdatedAt DESC,
   * id DESC for tie-breaks. Cursor format: `<isoDate>__<id>`.
   */
  async list(filter: InboxFilter): Promise<InboxPage> {
    const limit = Math.max(
      1,
      Math.min(INBOX_MAX_PAGE_SIZE, filter.limit ?? INBOX_DEFAULT_PAGE_SIZE),
    );
    this.logger.debug(
      `list: userId=${filter.userId} providers=${(filter.providers ?? []).join(',')} types=${(filter.types ?? []).join(',')} limit=${String(limit)}`,
    );
    const rows = await this.findRows(filter, limit + 1);
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map((r) => this.toItem(r));
    const last = items.at(-1);
    const nextCursor =
      hasMore && last !== undefined && last.externalUpdatedAt !== null
        ? this.encodeCursor(last.externalUpdatedAt, last.id)
        : null;
    return { items, nextCursor, totalCount: items.length };
  }

  private findRows(filter: InboxFilter, take: number): PromiseLike<WorkspaceObject[]> {
    const providers = filter.providers as WorkspaceObject['provider'][] | undefined;
    const types = filter.types as WorkspaceObject['type'][] | undefined;
    const dateFloor =
      filter.dateFrom ?? new Date(Date.now() - INBOX_DEFAULT_LOOKBACK_DAYS * 86_400_000);
    const { dateTo, needsAttention, hasSuggestion } = filter;
    // Only one metadata flag is applied, and hasSuggestion wins: the behaviour callers already get.
    const attention = needsAttention === true ? 'needsAttention' : undefined;
    const flag = hasSuggestion === true ? 'hasSuggestion' : attention;
    const cursor = this.parseCursor(filter.cursor);

    return this.prisma.orm.public.WorkspaceObject.where({ userId: filter.userId })
      .where((object) => object.externalUpdatedAt.gte(dateFloor))
      .with((q) => dateTo && q.where((object) => object.externalUpdatedAt.lte(dateTo)))
      .with((q) =>
        providers !== undefined && providers.length > 0
          ? q.where((o) => o.provider.in(providers))
          : q,
      )
      .with((q) => (types !== undefined && types.length > 0 ? q.where((o) => o.type.in(types)) : q))
      .with(
        (q) =>
          flag &&
          q.where((object, { fns }) =>
            fns.raw`${object.metadata} #> ${`{${flag}}`}::text::text[] = 'true'::jsonb`.returns(
              'pg/bool@1',
            ),
          ),
      )
      .with(
        (q) =>
          cursor &&
          q.where((object) =>
            or(
              object.externalUpdatedAt.lt(cursor.updatedAt),
              and(object.externalUpdatedAt.eq(cursor.updatedAt), object.id.lt(cursor.id)),
            ),
          ),
      )
      .orderBy([(object) => object.externalUpdatedAt.desc(), (object) => object.id.desc()])
      .limit(take)
      .all();
  }

  /**
   * Stream 30.2 — toggle the `needsAttention` flag stored under
   * `WorkspaceObject.metadata.needsAttention`. Writes are user-scoped: callers
   * pass `userId` and we 404 if the row doesn't belong to them.
   */
  async setNeedsAttention(
    userId: string,
    objectId: string,
    needsAttention: boolean,
  ): Promise<{ updated: boolean }> {
    this.logger.log(
      `setNeedsAttention: userId=${userId} id=${objectId} → ${String(needsAttention)}`,
    );
    const existing = await this.prisma.orm.public.WorkspaceObject.where({ id: objectId })
      .select('userId', 'metadata')
      .first();
    if (existing?.userId !== userId) {
      return { updated: false };
    }
    const meta = (existing.metadata ?? {}) as Record<string, unknown>;
    meta['needsAttention'] = needsAttention;
    requireRow(
      await this.prisma.orm.public.WorkspaceObject.where({ id: objectId }).updateFirst({
        metadata: meta as never,
      }),
      'WorkspaceObject',
    );
    return { updated: true };
  }

  private toItem(row: {
    id: string;
    externalId: string;
    type: string;
    title: string;
    content: string | null;
    url: string | null;
    provider: string;
    authorId: string | null;
    externalUpdatedAt: Date | null;
    metadata: unknown;
  }): InboxItem {
    const meta = (row.metadata ?? {}) as { hasSuggestion?: boolean; needsAttention?: boolean };
    return {
      id: row.id,
      externalId: row.externalId,
      type: row.type,
      title: row.title,
      contentSnippet: row.content !== null ? row.content.slice(0, 240) : null,
      url: row.url,
      provider: row.provider,
      authorId: row.authorId,
      externalUpdatedAt: row.externalUpdatedAt,
      hasSuggestion: meta.hasSuggestion === true,
      needsAttention: meta.needsAttention === true,
    };
  }

  private encodeCursor(updatedAt: Date, id: string): string {
    return `${updatedAt.toISOString()}__${id}`;
  }

  private parseCursor(raw: string | undefined): { updatedAt: Date; id: string } | null {
    if (raw === undefined || raw.length === 0) return null;
    const parts = raw.split('__');
    if (parts.length !== 2) return null;
    const date = new Date(parts[0] ?? '');
    return Number.isNaN(date.getTime()) ? null : { updatedAt: date, id: parts[1] ?? '' };
  }
}
