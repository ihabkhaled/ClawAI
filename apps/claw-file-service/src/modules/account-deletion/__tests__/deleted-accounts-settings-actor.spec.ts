// An erased admin keeps no account id in the settings registry (ADR-266, ADR-293): the rows stay, the actor goes.

import { vi } from 'vitest';
import { DeletedAccountsRepository } from '../repositories/deleted-accounts.repository';

const build = () => {
  const prisma = {
    tunableSettingHistory: { updateMany: vi.fn(async () => ({ count: 2 })) },
    tunableSetting: { updateMany: vi.fn(async () => ({ count: 1 })) },
  };
  return { prisma, repository: new DeletedAccountsRepository(prisma as never) };
};

describe('DeletedAccountsRepository.anonymiseSettingsActor', () => {
  it('nulls the actor of that account only, in the history and on the settings rows', async () => {
    const { prisma, repository } = build();

    await repository.anonymiseSettingsActor('user-gone');

    expect(prisma.tunableSettingHistory.updateMany).toHaveBeenCalledWith({
      where: { actorUserId: 'user-gone' },
      data: { actorUserId: null },
    });
    expect(prisma.tunableSetting.updateMany).toHaveBeenCalledWith({
      where: { updatedByUserId: 'user-gone' },
      data: { updatedByUserId: null },
    });
  });

  it('never touches a table for an empty user id', async () => {
    const { prisma, repository } = build();

    await repository.anonymiseSettingsActor('');

    expect(prisma.tunableSettingHistory.updateMany).not.toHaveBeenCalled();
    expect(prisma.tunableSetting.updateMany).not.toHaveBeenCalled();
  });
});
