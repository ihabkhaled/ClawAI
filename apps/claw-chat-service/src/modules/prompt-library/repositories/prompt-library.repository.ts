import { optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type CreatePromptTemplateInput,
  type ListPromptTemplatesInput,
  type PromptTagCount,
  type PromptTemplateRecord,
  type UpdatePromptTemplateInput,
} from '../types/prompt-library.types';
import { escapeLikePattern } from '../../../common/utilities/like-pattern.utility';

/**
 * Every query is scoped by `userId`, so a template owned by someone else is
 * indistinguishable from a missing one.
 */
@Injectable()
export class PromptLibraryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Count-then-create under a per-user transaction advisory lock, so parallel
   * creates cannot all read the same count and overshoot `max`. Returns null at the cap.
   */
  async createWithinLimit(
    input: CreatePromptTemplateInput,
    max: number,
  ): Promise<PromptTemplateRecord | null> {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${input.userId}))`.affectedCount().build(),
      );
      const count = (
        await tx.orm.public.PromptTemplate.where({ userId: input.userId }).aggregate((agg) => ({
          total: agg.count(),
        }))
      ).total;
      return count >= max ? null : tx.orm.public.PromptTemplate.create(input);
    });
  }

  /** Distinct tags with how many of the caller's templates carry each, most used first. */
  async listTags(userId: string, cap: number): Promise<PromptTagCount[]> {
    const plan = this.prisma.raw.sql`
      SELECT tag, COUNT(*)::int AS count
      FROM prompt_templates, unnest(tags) AS tag
      WHERE user_id = ${userId}
      GROUP BY tag
      ORDER BY count DESC, tag ASC
      LIMIT ${cap}`
      .returnsRow({ tag: 'pg/text@1', count: 'pg/int4@1' })
      .build();
    return this.prisma.query(plan);
  }

  async findOwned(id: string, userId: string): Promise<PromptTemplateRecord | null> {
    return this.prisma.orm.public.PromptTemplate.where({ id, userId }).first();
  }

  /** Favourites first, then most recently used (never-used last), then most recently edited. */
  async list(input: ListPromptTemplatesInput): Promise<PromptTemplateRecord[]> {
    const { tag } = input;
    const pattern = input.q === undefined ? undefined : `%${escapeLikePattern(input.q)}%`;
    return this.prisma.orm.public.PromptTemplate.where({ userId: input.userId })
      .with(optionalFilters({ isFavorite: input.favorite }))
      .with(
        (query) =>
          tag !== undefined &&
          query.where((template, { fns }) =>
            fns.raw`${template.tags} @> ARRAY[${tag}]::text[]`.returns('pg/bool@1'),
          ),
      )
      .with(
        (query) =>
          pattern !== undefined &&
          query.where((template) =>
            or(template.title.ilike(pattern), template.body.ilike(pattern)),
          ),
      )
      .orderBy([
        // A boolean has no sort operator in the query builder: false < true, as the column sorts.
        (template, { fns }) => fns.raw`${template.isFavorite}::int`.returns('pg/int4@1').desc(),
        (template) => template.lastUsedAt.desc({ nulls: 'last' }),
        (template) => template.updatedAt.desc(),
        (template) => template.id.asc(),
      ])
      .offset(input.offset)
      .limit(input.limit + 1)
      .all();
  }

  async update(
    id: string,
    userId: string,
    data: UpdatePromptTemplateInput,
  ): Promise<PromptTemplateRecord | null> {
    const result = await this.prisma.orm.public.PromptTemplate.where({ id, userId }).updateAndCount(
      data,
    );
    return result === 0 ? null : this.findOwned(id, userId);
  }

  async delete(id: string, userId: string): Promise<boolean> {
    const result = await this.prisma.orm.public.PromptTemplate.where({
      id,
      userId,
    }).deleteAndCount();
    return result > 0;
  }

  async recordUse(id: string, userId: string): Promise<PromptTemplateRecord | null> {
    const result = await this.prisma.orm.public.PromptTemplate.where({ id, userId }).updateAndCount(
      (template, { fns }) => ({
        usageCount: fns.add(template.usageCount, 1),
        lastUsedAt: new Date(),
      }),
    );
    return result === 0 ? null : this.findOwned(id, userId);
  }
}
