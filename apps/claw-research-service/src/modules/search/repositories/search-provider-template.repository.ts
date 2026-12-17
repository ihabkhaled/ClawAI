import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { Prisma, SearchProviderTemplate } from '../../../generated/prisma';

@Injectable()
export class SearchProviderTemplateRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<SearchProviderTemplate[]> {
    return this.prisma.searchProviderTemplate.findMany({
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    });
  }

  async findById(id: string): Promise<SearchProviderTemplate | null> {
    return this.prisma.searchProviderTemplate.findUnique({ where: { id } });
  }

  async findBySlug(slug: string): Promise<SearchProviderTemplate | null> {
    return this.prisma.searchProviderTemplate.findUnique({ where: { slug } });
  }

  async findManyBySlugs(slugs: string[]): Promise<SearchProviderTemplate[]> {
    return this.prisma.searchProviderTemplate.findMany({ where: { slug: { in: slugs } } });
  }

  async update(
    id: string,
    data: Prisma.SearchProviderTemplateUpdateInput,
  ): Promise<SearchProviderTemplate> {
    return this.prisma.searchProviderTemplate.update({ where: { id }, data });
  }

  async create(data: Prisma.SearchProviderTemplateCreateInput): Promise<SearchProviderTemplate> {
    return this.prisma.searchProviderTemplate.create({ data });
  }
}
