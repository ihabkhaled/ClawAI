import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { BannedDeviceHashKind } from '../enums/banned-device-hash-kind.enum';
import { DeviceMarkReason } from '../enums/device-mark-reason.enum';
import { unexpired } from '../utilities/unexpired-mark.utility';
import type { DevicelessOrigin, DeviceMarkInput } from '../types/abuse-defense.types';
import type { HashedDevice } from '../../anti-abuse/types/device.types';

/**
 * `banned_device_marks`. A mark is active while `lifted_at` is null and it has not expired;
 * lifting is reversible by marking again.
 */
@Injectable()
export class BannedDeviceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Marks the hashes, idempotently. A mark an administrator lifted earlier for the same account is
   * made active again (the account was banned for life a second time), not duplicated. An expired
   * attack mark is re-activated the same way, taking the new expiry instead of the old one.
   */
  async markMany(marks: readonly DeviceMarkInput[]): Promise<void> {
    if (marks.length === 0) {
      return;
    }
    await this.prisma.$transaction([
      this.prisma.bannedDeviceMark.createMany({
        data: marks.map((mark) => ({
          hashKind: mark.kind,
          hashValue: mark.value,
          sourceUserId: mark.sourceUserId,
          reasonCode: mark.reason,
          expiresAt: mark.expiresAt ?? null,
        })),
        skipDuplicates: true,
      }),
      // Only the same reason is re-activated, so one kind of mark never replaces another.
      ...marks.map((mark) =>
        this.prisma.bannedDeviceMark.updateMany({
          where: {
            hashKind: mark.kind,
            hashValue: mark.value,
            sourceUserId: mark.sourceUserId,
            reasonCode: mark.reason,
            OR: [{ liftedAt: { not: null } }, { expiresAt: { not: null } }],
          },
          data: { liftedAt: null, expiresAt: mark.expiresAt ?? null },
        }),
      ),
    ]);
  }

  /** The source account was unbanned: its marks stop refusing sign-ups. Returns how many were active. */
  async liftBySource(sourceUserId: string, now: Date): Promise<number> {
    const result = await this.prisma.bannedDeviceMark.updateMany({
      where: { sourceUserId, liftedAt: null },
      data: { liftedAt: now },
    });
    return result.count;
  }

  /** Lifts only the ATTACK_BLOCK marks of one source account; a lifetime ban's marks stay. */
  async liftAttackMarks(sourceUserId: string, now: Date): Promise<number> {
    const result = await this.prisma.bannedDeviceMark.updateMany({
      where: { sourceUserId, reasonCode: DeviceMarkReason.ATTACK_BLOCK, liftedAt: null },
      data: { liftedAt: now },
    });
    return result.count;
  }

  /**
   * Whether an attack-blocked device is behind a request that named no device: a device this account
   * used, or one last seen on this address. A join, so no list of marks is ever cut short.
   */
  async hasAttackBlockBehind(origin: DevicelessOrigin, now: Date): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<Array<{ blocked: boolean }>>`
      SELECT EXISTS (
        SELECT 1
        FROM "banned_device_marks" m
        JOIN "user_devices" d
          ON (m."hash_kind" = ${BannedDeviceHashKind.FINGERPRINT} AND d."fingerprint_hash" = m."hash_value")
          OR (m."hash_kind" = ${BannedDeviceHashKind.DEVICE_ID} AND d."device_id_hash" = m."hash_value")
        WHERE m."reason_code" = ${DeviceMarkReason.ATTACK_BLOCK}
          AND m."lifted_at" IS NULL
          AND (m."expires_at" IS NULL OR m."expires_at" > ${now})
          AND (d."user_id" = ${origin.userId} OR d."last_ip" = ${origin.ip})
      ) AS "blocked"`;
    return rows[0]?.blocked === true;
  }

  /**
   * Active, unexpired marks on either hash of this device, ignoring the ones the given account
   * itself caused.
   */
  async countActiveFor(device: HashedDevice, exceptSourceUserId?: string): Promise<number> {
    return this.prisma.bannedDeviceMark.count({
      where: {
        liftedAt: null,
        ...(exceptSourceUserId === undefined ? {} : { sourceUserId: { not: exceptSourceUserId } }),
        AND: [unexpired()],
        OR: [
          { hashKind: BannedDeviceHashKind.FINGERPRINT, hashValue: device.fingerprintHash },
          { hashKind: BannedDeviceHashKind.DEVICE_ID, hashValue: device.deviceIdHash },
        ],
      },
    });
  }

  /** Active, unexpired ATTACK_BLOCK marks on either hash of this device. */
  async countActiveAttackBlocks(device: HashedDevice): Promise<number> {
    return this.prisma.bannedDeviceMark.count({
      where: {
        liftedAt: null,
        reasonCode: DeviceMarkReason.ATTACK_BLOCK,
        AND: [unexpired()],
        OR: [
          { hashKind: BannedDeviceHashKind.FINGERPRINT, hashValue: device.fingerprintHash },
          { hashKind: BannedDeviceHashKind.DEVICE_ID, hashValue: device.deviceIdHash },
        ],
      },
    });
  }
}
