import { optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { containsPattern } from '../../../common/utilities/like-pattern.utility';
import type { Recipe, RecipeCreateInput, RecipeUpdateInput } from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import type { ListRecipesQueryDto } from '../dto/list-recipes-query.dto';
import type { PaginatedRecipes } from '../types/paginated-recipes.types';

/**
 * Pure data access for `Recipe`. No business logic, no throw — services
 * decide what to do with null returns.
 */
@Injectable()
export class RecipeRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: RecipeCreateInput): Promise<Recipe> {
    return this.prisma.orm.public.Recipe.create(data);
  }

  async findByIdForUser(id: string, userId: string): Promise<Recipe | null> {
    return this.prisma.orm.public.Recipe.where({ id, userId }).first();
  }

  async findByNameForUser(name: string, userId: string): Promise<Recipe | null> {
    return this.prisma.orm.public.Recipe.where({ name, userId }).first();
  }

  async update(id: string, data: RecipeUpdateInput, bumpVersion = false): Promise<Recipe> {
    const row = this.prisma.orm.public.Recipe.where({ id });
    const updated = bumpVersion
      ? await row.updateFirst((recipe, { fns }) => ({
          ...data,
          version: fns.add(recipe.version, 1),
        }))
      : await row.updateFirst(data);
    return requireRow(updated, 'Recipe');
  }

  async deleteById(id: string): Promise<void> {
    requireRow(await this.prisma.orm.public.Recipe.where({ id }).deleteFirst(), 'Recipe');
  }

  async list(query: ListRecipesQueryDto, userId: string): Promise<PaginatedRecipes> {
    const matching = this.matching(query, userId);
    const skip = (query.page - 1) * query.pageSize;
    const [data, count] = await Promise.all([
      matching
        .orderBy((recipe) => recipe.updatedAt.desc())
        .offset(skip)
        .limit(query.pageSize)
        .all(),
      matching.aggregate((agg) => ({ total: agg.count() })),
    ]);
    return { data, total: count.total, page: query.page, pageSize: query.pageSize };
  }

  private matching(query: ListRecipesQueryDto, userId: string): PrismaModels['Recipe'] {
    const owned = this.prisma.orm.public.Recipe.where({ userId }).with(
      optionalFilters({ isEnabled: query.isEnabled }),
    );
    const pattern =
      query.search === undefined || query.search.length === 0
        ? null
        : containsPattern(query.search);
    return pattern === null
      ? owned
      : owned.where((recipe) => or(recipe.name.ilike(pattern), recipe.description.ilike(pattern)));
  }
}
