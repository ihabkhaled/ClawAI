import { Inject, Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma';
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
    return this.prisma.installationKey.findFirst({ where: { id: keyId, userId } });
  }

  async listOwned(userId: string): Promise<IncidentKeyRow[]> {
    return this.prisma.installationKey.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: INCIDENT_PAGE_MAX,
    });
  }

  /** When the account registered its first key, revoked ones included. */
  async firstKeyCreatedAt(userId: string): Promise<Date | null> {
    const first = await this.prisma.installationKey.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    });
    return first?.createdAt ?? null;
  }

  register(input: IncidentKeyRegistration): Promise<IncidentKeyWriteResult> {
    const { userId, installationId, publicKey, maxActiveKeys } = input;
    return this.writeKey(userId, async (transaction) => {
      const active = await transaction.installationKey.count({
        where: { userId, status: InstallationKeyStatus.ACTIVE },
      });
      if (active >= maxActiveKeys) return { outcome: IncidentKeyWriteOutcome.LIMIT_REACHED };
      const key = await transaction.installationKey.create({
        data: { userId, installationId, publicKey },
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
      const old = await transaction.installationKey.findFirst({
        where: { id: keyId, userId, status: InstallationKeyStatus.ACTIVE },
      });
      if (old === null) return { outcome: IncidentKeyWriteOutcome.NOT_ACTIVE };
      await transaction.installationKey.update({
        where: { id: old.id },
        data: { status: InstallationKeyStatus.ROTATED, graceEndsAt },
      });
      const key = await transaction.installationKey.create({
        data: {
          userId,
          installationId: old.installationId,
          publicKey: newPublicKey,
          rotatedFromId: old.id,
        },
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
    return this.prisma.$transaction(async (transaction) => {
      await this.lockAccount(transaction, userId);
      const key = await transaction.installationKey.findFirst({ where: { id: keyId, userId } });
      if (key === null) return false;
      if (key.status === InstallationKeyStatus.REVOKED) return true;
      await transaction.installationKey.updateMany({
        where: {
          userId,
          installationId: key.installationId,
          status: { in: REVOCABLE_KEY_STATUSES },
          OR: [{ id: key.id }, { status: InstallationKeyStatus.ROTATED }],
        },
        data: {
          status: InstallationKeyStatus.REVOKED,
          revokedAt: new Date(),
          graceEndsAt: null,
        },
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
    const { count } = await this.prisma.installationKey.deleteMany({ where: { userId } });
    return count;
  }

  private async writeKey(
    userId: string,
    write: (transaction: Prisma.TransactionClient) => Promise<IncidentKeyWriteResult>,
  ): Promise<IncidentKeyWriteResult> {
    return conflictOnUniqueViolation(() =>
      this.prisma.$transaction(async (transaction) => {
        await this.lockAccount(transaction, userId);
        return write(transaction);
      }),
    );
  }

  /** One key change per account at a time, so two registrations cannot both read "4 active" and make 6. */
  private async lockAccount(transaction: Prisma.TransactionClient, userId: string): Promise<void> {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
  }
}
