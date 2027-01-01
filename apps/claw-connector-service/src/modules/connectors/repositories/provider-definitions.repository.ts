import { Injectable } from '@nestjs/common';
import { requireRow } from '@claw/shared-utilities';
import { optionalFilters, or } from '@prisma/orm-postgres/orm-client';

import {
  type ConnectorProvider,
  type ConnectorProviderDefinition,
  type ConnectorProviderDefinitionCreateInput,
  type ConnectorProviderDefinitionUpdateInput,
} from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import { containsPattern } from '../../../common/utilities/like-pattern.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type ProviderDefinitionFilters,
  type ProviderDefinitionRecord,
} from '../types/provider-definition.types';

@Injectable()
export class ProviderDefinitionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPage(
    filters: ProviderDefinitionFilters,
    page: number,
    limit: number,
  ): Promise<ProviderDefinitionRecord[]> {
    return this.filtered(filters)
      .include('connectors', (connectors) =>
        connectors.select('id').include('models', (models) => models.count()),
      )
      .orderBy([(definition) => definition.updatedAt.desc(), (definition) => definition.key.asc()])
      .offset((page - 1) * limit)
      .limit(limit)
      .all();
  }

  async count(filters: ProviderDefinitionFilters): Promise<number> {
    const { total } = await this.filtered(filters).aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  async findById(id: string): Promise<ProviderDefinitionRecord | null> {
    return this.prisma.orm.public.ConnectorProviderDefinition.where({ id })
      .include('connectors', (connectors) =>
        connectors.select('id').include('models', (models) => models.count()),
      )
      .first();
  }

  async findByKey(key: string): Promise<ConnectorProviderDefinition | null> {
    return this.prisma.orm.public.ConnectorProviderDefinition.where({ key }).first();
  }

  async findByConnectorProvider(
    provider: ConnectorProvider,
  ): Promise<ConnectorProviderDefinition | null> {
    return this.prisma.orm.public.ConnectorProviderDefinition.where({
      connectorProvider: provider,
    }).first();
  }

  async create(data: ConnectorProviderDefinitionCreateInput): Promise<ConnectorProviderDefinition> {
    return this.prisma.orm.public.ConnectorProviderDefinition.create(data);
  }

  async update(
    id: string,
    data: ConnectorProviderDefinitionUpdateInput,
  ): Promise<ConnectorProviderDefinition> {
    return requireRow(
      await this.prisma.orm.public.ConnectorProviderDefinition.where({ id }).updateFirst(data),
      'ConnectorProviderDefinition',
    );
  }

  async delete(id: string): Promise<ConnectorProviderDefinition> {
    return requireRow(
      await this.prisma.orm.public.ConnectorProviderDefinition.where({ id }).deleteFirst(),
      'ConnectorProviderDefinition',
    );
  }

  private filtered({
    isActive,
    isBuiltIn,
    adapterFamily,
    search,
  }: ProviderDefinitionFilters): PrismaModels['ConnectorProviderDefinition'] {
    return this.prisma.orm.public.ConnectorProviderDefinition.with(
      optionalFilters({ isActive, isBuiltIn, adapterFamily }),
    ).with(
      (query) =>
        search !== undefined &&
        query.where((definition) =>
          or(
            definition.key.ilike(containsPattern(search)),
            definition.displayName.ilike(containsPattern(search)),
            definition.description.ilike(containsPattern(search)),
          ),
        ),
    );
  }
}
