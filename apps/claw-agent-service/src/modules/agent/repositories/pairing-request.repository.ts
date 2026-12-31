import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { PairingStatus } from '../../../common/enums/pairing-status.enum';
import type { PairingRequest, PairingRequestCreateInput } from '../../../generated/prisma';

@Injectable()
export class PairingRequestRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: PairingRequestCreateInput): Promise<PairingRequest> {
    return this.prisma.orm.public.PairingRequest.create(data);
  }

  async findByCodeHash(codeHash: string): Promise<PairingRequest | null> {
    return this.prisma.orm.public.PairingRequest.where({ codeHash }).first();
  }

  async approve(
    id: string,
    userId: string,
    deviceId: string,
    scopesCsv: string,
  ): Promise<PairingRequest | null> {
    const result = await this.prisma.orm.public.PairingRequest.where({
      id,
      status: PairingStatus.PENDING,
    }).updateAndCount({
      status: PairingStatus.APPROVED,
      approvedByUserId: userId,
      approvedDeviceId: deviceId,
      approvedScopesCsv: scopesCsv,
    });
    return result === 0 ? null : this.prisma.orm.public.PairingRequest.where({ id }).first();
  }

  async deny(id: string, userId: string): Promise<PairingRequest | null> {
    const result = await this.prisma.orm.public.PairingRequest.where({
      id,
      status: PairingStatus.PENDING,
    }).updateAndCount({
      status: PairingStatus.DENIED,
      approvedByUserId: userId,
    });
    return result === 0 ? null : this.prisma.orm.public.PairingRequest.where({ id }).first();
  }

  async markConsumed(id: string): Promise<void> {
    await this.prisma.orm.public.PairingRequest.where({
      id,
      status: PairingStatus.APPROVED,
    }).updateAndCount({ status: PairingStatus.CONSUMED, consumedAt: new Date() });
  }

  async findExpiredPending(now: Date): Promise<Pick<PairingRequest, 'id'>[]> {
    return this.prisma.orm.public.PairingRequest.where({ status: PairingStatus.PENDING })
      .where((request) => request.expiresAt.lt(now))
      .select('id')
      .all();
  }

  async markExpired(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const result = await this.prisma.orm.public.PairingRequest.where((request) =>
      request.id.in(ids),
    ).updateAndCount({ status: PairingStatus.EXPIRED });
    return result;
  }
}
