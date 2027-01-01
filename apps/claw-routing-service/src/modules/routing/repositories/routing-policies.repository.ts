import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type RoutingPolicy } from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import {
  type CreatePolicyData,
  type PolicyFilters,
  type UpdatePolicyData,
} from '../types/routing.types';

@Injectable()
export class RoutingPoliciesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreatePolicyData): Promise<RoutingPolicy> {
    return this.prisma.orm.public.RoutingPolicy.create(data);
  }

  async findById(id: string): Promise<RoutingPolicy | null> {
    return this.prisma.orm.public.RoutingPolicy.where({ id }).first();
  }

  async findAll(filters: PolicyFilters, page: number, limit: number): Promise<RoutingPolicy[]> {
    const skip = (page - 1) * limit;

    return this.matching(filters)
      .orderBy((policy) => policy.priority.asc())
      .offset(skip)
      .limit(limit)
      .all();
  }

  async countAll(filters: PolicyFilters): Promise<number> {
    const { total } = await this.matching(filters).aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  async findActivePolicies(): Promise<RoutingPolicy[]> {
    return this.prisma.orm.public.RoutingPolicy.where({ isActive: true })
      .orderBy((policy) => policy.priority.asc())
      .all();
  }

  async update(id: string, data: UpdatePolicyData): Promise<RoutingPolicy> {
    return this.prisma.orm.public.RoutingPolicy.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'RoutingPolicy'));
  }

  async delete(id: string): Promise<RoutingPolicy> {
    return this.prisma.orm.public.RoutingPolicy.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'RoutingPolicy'));
  }

  private matching(filters: PolicyFilters): PrismaModels['RoutingPolicy'] {
    return this.prisma.orm.public.RoutingPolicy.with(
      optionalFilters({ routingMode: filters.routingMode, isActive: filters.isActive }),
    );
  }
}
