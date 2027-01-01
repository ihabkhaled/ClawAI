import { and, optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { CapabilityClass } from '../../../common/enums/capability-class.enum';
import { CapabilityInvocationStatus } from '../../../common/enums/capability-invocation-status.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  CapabilityInvocation,
  CapabilityInvocationCreateInput,
  CapabilityInvocationUpdateInput,
} from '../../../generated/prisma';
import type { ListCapabilitiesQueryDto } from '../dto/list-capabilities-query.dto';
import type { PaginatedCapabilities } from '../types/capability.types';

/**
 * Pure data access for `CapabilityInvocation`. No throw, no business
 * logic — all decisions live in the service / manager layer.
 */
@Injectable()
export class CapabilityInvocationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CapabilityInvocationCreateInput): Promise<CapabilityInvocation> {
    return this.prisma.orm.public.CapabilityInvocation.create(data);
  }

  async findById(id: string): Promise<CapabilityInvocation | null> {
    return this.prisma.orm.public.CapabilityInvocation.where({ id }).first();
  }

  async findByIdForUser(id: string, userId: string): Promise<CapabilityInvocation | null> {
    return this.prisma.orm.public.CapabilityInvocation.where({ id, userId }).first();
  }

  async findActiveForDevice(deviceId: string, take = 25): Promise<CapabilityInvocation[]> {
    return this.prisma.orm.public.CapabilityInvocation.where({ deviceId })
      .where((invocation) =>
        and(
          invocation.status.in([
            CapabilityInvocationStatus.AUTO_APPROVED,
            CapabilityInvocationStatus.APPROVED,
          ]),
          invocation.expiresAt.gt(new Date()),
        ),
      )
      .orderBy((invocation) => invocation.createdAt.asc())
      .limit(take)
      .all();
  }

  async list(query: ListCapabilitiesQueryDto, userId: string): Promise<PaginatedCapabilities> {
    const skip = (query.page - 1) * query.pageSize;
    const [data, total] = await this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.CapabilityInvocation.where({ userId }).with(
        optionalFilters({
          status: query.status,
          capabilityClass: query.capabilityClass,
          recipeRunId: query.recipeRunId,
          deviceId: query.deviceId,
        }),
      );
      const rows = await matching
        .orderBy((invocation) => invocation.createdAt.desc())
        .offset(skip)
        .limit(query.pageSize)
        .all();
      const count = await matching.aggregate((agg) => ({ total: agg.count() }));
      return [rows, count.total] as const;
    });
    return { data, total, page: query.page, pageSize: query.pageSize };
  }

  /** `undoPlan: null` stores JSON null, which is what "no undo plan" has always been here. */
  async update(id: string, data: CapabilityInvocationUpdateInput): Promise<CapabilityInvocation> {
    const row = this.prisma.orm.public.CapabilityInvocation.where({ id });
    const updated =
      data.undoPlan === null
        ? await row.updateFirst((_, { fns }) => ({
            ...data,
            undoPlan: fns.raw`'null'::jsonb`.returns('pg/jsonb@1'),
          }))
        : await row.updateFirst(data);
    return requireRow(updated, 'CapabilityInvocation');
  }

  async tryStartExecution(id: string, deviceId: string): Promise<CapabilityInvocation | null> {
    const result = await this.prisma.orm.public.CapabilityInvocation.where({ id, deviceId })
      .where((invocation) =>
        invocation.status.in([
          CapabilityInvocationStatus.APPROVED,
          CapabilityInvocationStatus.AUTO_APPROVED,
        ]),
      )
      .updateAndCount({
        status: CapabilityInvocationStatus.EXECUTING,
        startedExecutingAt: new Date(),
      });
    return result === 0 ? null : this.prisma.orm.public.CapabilityInvocation.where({ id }).first();
  }

  async expireStale(before: Date): Promise<number> {
    const result = await this.prisma.orm.public.CapabilityInvocation.where({
      status: CapabilityInvocationStatus.PENDING_APPROVAL,
    })
      .where((invocation) => invocation.expiresAt.lt(before))
      .updateAndCount({ status: CapabilityInvocationStatus.EXPIRED });
    return result;
  }

  async resetStuckExecuting(before: Date): Promise<number> {
    const result = await this.prisma.orm.public.CapabilityInvocation.where({
      status: CapabilityInvocationStatus.EXECUTING,
    })
      .where((invocation) => invocation.startedExecutingAt.lt(before))
      .updateAndCount({
        status: CapabilityInvocationStatus.FAILED,
        executionError: 'Capability timed out during execution',
      });
    return result;
  }

  async countForUserClass(userId: string, capabilityClass: CapabilityClass): Promise<number> {
    return this.prisma.orm.public.CapabilityInvocation.where({ userId, capabilityClass })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async deviceAgeDays(deviceId: string): Promise<number | null> {
    const device = await this.prisma.orm.public.Device.where({ id: deviceId }).first();
    if (device === null) {
      return null;
    }
    const ms = Date.now() - device.createdAt.getTime();
    return Math.floor(ms / (24 * 60 * 60 * 1000));
  }
}
