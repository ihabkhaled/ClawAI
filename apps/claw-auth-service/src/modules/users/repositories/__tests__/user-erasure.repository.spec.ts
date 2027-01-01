import { describe, expect, it, vi } from 'vitest';
import { UserErasureRepository } from '../user-erasure.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const PLACEHOLDER = 'deleted:11111111-1111-4111-8111-111111111111';
const ERASED_AT = new Date('2026-12-12T10:00:00.000Z');

function fakeTransaction() {
  const model = () => ({
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  });
  return {
    tokenUsageLedger: model(),
    tokenCallCharge: model(),
    featureUsageRecord: model(),
    entitlementInboxEvent: model(),
    creditFreeAllowanceUsage: model(),
    planRetirementMigration: model(),
    priceChangeNotice: model(),
    weightedUsageRecord: model(),
    unbilledThinkingRecord: model(),
    userCreditWallet: model(),
    creditLedgerEntry: model(),
    sessionAdminAudit: model(),
    bannedDeviceMark: model(),
    user: model(),
    session: model(),
    abuseSuspension: model(),
    userPlanAssignment: model(),
    deviceAuthorizationGrant: model(),
    deploymentCredential: model(),
    planPriceVersion: model(),
    creditPackageVersion: model(),
    opsAccessToken: model(),
  };
}

describe('UserErasureRepository', () => {
  it('wipes the counters and bookkeeping of that user id only', async () => {
    const tx = fakeTransaction();
    await new UserErasureRepository().erase(prismaDouble(tx), 'user-1', PLACEHOLDER, ERASED_AT);

    for (const table of [
      tx.tokenUsageLedger,
      tx.tokenCallCharge,
      tx.featureUsageRecord,
      tx.entitlementInboxEvent,
      tx.creditFreeAllowanceUsage,
      tx.planRetirementMigration,
      tx.priceChangeNotice,
    ]) {
      expect(table.deleteMany).toHaveBeenCalledTimes(1);
      expect(table.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    }
  });

  it('keeps the money trail and the audit rows but replaces the user id', async () => {
    const tx = fakeTransaction();
    await new UserErasureRepository().erase(prismaDouble(tx), 'user-1', PLACEHOLDER, ERASED_AT);

    for (const table of [
      tx.weightedUsageRecord,
      tx.unbilledThinkingRecord,
      tx.userCreditWallet,
      tx.creditLedgerEntry,
    ]) {
      expect(table.deleteMany).not.toHaveBeenCalled();
      expect(table.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: { userId: PLACEHOLDER },
      });
    }
    expect(tx.creditLedgerEntry.updateMany).toHaveBeenCalledWith({
      where: { actorUserId: 'user-1' },
      data: { actorUserId: PLACEHOLDER },
    });
    expect(tx.sessionAdminAudit.updateMany).toHaveBeenCalledWith({
      where: { actorUserId: 'user-1' },
      data: { actorUserId: PLACEHOLDER },
    });
    expect(tx.sessionAdminAudit.updateMany).toHaveBeenCalledWith({
      where: { targetUserId: 'user-1' },
      data: { targetUserId: PLACEHOLDER },
    });
    expect(tx.bannedDeviceMark.updateMany).toHaveBeenCalledWith({
      where: { sourceUserId: 'user-1' },
      data: { sourceUserId: PLACEHOLDER },
    });
  });

  it('detaches the account from other people rows and revokes the access tokens it minted', async () => {
    const tx = fakeTransaction();
    await new UserErasureRepository().erase(prismaDouble(tx), 'user-1', PLACEHOLDER, ERASED_AT);

    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { bannedByUserId: 'user-1' },
      data: { bannedByUserId: null },
    });
    expect(tx.session.updateMany).toHaveBeenCalledWith({
      where: { terminatedByUserId: 'user-1' },
      data: { terminatedByUserId: null },
    });
    expect(tx.opsAccessToken.updateMany).toHaveBeenCalledWith({
      where: { createdByUserId: 'user-1', revokedAt: null },
      data: { revokedAt: ERASED_AT },
    });
    expect(tx.opsAccessToken.updateMany).toHaveBeenCalledWith({
      where: { createdByUserId: 'user-1' },
      data: { createdByUserId: PLACEHOLDER },
    });
  });

  it('keeps a published price marked as published by a person', async () => {
    const tx = fakeTransaction();
    await new UserErasureRepository().erase(prismaDouble(tx), 'user-1', PLACEHOLDER, ERASED_AT);

    expect(tx.planPriceVersion.updateMany).toHaveBeenCalledWith({
      where: { createdByUserId: 'user-1' },
      data: { createdByUserId: PLACEHOLDER },
    });
  });

  it('never writes a where clause that could match anybody else', async () => {
    const tx = fakeTransaction();
    await new UserErasureRepository().erase(prismaDouble(tx), 'user-1', PLACEHOLDER, ERASED_AT);

    const wheres = Object.values(tx).flatMap((table) =>
      [...table.deleteMany.mock.calls, ...table.updateMany.mock.calls].map(
        (call) => call[0].where as Record<string, unknown>,
      ),
    );
    expect(wheres.length).toBeGreaterThan(20);
    for (const where of wheres) {
      expect(Object.values(where)).toContain('user-1');
    }
  });

  it('lets a database failure through so the whole transaction rolls back', async () => {
    const tx = fakeTransaction();
    tx.creditLedgerEntry.updateMany.mockRejectedValueOnce(new Error('db down'));

    await expect(
      new UserErasureRepository().erase(prismaDouble(tx), 'user-1', PLACEHOLDER, ERASED_AT),
    ).rejects.toThrow('db down');
  });
});
