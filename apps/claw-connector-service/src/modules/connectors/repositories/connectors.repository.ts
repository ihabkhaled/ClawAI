import { Injectable } from '@nestjs/common';
import { requireRow } from '@claw/shared-utilities';
import { optionalFilters, or } from '@prisma/orm-postgres/orm-client';

import type { PrismaModels } from '../../../generated/prisma/client';
import { containsPattern } from '../../../common/utilities/like-pattern.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type Connector, type ConnectorStatus } from '../../../generated/prisma';
import {
  type ConnectorFilters,
  type ConnectorPaygPolicyRow,
  type ConnectorWithProviderDefinition,
  type CreateConnectorData,
  type UpdateConnectorData,
} from '../types/connectors.types';
import { isConnectorProvider } from '../utilities/connector-provider.utility';

@Injectable()
export class ConnectorsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateConnectorData): Promise<Connector> {
    return this.prisma.transaction(async (tx) => {
      const connector = await tx.orm.public.Connector.create(data);
      if (data.providerDefinitionId !== undefined) {
        requireRow(
          await tx.orm.public.ConnectorProviderDefinition.where({
            id: data.providerDefinitionId,
          }).updateFirst({ everConnected: true }),
          'ConnectorProviderDefinition',
        );
      }
      return connector;
    });
  }

  async findById(id: string): Promise<ConnectorWithProviderDefinition | null> {
    const row = await this.prisma.orm.public.Connector.where({ id })
      .include('models', (models) => models.count())
      .include('providerDefinition', (definition) => definition.select('key', 'displayName'))
      .first();
    if (row === null) return null;
    const { models, ...connector } = row;
    return { ...connector, _count: { models } };
  }

  async findAll(
    filters: ConnectorFilters,
    page: number,
    limit: number,
  ): Promise<ConnectorWithProviderDefinition[]> {
    const rows = await this.filtered(filters)
      .include('models', (models) => models.count())
      .include('providerDefinition', (definition) => definition.select('key', 'displayName'))
      .orderBy((connector) => connector.createdAt.desc())
      .offset((page - 1) * limit)
      .limit(limit)
      .all();
    return rows.map(({ models, ...connector }) => ({ ...connector, _count: { models } }));
  }

  async update(id: string, data: UpdateConnectorData): Promise<Connector> {
    return requireRow(
      await this.prisma.orm.public.Connector.where({ id }).updateFirst(data),
      'Connector',
    );
  }

  async findByProvider(provider: string): Promise<Connector | null> {
    // A provider outside the enum (the routing sentinel "AUTO" reached here for
    // every auto-routed Runtime V2 run) makes Prisma raise a validation error
    // that surfaced as an opaque 500. An unknown provider simply has no
    // connector.
    const candidates = isConnectorProvider(provider)
      ? this.usable().where({ provider })
      : this.prisma.orm.public.Connector.where({ isEnabled: true }).where((connector) =>
          connector.providerDefinition.some({ key: provider.toUpperCase(), isActive: true }),
        );
    return candidates.orderBy((connector) => connector.createdAt.desc()).first();
  }

  async findEnabled(): Promise<Connector[]> {
    return this.usable()
      .orderBy((connector) => connector.createdAt.desc())
      .all();
  }

  async findEnabledHealthSnapshotRows(): Promise<
    Array<{
      provider: string;
      status: ConnectorStatus;
      isLocal: boolean;
    }>
  > {
    const rows = await this.usable()
      .select('provider', 'status')
      .include('providerDefinition', (definition) => definition.select('key'))
      .all();
    return rows.map((row) => ({
      provider: row.providerDefinition?.key ?? row.provider,
      status: row.status,
      isLocal: row.provider === 'OLLAMA' || row.provider === 'LLAMACPP',
    }));
  }

  /**
   * Every connector's PAYG classification, projected to the three columns the
   * provider-grain rollup needs.
   *
   * Deliberately unfiltered and unpaginated: the rollup has to see disabled
   * rows too, so a provider whose only PAYG connector is switched off still
   * appears in the map as an explicit `false` instead of disappearing. The
   * table holds one row per configured provider account — tens, not thousands —
   * so reading all of them costs less than the two grouped queries a
   * conditional aggregate would need.
   */
  async findPaygPolicyRows(): Promise<ConnectorPaygPolicyRow[]> {
    const rows = await this.prisma.orm.public.Connector.select(
      'provider',
      'isEnabled',
      'isPayAsYouGo',
    )
      .include('providerDefinition', (definition) => definition.select('key', 'isActive'))
      .orderBy((connector) => connector.provider.asc())
      .all();
    return rows.map(({ provider, isEnabled, isPayAsYouGo, providerDefinition }) => ({
      provider: providerDefinition?.key ?? provider,
      isEnabled: isEnabled && (providerDefinition?.isActive ?? true),
      isPayAsYouGo,
    }));
  }

  async delete(id: string): Promise<Connector> {
    return requireRow(
      await this.prisma.orm.public.Connector.where({ id }).deleteFirst(),
      'Connector',
    );
  }

  async countAll(filters: ConnectorFilters): Promise<number> {
    const { total } = await this.filtered(filters).aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  /** Enabled connectors whose provider definition, if any, is active. */
  private usable(): PrismaModels['Connector'] {
    return this.prisma.orm.public.Connector.where({ isEnabled: true }).where((connector) =>
      or(
        connector.providerDefinitionId.isNull(),
        connector.providerDefinition.some({ isActive: true }),
      ),
    );
  }

  private filtered({
    provider,
    status,
    isEnabled,
    search,
  }: ConnectorFilters): PrismaModels['Connector'] {
    return this.prisma.orm.public.Connector.with(
      optionalFilters({ provider, status, isEnabled }),
    ).with(
      (query) =>
        search && query.where((connector) => connector.name.ilike(containsPattern(search))),
    );
  }
}
