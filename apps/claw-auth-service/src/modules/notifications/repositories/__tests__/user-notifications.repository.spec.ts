import { describe, expect, it, vi } from 'vitest';

import { UserRole, UserStatus } from '../../../../generated/prisma';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { UserNotificationsRepository } from '../user-notifications.repository';

describe('UserNotificationsRepository.findActiveAdminIds', () => {
  it('asks for active administrators only and returns just their ids', async () => {
    const findMany = vi.fn().mockResolvedValue([{ id: 'a1' }, { id: 'a2' }]);
    const repository = new UserNotificationsRepository(prismaDouble({ user: { findMany } }));

    await expect(repository.findActiveAdminIds()).resolves.toEqual(['a1', 'a2']);
    expect(findMany).toHaveBeenCalledWith({
      where: { role: UserRole.ADMIN, status: UserStatus.ACTIVE },
      select: { id: true },
    });
  });

  it('returns an empty list when there is no active administrator', async () => {
    const repository = new UserNotificationsRepository(
      prismaDouble({ user: { findMany: vi.fn().mockResolvedValue([]) } }),
    );
    await expect(repository.findActiveAdminIds()).resolves.toEqual([]);
  });
});
