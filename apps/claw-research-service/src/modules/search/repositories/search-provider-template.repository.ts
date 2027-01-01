import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  SearchProviderTemplate,
  SearchProviderTemplateCreateInput,
  SearchProviderTemplateUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class SearchProviderTemplateRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<SearchProviderTemplate[]> {
    return this.prisma.orm.public.SearchProviderTemplate.orderBy([
      (template) => template.sortOrder.asc(),
      (template) => template.label.asc(),
    ]).all();
  }

  async findById(id: string): Promise<SearchProviderTemplate | null> {
    return this.prisma.orm.public.SearchProviderTemplate.where({ id }).first();
  }

  async findBySlug(slug: string): Promise<SearchProviderTemplate | null> {
    return this.prisma.orm.public.SearchProviderTemplate.where({ slug }).first();
  }

  async findManyBySlugs(slugs: string[]): Promise<SearchProviderTemplate[]> {
    return this.prisma.orm.public.SearchProviderTemplate.where((template) =>
      template.slug.in(slugs),
    ).all();
  }

  async update(
    id: string,
    data: SearchProviderTemplateUpdateInput,
  ): Promise<SearchProviderTemplate> {
    return this.prisma.orm.public.SearchProviderTemplate.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'SearchProviderTemplate'));
  }

  async create(data: SearchProviderTemplateCreateInput): Promise<SearchProviderTemplate> {
    return this.prisma.orm.public.SearchProviderTemplate.create(data);
  }
}
