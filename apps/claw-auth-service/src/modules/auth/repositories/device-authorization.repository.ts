import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import type {
  DeviceAuthorizationGrant,
  DeviceAuthorizationGrantCreateInput,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

@Injectable()
export class DeviceAuthorizationRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: DeviceAuthorizationGrantCreateInput): Promise<DeviceAuthorizationGrant> {
    return this.prisma.orm.public.DeviceAuthorizationGrant.create(data);
  }

  findByDeviceCodeHash(deviceCodeHash: string): Promise<DeviceAuthorizationGrant | null> {
    return this.prisma.orm.public.DeviceAuthorizationGrant.where({ deviceCodeHash }).first();
  }

  async approve(userCode: string, userId: string, now: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.DeviceAuthorizationGrant.where({
      userCode,
      status: 'PENDING',
    })
      .where((grant) => grant.expiresAt.gt(now))
      .updateAndCount({ status: 'APPROVED', approvedByUserId: userId, approvedAt: now });
    return result === 1;
  }

  async deny(userCode: string, now: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.DeviceAuthorizationGrant.where({
      userCode,
      status: 'PENDING',
    })
      .where((grant) => grant.expiresAt.gt(now))
      .updateAndCount({ status: 'DENIED', deniedAt: now });
    return result === 1;
  }

  async recordPoll(id: string, now: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.DeviceAuthorizationGrant.where({ id })
      .where((grant) => grant.status.in(['PENDING', 'APPROVED']))
      .updateAndCount({ lastPolledAt: now });
    return result === 1;
  }

  async slowDown(id: string, now: Date, seconds: number): Promise<number> {
    const grant = requireRow(
      await this.prisma.orm.public.DeviceAuthorizationGrant.where({ id }).updateFirst(
        (current, { fns }) => ({
          intervalSeconds: fns.add(current.intervalSeconds, seconds),
          pollViolationCount: fns.add(current.pollViolationCount, 1),
          lastPolledAt: now,
        }),
      ),
      'DeviceAuthorizationGrant',
    );
    return grant.intervalSeconds;
  }

  async consume(id: string, now: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.DeviceAuthorizationGrant.where({
      id,
      status: 'APPROVED',
      consumedAt: null,
    })
      .where((grant) => grant.expiresAt.gt(now))
      .updateAndCount({ status: 'CONSUMED', consumedAt: now });
    return result === 1;
  }
}
