import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import type { BillingGateway } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { GATEWAY_CONFIG_SEED_LOCK_ID } from '../constants/gateway-config.constants';
import type {
  GatewayBootstrapInput,
  GatewayBootstrapOutcome,
  GatewayConfigurationRecord,
  GatewayConfigurationWrite,
} from '../types/gateway-config.types';

@Injectable()
export class GatewayConfigRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<GatewayConfigurationRecord[]> {
    return this.prisma.orm.public.GatewayConfiguration.orderBy((configuration) =>
      configuration.gateway.asc(),
    ).all();
  }

  async findEnabled(): Promise<GatewayConfigurationRecord[]> {
    return this.prisma.orm.public.GatewayConfiguration.where({ isEnabled: true })
      .orderBy((configuration) => configuration.gateway.asc())
      .all();
  }

  findByGateway(gateway: BillingGateway): Promise<GatewayConfigurationRecord | null> {
    return this.prisma.orm.public.GatewayConfiguration.where({ gateway }).first();
  }

  upsert(
    gateway: BillingGateway,
    data: GatewayConfigurationWrite,
  ): Promise<GatewayConfigurationRecord> {
    return this.prisma.orm.public.GatewayConfiguration.upsert({
      create: { gateway, ...data },
      update: data,
      conflictOn: ['gateway'],
    });
  }

  importEnvironmentOnce(input: GatewayBootstrapInput): Promise<GatewayBootstrapOutcome> {
    return this.prisma.transaction(async (transaction) => {
      await transaction.query(
        transaction.raw
          .sql`SELECT pg_advisory_xact_lock(${GATEWAY_CONFIG_SEED_LOCK_ID})::text AS "locked"`
          .returnsRow({ locked: 'pg/text@1' })
          .build(),
      );
      const execution = await transaction.orm.public.SeedExecution.where({
        name: input.name,
        version: input.version,
      }).first();
      if (execution?.status === 'COMPLETED') {
        return execution.checksum === input.checksum ? 'ALREADY_APPLIED' : 'CHECKSUM_MISMATCH';
      }
      await transaction.orm.public.SeedExecution.upsert({
        create: {
          name: input.name,
          version: input.version,
          checksum: input.checksum,
          status: 'RUNNING',
        },
        update: { checksum: input.checksum, status: 'RUNNING', error: null },
        conflictOn: ['name', 'version'],
      });
      for (const configuration of input.configurations) {
        const { gateway, ...data } = configuration;
        await transaction.orm.public.GatewayConfiguration.upsert({
          create: { gateway, ...data },
          update: {},
          conflictOn: ['gateway'],
        });
      }
      requireRow(
        await transaction.orm.public.SeedExecution.where({
          name: input.name,
          version: input.version,
        }).updateFirst({ status: 'COMPLETED', completedAt: new Date(), error: null }),
        'SeedExecution',
      );
      return 'APPLIED';
    });
  }
}
