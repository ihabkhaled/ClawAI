import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { DeviceCodeStatus } from '../../../common/enums/device-code-status.enum';
import type { DeviceCodeRequest, DeviceCodeRequestCreateInput } from '../../../generated/prisma';

@Injectable()
export class DeviceCodeRequestRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: DeviceCodeRequestCreateInput): Promise<DeviceCodeRequest> {
    return this.prisma.orm.public.DeviceCodeRequest.create(data);
  }

  async findByHash(deviceCodeHash: string): Promise<DeviceCodeRequest | null> {
    return this.prisma.orm.public.DeviceCodeRequest.where({ deviceCodeHash }).first();
  }

  async findByUserCode(userCode: string): Promise<DeviceCodeRequest | null> {
    return this.prisma.orm.public.DeviceCodeRequest.where({ userCode }).first();
  }

  async incrementOffence(id: string, slowDownUntil: Date): Promise<DeviceCodeRequest> {
    return this.prisma.orm.public.DeviceCodeRequest.where({ id })
      .updateFirst((request, { fns }) => ({
        offenceCount: fns.add(request.offenceCount, 1),
        slowDownUntil,
      }))
      .then((row) => requireRow(row, 'DeviceCodeRequest'));
  }

  async approve(
    id: string,
    userId: string,
    deviceId: string,
    scopesCsv: string,
  ): Promise<DeviceCodeRequest | null> {
    const result = await this.prisma.orm.public.DeviceCodeRequest.where({
      id,
      status: DeviceCodeStatus.PENDING,
    }).updateAndCount({
      status: DeviceCodeStatus.APPROVED,
      approvedByUserId: userId,
      approvedDeviceId: deviceId,
      approvedScopesCsv: scopesCsv,
    });
    return result === 0 ? null : this.prisma.orm.public.DeviceCodeRequest.where({ id }).first();
  }

  async deny(id: string, userId: string): Promise<DeviceCodeRequest | null> {
    const result = await this.prisma.orm.public.DeviceCodeRequest.where({
      id,
      status: DeviceCodeStatus.PENDING,
    }).updateAndCount({ status: DeviceCodeStatus.DENIED, approvedByUserId: userId });
    return result === 0 ? null : this.prisma.orm.public.DeviceCodeRequest.where({ id }).first();
  }

  async markConsumed(id: string): Promise<void> {
    await this.prisma.orm.public.DeviceCodeRequest.where({
      id,
      status: DeviceCodeStatus.APPROVED,
    }).updateAndCount({ status: DeviceCodeStatus.CONSUMED, consumedAt: new Date() });
  }

  async findExpiredPending(now: Date): Promise<Pick<DeviceCodeRequest, 'id'>[]> {
    return this.prisma.orm.public.DeviceCodeRequest.where({ status: DeviceCodeStatus.PENDING })
      .where((request) => request.expiresAt.lt(now))
      .select('id')
      .all();
  }

  async markExpired(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const result = await this.prisma.orm.public.DeviceCodeRequest.where((request) =>
      request.id.in(ids),
    ).updateAndCount({ status: DeviceCodeStatus.EXPIRED });
    return result;
  }
}
