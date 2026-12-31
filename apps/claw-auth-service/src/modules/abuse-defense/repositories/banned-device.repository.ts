import { and, or } from '@prisma/orm-postgres/orm-client';
import { param } from '@prisma/orm-postgres/runtime';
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
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.BannedDeviceMark.createAndCount(
        marks.map((mark) => ({
          hashKind: mark.kind,
          hashValue: mark.value,
          sourceUserId: mark.sourceUserId,
          reasonCode: mark.reason,
          expiresAt: mark.expiresAt ?? null,
        })),
        { onConflict: 'skip' },
      );
      // Only the same reason is re-activated, so one kind of mark never replaces another.
      for (const mark of marks) {
        await tx.orm.public.BannedDeviceMark.where({
          hashKind: mark.kind,
          hashValue: mark.value,
          sourceUserId: mark.sourceUserId,
          reasonCode: mark.reason,
        })
          .where((row) => or(row.liftedAt.isNotNull(), row.expiresAt.isNotNull()))
          .updateAndCount({ liftedAt: null, expiresAt: mark.expiresAt ?? null });
      }
    });
  }

  /** The source account was unbanned: its marks stop refusing sign-ups. Returns how many were active. */
  async liftBySource(sourceUserId: string, now: Date): Promise<number> {
    const result = await this.prisma.orm.public.BannedDeviceMark.where({
      sourceUserId,
      liftedAt: null,
    }).updateAndCount({ liftedAt: now });
    return result;
  }

  /** Lifts only the ATTACK_BLOCK marks of one source account; a lifetime ban's marks stay. */
  async liftAttackMarks(sourceUserId: string, now: Date): Promise<number> {
    const result = await this.prisma.orm.public.BannedDeviceMark.where({
      sourceUserId,
      reasonCode: DeviceMarkReason.ATTACK_BLOCK,
      liftedAt: null,
    }).updateAndCount({ liftedAt: now });
    return result;
  }

  /**
   * Whether an attack-blocked device is behind a request that named no device: a device this account
   * used, or one last seen on this address. A join, so no list of marks is ever cut short.
   */
  async hasAttackBlockBehind(origin: DevicelessOrigin, now: Date): Promise<boolean> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      SELECT EXISTS (
        SELECT 1
        FROM "banned_device_marks" m
        JOIN "user_devices" d
          ON (m."hash_kind" = ${BannedDeviceHashKind.FINGERPRINT} AND d."fingerprint_hash" = m."hash_value")
          OR (m."hash_kind" = ${BannedDeviceHashKind.DEVICE_ID} AND d."device_id_hash" = m."hash_value")
        WHERE m."reason_code" = ${DeviceMarkReason.ATTACK_BLOCK}
          AND m."lifted_at" IS NULL
          AND (m."expires_at" IS NULL OR m."expires_at" > ${param(now, { codecId: 'pg/timestamp-date@1' })})
          AND (d."user_id" = ${param(origin.userId, { codecId: 'pg/text@1' })} OR d."last_ip" = ${param(origin.ip, { codecId: 'pg/text@1' })})
      ) AS "blocked"`
        .returnsRow({ blocked: 'pg/bool@1' })
        .build(),
    );
    return rows[0]?.blocked === true;
  }

  /**
   * Active, unexpired marks on either hash of this device, ignoring the ones the given account
   * itself caused.
   */
  async countActiveFor(device: HashedDevice, exceptSourceUserId?: string): Promise<number> {
    return unexpired(this.prisma.orm.public.BannedDeviceMark)
      .where({ liftedAt: null })
      .with(
        (marks) =>
          exceptSourceUserId !== undefined &&
          marks.where((mark) => mark.sourceUserId.neq(exceptSourceUserId)),
      )
      .where((mark) =>
        or(
          and(
            mark.hashKind.eq(BannedDeviceHashKind.FINGERPRINT),
            mark.hashValue.eq(device.fingerprintHash),
          ),
          and(
            mark.hashKind.eq(BannedDeviceHashKind.DEVICE_ID),
            mark.hashValue.eq(device.deviceIdHash),
          ),
        ),
      )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** Active, unexpired ATTACK_BLOCK marks on either hash of this device. */
  async countActiveAttackBlocks(device: HashedDevice): Promise<number> {
    return unexpired(this.prisma.orm.public.BannedDeviceMark)
      .where({ liftedAt: null, reasonCode: DeviceMarkReason.ATTACK_BLOCK })
      .where((mark) =>
        or(
          and(
            mark.hashKind.eq(BannedDeviceHashKind.FINGERPRINT),
            mark.hashValue.eq(device.fingerprintHash),
          ),
          and(
            mark.hashKind.eq(BannedDeviceHashKind.DEVICE_ID),
            mark.hashValue.eq(device.deviceIdHash),
          ),
        ),
      )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }
}
