import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  FetchStrategyConfig,
  FetchStrategyConfigCreateInput,
  FetchStrategyConfigUpdateInput,
  FetchStrategyKind,
} from '../../../generated/prisma';

@Injectable()
export class FetchStrategyConfigRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByKind(kind: FetchStrategyKind): Promise<FetchStrategyConfig | null> {
    return this.prisma.orm.public.FetchStrategyConfig.where({ kind }).first();
  }

  async create(data: FetchStrategyConfigCreateInput): Promise<FetchStrategyConfig> {
    return this.prisma.orm.public.FetchStrategyConfig.create(data);
  }

  async update(
    kind: FetchStrategyKind,
    data: FetchStrategyConfigUpdateInput,
  ): Promise<FetchStrategyConfig> {
    return this.prisma.orm.public.FetchStrategyConfig.where({ kind })
      .updateFirst(data)
      .then((row) => requireRow(row, 'FetchStrategyConfig'));
  }

  /** Enabled strategies, ordered cheapest-first — the escalation chain. */
  async listEnabledByTier(): Promise<FetchStrategyConfig[]> {
    return this.prisma.orm.public.FetchStrategyConfig.where({ enabled: true })
      .orderBy((config) => config.tier.asc())
      .all();
  }

  /** Full status table for the admin-readable endpoint, enabled or not. */
  async listAll(): Promise<FetchStrategyConfig[]> {
    return this.prisma.orm.public.FetchStrategyConfig.orderBy((config) => config.tier.asc()).all();
  }
}
