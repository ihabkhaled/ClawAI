import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { LINKED_ACCOUNTS_LIMIT } from '../constants/anti-abuse.constants';
import type { DeviceRecordInput, HashedDevice } from '../types/device.types';
import type { LinkedUserRow, LinkingSignals } from '../types/linked-accounts.types';

/**
 * `user_devices` plus the two trial reads the one-trial-per-device rule needs.
 * Pure data access: what a count MEANS is the DeviceTrustService's decision.
 * Every list is bounded by LINKED_ACCOUNTS_LIMIT.
 */
@Injectable()
export class UserDeviceRepository {
  private readonly logger = new Logger(UserDeviceRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  /** One row per (user, fingerprint): first sight creates it, every later one refreshes it. */
  async upsert(input: DeviceRecordInput): Promise<void> {
    const { userId, device, origin, seenAt } = input;
    this.logger.debug(`upsert: device row for user ${userId}`);
    await this.prisma.orm.public.UserDevice.upsert({
      create: {
        userId,
        fingerprintHash: device.fingerprintHash,
        deviceIdHash: device.deviceIdHash,
        firstIp: origin.ip,
        lastIp: origin.ip,
        userAgent: origin.userAgent,
        countryCode: origin.countryCode,
        firstSeenAt: seenAt,
        lastSeenAt: seenAt,
      },
      update: {
        deviceIdHash: device.deviceIdHash,
        lastIp: origin.ip,
        userAgent: origin.userAgent,
        countryCode: origin.countryCode,
        lastSeenAt: seenAt,
      },
      conflictOn: ['userId', 'fingerprintHash'],
    });
  }

  /** Trial redemptions held by ANY account seen on this fingerprint or device id. */
  async countTrialsSharingDevice(device: HashedDevice): Promise<number> {
    return this.prisma.orm.public.PlanTrialRedemption.where((redemption) =>
      redemption.user.some((user) =>
        user.devices.some((seen) =>
          or(
            seen.fingerprintHash.eq(device.fingerprintHash),
            seen.deviceIdHash.eq(device.deviceIdHash),
          ),
        ),
      ),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** Trial redemptions started since `since` by accounts registered from `network`. */
  async countNetworkTrialsSince(network: string, since: Date): Promise<number> {
    return this.prisma.orm.public.PlanTrialRedemption.where((redemption) =>
      and(redemption.startedAt.gte(since), redemption.user.some({ registrationNetwork: network })),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** The inspected account's device hashes and registration network; null when it does not exist. */
  async findLinkingSignals(userId: string): Promise<LinkingSignals | null> {
    const user = await this.prisma.orm.public.User.where({ id: userId })
      .select('registrationNetwork')
      .include('devices', (devices) => devices.select('fingerprintHash', 'deviceIdHash'))
      .first();
    return user === null
      ? null
      : {
          fingerprintHashes: user.devices.map((d) => d.fingerprintHash),
          deviceIdHashes: user.devices.map((d) => d.deviceIdHash),
          registrationNetwork: user.registrationNetwork,
        };
  }

  async findUserIdsByFingerprints(hashes: string[], excludeUserId: string): Promise<string[]> {
    const rows = await this.prisma.orm.public.UserDevice.where((row) =>
      and(row.fingerprintHash.in(hashes), row.userId.neq(excludeUserId)),
    )
      .select('userId')
      .orderBy((row) => row.userId.asc())
      .distinctOn('userId')
      .limit(LINKED_ACCOUNTS_LIMIT)
      .all();
    return rows.map((row) => row.userId);
  }

  async findUserIdsByDeviceIds(hashes: string[], excludeUserId: string): Promise<string[]> {
    const rows = await this.prisma.orm.public.UserDevice.where((row) =>
      and(row.deviceIdHash.in(hashes), row.userId.neq(excludeUserId)),
    )
      .select('userId')
      .orderBy((row) => row.userId.asc())
      .distinctOn('userId')
      .limit(LINKED_ACCOUNTS_LIMIT)
      .all();
    return rows.map((row) => row.userId);
  }

  async findUserIdsByNetwork(network: string, excludeUserId: string): Promise<string[]> {
    const rows = await this.prisma.orm.public.User.where({ registrationNetwork: network })
      .where((user) => user.id.neq(excludeUserId))
      .select('id')
      .orderBy((user) => user.createdAt.desc())
      .limit(LINKED_ACCOUNTS_LIMIT)
      .all();
    return rows.map((row) => row.id);
  }

  async findUsersByIds(ids: string[]): Promise<LinkedUserRow[]> {
    return this.prisma.orm.public.User.where((user) => user.id.in(ids))
      .select('id', 'email', 'status', 'bannedAt', 'createdAt')
      .orderBy((user) => user.createdAt.desc())
      .limit(LINKED_ACCOUNTS_LIMIT)
      .all();
  }
}
