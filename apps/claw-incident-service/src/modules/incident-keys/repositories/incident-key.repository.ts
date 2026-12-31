import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Inject, Injectable } from '@nestjs/common';

import type { PrismaSession } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { INCIDENT_PAGE_MAX } from '../../incidents/constants/incident-page.constants';
import { INCIDENT_AUDIT } from '../../incidents/constants/incident-tokens.constants';
import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import { InstallationKeyStatus } from '../../incidents/enums/incident-stored.enum';
import type { IncidentAuditPort } from '../../incidents/types/incident-ports.types';
import { REVOCABLE_KEY_STATUSES } from '../constants/incident-keys.constants';
import { IncidentKeyWriteOutcome } from '../enums/incident-key-write-outcome.enum';
import type {
  IncidentKeyRegistration,
  IncidentKeyRotation,
  IncidentKeyRow,
  IncidentKeyWriteResult,
} from '../types/incident-keys.types';
import { conflictOnUniqueViolation } from '../utilities/incident-key.utility';

/** Every read and write names the account, so another account's key is the same as no key. */
@Injectable()
export class IncidentKeyRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(INCIDENT_AUDIT) private readonly audit: IncidentAuditPort,
  ) {}

  async findOwned(keyId: string, userId: string): Promise<IncidentKeyRow | null> {
    return this.prisma.orm.public.InstallationKey.where({ id: keyId, userId }).first();
  }

  async listOwned(userId: string): Promise<IncidentKeyRow[]> {
    return this.prisma.orm.public.InstallationKey.where({ userId })
      .orderBy((key) => key.createdAt.desc())
      .limit(INCIDENT_PAGE_MAX)
      .all();
  }

  /** When the account registered its first key, revoked ones included. */
  async firstKeyCreatedAt(userId: string): Promise<Date | null> {
    const first = await this.prisma.orm.public.InstallationKey.where({ userId })
      .select('createdAt')
      .orderBy((key) => key.createdAt.asc())
      .first();
    return first?.createdAt ?? null;
  }

  register(input: IncidentKeyRegistration): Promise<IncidentKeyWriteResult> {
    const { userId, installationId, publicKey, maxActiveKeys } = input;
    return this.writeKey(userId, async (transaction) => {
      const active = (
        await transaction.orm.public.InstallationKey.where({
          userId,
          status: InstallationKeyStatus.ACTIVE,
        }).aggregate((agg) => ({ total: agg.count() }))
      ).total;
      if (active >= maxActiveKeys) return { outcome: IncidentKeyWriteOutcome.LIMIT_REACHED };
      const key = await transaction.orm.public.InstallationKey.create({
        userId,
        installationId,
        publicKey,
      });
      await this.audit.record(
        {
          actorId: userId,
          action: IncidentAuditAction.KEY_REGISTERED,
          target: key.id,
          after: InstallationKeyStatus.ACTIVE,
        },
        transaction,
      );
      return { outcome: IncidentKeyWriteOutcome.STORED, key };
    });
  }

  /** Ends the old key and stores the new one together: a refused new key leaves the old one ACTIVE. */
  rotate(input: IncidentKeyRotation): Promise<IncidentKeyWriteResult> {
    const { userId, keyId, newPublicKey, graceEndsAt } = input;
    return this.writeKey(userId, async (transaction) => {
      const old = await transaction.orm.public.InstallationKey.where({
        id: keyId,
        userId,
        status: InstallationKeyStatus.ACTIVE,
      }).first();
      if (old === null) return { outcome: IncidentKeyWriteOutcome.NOT_ACTIVE };
      requireRow(
        await transaction.orm.public.InstallationKey.where({ id: old.id }).updateFirst({
          status: InstallationKeyStatus.ROTATED,
          graceEndsAt,
        }),
        'InstallationKey',
      );
      const key = await transaction.orm.public.InstallationKey.create({
        userId,
        installationId: old.installationId,
        publicKey: newPublicKey,
        rotatedFromId: old.id,
      });
      await this.audit.record(
        {
          actorId: userId,
          action: IncidentAuditAction.KEY_ROTATED,
          target: old.id,
          before: InstallationKeyStatus.ACTIVE,
          after: `${InstallationKeyStatus.ROTATED} to ${key.id}`,
        },
        transaction,
      );
      return { outcome: IncidentKeyWriteOutcome.STORED, key };
    });
  }

  /**
   * Revokes the key and every older key of its installation still in a grace period, so nothing of that installation's
   * chain keeps signing. False when the account has no such key; a key already revoked is true and changes nothing.
   */
  revoke(keyId: string, userId: string): Promise<boolean> {
    return this.prisma.transaction(async (transaction) => {
      await this.lockAccount(transaction, userId);
      const key = await transaction.orm.public.InstallationKey.where({ id: keyId, userId }).first();
      if (key === null) return false;
      if (key.status === InstallationKeyStatus.REVOKED) return true;
      await transaction.orm.public.InstallationKey.where({
        userId,
        installationId: key.installationId,
      })
        .where((row) =>
          and(
            row.status.in(REVOCABLE_KEY_STATUSES),
            or(row.id.eq(key.id), row.status.eq(InstallationKeyStatus.ROTATED)),
          ),
        )
        .updateAndCount({
          status: InstallationKeyStatus.REVOKED,
          revokedAt: new Date(),
          graceEndsAt: null,
        });
      await this.audit.record(
        {
          actorId: userId,
          action: IncidentAuditAction.KEY_REVOKED,
          target: key.id,
          before: key.status,
          after: InstallationKeyStatus.REVOKED,
        },
        transaction,
      );
      return true;
    });
  }

  async deleteAllForUser(userId: string): Promise<number> {
    const count = await this.prisma.orm.public.InstallationKey.where({ userId }).deleteAndCount();
    return count;
  }

  private async writeKey(
    userId: string,
    write: (transaction: PrismaSession) => Promise<IncidentKeyWriteResult>,
  ): Promise<IncidentKeyWriteResult> {
    return conflictOnUniqueViolation(() =>
      this.prisma.transaction(async (transaction) => {
        await this.lockAccount(transaction, userId);
        return write(transaction);
      }),
    );
  }

  /** One key change per account at a time, so two registrations cannot both read "4 active" and make 6. */
  private async lockAccount(transaction: PrismaSession, userId: string): Promise<void> {
    await transaction.execute(
      transaction.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${userId}))`
        .affectedCount()
        .build(),
    );
  }
}
