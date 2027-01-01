import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DeviceStatus } from '../../../common/enums/device-status.enum';
import type { Device, DeviceCreateInput } from '../../../generated/prisma';
import type { ListDevicesQueryDto } from '../dto/list-devices-query.dto';

@Injectable()
export class DeviceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: DeviceCreateInput): Promise<Device> {
    return this.prisma.orm.public.Device.create(data);
  }

  async findById(id: string): Promise<Device | null> {
    return this.prisma.orm.public.Device.where({ id }).first();
  }

  async findByIdForUser(id: string, userId: string): Promise<Device | null> {
    const device = await this.prisma.orm.public.Device.where({ id }).first();
    return device?.userId !== userId ? null : device;
  }

  async findByIdWithCounts(
    id: string,
  ): Promise<(Device & { _count: { sessions: number; refreshTokens: number } }) | null> {
    const row = await this.prisma.orm.public.Device.where({ id })
      .include('sessions', (sessions) => sessions.count())
      .include('refreshTokens', (tokens) => tokens.count())
      .first();
    if (row === null) return null;
    const { sessions, refreshTokens, ...device } = row;
    return { ...device, _count: { sessions, refreshTokens } };
  }

  async listByUser(
    userId: string,
    query: ListDevicesQueryDto,
  ): Promise<{ data: Device[]; total: number }> {
    const skip = (query.page - 1) * query.pageSize;
    const [data, total] = await this.prisma.transaction(async (tx) => {
      const matching = tx.orm.public.Device.where({ userId }).with(
        optionalFilters({ status: query.status }),
      );
      const rows = await matching
        .orderBy([(device) => device.lastSeenAt.desc(), (device) => device.createdAt.desc()])
        .offset(skip)
        .limit(query.pageSize)
        .all();
      const count = await matching.aggregate((agg) => ({ total: agg.count() }));
      return [rows, count.total] as const;
    });
    return { data, total };
  }

  /** Live (not revoked) devices of one credential class; the mobile pairing cap counts these. */
  async countActiveByClass(userId: string, tokenClass: string): Promise<number> {
    return this.prisma.orm.public.Device.where({ userId, tokenClass, status: DeviceStatus.ACTIVE })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async updateName(id: string, name: string): Promise<Device> {
    return this.prisma.orm.public.Device.where({ id })
      .updateFirst({ name })
      .then((row) => requireRow(row, 'Device'));
  }

  async updateScopes(id: string, scopesCsv: string): Promise<Device> {
    return this.prisma.orm.public.Device.where({ id })
      .updateFirst({ scopesCsv })
      .then((row) => requireRow(row, 'Device'));
  }

  async updateLastSeen(id: string, ip: string | null): Promise<void> {
    requireRow(
      await this.prisma.orm.public.Device.where({ id }).updateFirst({
        lastSeenAt: new Date(),
        lastIp: ip,
      }),
      'Device',
    );
  }

  async markRevoked(id: string, reason: string | null): Promise<Device> {
    return this.prisma.orm.public.Device.where({ id })
      .updateFirst({
        status: DeviceStatus.REVOKED,
        revokedAt: new Date(),
        revokeReason: reason,
      })
      .then((row) => requireRow(row, 'Device'));
  }
}
