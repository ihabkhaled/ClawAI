import { Injectable } from '@nestjs/common';
import { type Prisma } from '../../../generated/prisma';

/**
 * What auth-service keeps and what it wipes when an account is deleted (ADR-293).
 *
 * Runs inside the same transaction as the user delete, so a half-erased account cannot exist.
 * Rows the database cascades from `users` (sessions, devices, abuse signals, plan assignments,
 * trials, notifications, push subscriptions, tokens, email changes, thread budgets) are already
 * gone with the user. This covers the tables that carry a user id with NO foreign key.
 *
 * Wiped: usage counters and bookkeeping nobody needs without the person.
 * Kept without the person (the id becomes one random placeholder per account): the credit wallet and
 * its append-only ledger, settled usage records (the money trail), unbilled-thinking cost rows,
 * session-administration audit rows and the banned-device marks of an abusive account.
 */
@Injectable()
export class UserErasureRepository {
  async erase(
    transaction: Prisma.TransactionClient,
    userId: string,
    placeholder: string,
    erasedAt: Date,
  ): Promise<void> {
    await transaction.tokenUsageLedger.deleteMany({ where: { userId } });
    await transaction.tokenCallCharge.deleteMany({ where: { userId } });
    await transaction.featureUsageRecord.deleteMany({ where: { userId } });
    await transaction.entitlementInboxEvent.deleteMany({ where: { userId } });
    await transaction.creditFreeAllowanceUsage.deleteMany({ where: { userId } });
    await transaction.planRetirementMigration.deleteMany({ where: { userId } });
    await transaction.priceChangeNotice.deleteMany({ where: { userId } });

    await transaction.weightedUsageRecord.updateMany({
      where: { userId },
      data: { userId: placeholder },
    });
    await transaction.unbilledThinkingRecord.updateMany({
      where: { userId },
      data: { userId: placeholder },
    });
    await transaction.userCreditWallet.updateMany({
      where: { userId },
      data: { userId: placeholder },
    });
    await transaction.creditLedgerEntry.updateMany({
      where: { userId },
      data: { userId: placeholder },
    });
    await transaction.creditLedgerEntry.updateMany({
      where: { actorUserId: userId },
      data: { actorUserId: placeholder },
    });
    await transaction.sessionAdminAudit.updateMany({
      where: { actorUserId: userId },
      data: { actorUserId: placeholder },
    });
    await transaction.sessionAdminAudit.updateMany({
      where: { targetUserId: userId },
      data: { targetUserId: placeholder },
    });
    await transaction.bannedDeviceMark.updateMany({
      where: { sourceUserId: userId },
      data: { sourceUserId: placeholder },
    });

    // Rows of OTHER people that name this account as the administrator who acted.
    await transaction.user.updateMany({
      where: { bannedByUserId: userId },
      data: { bannedByUserId: null },
    });
    await transaction.session.updateMany({
      where: { terminatedByUserId: userId },
      data: { terminatedByUserId: null },
    });
    await transaction.abuseSuspension.updateMany({
      where: { liftedByUserId: userId },
      data: { liftedByUserId: null },
    });
    await transaction.userPlanAssignment.updateMany({
      where: { assignedByUserId: userId },
      data: { assignedByUserId: null },
    });
    await transaction.deviceAuthorizationGrant.updateMany({
      where: { approvedByUserId: userId },
      data: { approvedByUserId: null },
    });
    await transaction.deploymentCredential.updateMany({
      where: { updatedByUserId: userId },
      data: { updatedByUserId: null },
    });
    // Not null: a price a person published must stay one (the price change email requires it).
    await transaction.planPriceVersion.updateMany({
      where: { createdByUserId: userId },
      data: { createdByUserId: placeholder },
    });
    await transaction.creditPackageVersion.updateMany({
      where: { createdByUserId: userId },
      data: { createdByUserId: null },
    });
    // An access token minted by this administrator dies with the account.
    await transaction.opsAccessToken.updateMany({
      where: { createdByUserId: userId, revokedAt: null },
      data: { revokedAt: erasedAt },
    });
    await transaction.opsAccessToken.updateMany({
      where: { createdByUserId: userId },
      data: { createdByUserId: placeholder },
    });
  }
}
