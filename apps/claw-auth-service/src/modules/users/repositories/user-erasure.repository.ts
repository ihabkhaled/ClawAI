import { Injectable } from '@nestjs/common';
import { type PrismaSession } from '../../../generated/prisma/client';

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
    transaction: PrismaSession,
    userId: string,
    placeholder: string,
    erasedAt: Date,
  ): Promise<void> {
    await transaction.orm.public.TokenUsageLedger.where({ userId }).deleteAndCount();
    await transaction.orm.public.TokenCallCharge.where({ userId }).deleteAndCount();
    await transaction.orm.public.FeatureUsageRecord.where({ userId }).deleteAndCount();
    await transaction.orm.public.EntitlementInboxEvent.where({ userId }).deleteAndCount();
    await transaction.orm.public.CreditFreeAllowanceUsage.where({ userId }).deleteAndCount();
    await transaction.orm.public.PlanRetirementMigration.where({ userId }).deleteAndCount();
    await transaction.orm.public.PriceChangeNotice.where({ userId }).deleteAndCount();

    await transaction.orm.public.WeightedUsageRecord.where({ userId }).updateAndCount({
      userId: placeholder,
    });
    await transaction.orm.public.UnbilledThinkingRecord.where({ userId }).updateAndCount({
      userId: placeholder,
    });
    await transaction.orm.public.UserCreditWallet.where({ userId }).updateAndCount({
      userId: placeholder,
    });
    await transaction.orm.public.CreditLedgerEntry.where({ userId }).updateAndCount({
      userId: placeholder,
    });
    await transaction.orm.public.CreditLedgerEntry.where({ actorUserId: userId }).updateAndCount({
      actorUserId: placeholder,
    });
    await transaction.orm.public.SessionAdminAudit.where({ actorUserId: userId }).updateAndCount({
      actorUserId: placeholder,
    });
    await transaction.orm.public.SessionAdminAudit.where({ targetUserId: userId }).updateAndCount({
      targetUserId: placeholder,
    });
    await transaction.orm.public.BannedDeviceMark.where({ sourceUserId: userId }).updateAndCount({
      sourceUserId: placeholder,
    });

    // Rows of OTHER people that name this account as the administrator who acted.
    await transaction.orm.public.User.where({ bannedByUserId: userId }).updateAndCount({
      bannedByUserId: null,
    });
    await transaction.orm.public.Session.where({ terminatedByUserId: userId }).updateAndCount({
      terminatedByUserId: null,
    });
    await transaction.orm.public.AbuseSuspension.where({ liftedByUserId: userId }).updateAndCount({
      liftedByUserId: null,
    });
    await transaction.orm.public.UserPlanAssignment.where({
      assignedByUserId: userId,
    }).updateAndCount({ assignedByUserId: null });
    await transaction.orm.public.DeviceAuthorizationGrant.where({
      approvedByUserId: userId,
    }).updateAndCount({ approvedByUserId: null });
    await transaction.orm.public.DeploymentCredential.where({
      updatedByUserId: userId,
    }).updateAndCount({ updatedByUserId: null });
    // Not null: a price a person published must stay one (the price change email requires it).
    await transaction.orm.public.PlanPriceVersion.where({ createdByUserId: userId }).updateAndCount(
      { createdByUserId: placeholder },
    );
    await transaction.orm.public.CreditPackageVersion.where({
      createdByUserId: userId,
    }).updateAndCount({ createdByUserId: null });
    // An access token minted by this administrator dies with the account.
    await transaction.orm.public.OpsAccessToken.where({
      createdByUserId: userId,
      revokedAt: null,
    }).updateAndCount({ revokedAt: erasedAt });
    await transaction.orm.public.OpsAccessToken.where({ createdByUserId: userId }).updateAndCount({
      createdByUserId: placeholder,
    });
  }
}
