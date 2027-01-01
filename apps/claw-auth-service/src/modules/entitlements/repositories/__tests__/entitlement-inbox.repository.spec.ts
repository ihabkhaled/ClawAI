import { vi } from 'vitest';
import { Test } from '@nestjs/testing';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { EntitlementInboxRepository } from '../entitlement-inbox.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('EntitlementInboxRepository', () => {
  const entitlementInboxEvent = {
    updateMany: vi.fn(),
  };
  let repository: EntitlementInboxRepository;

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        EntitlementInboxRepository,
        { provide: PrismaService, useValue: prismaDouble({ entitlementInboxEvent }) },
      ],
    }).compile();
    repository = module.get(EntitlementInboxRepository);
  });

  it('lets a redelivery reclaim an event that never finished', async () => {
    entitlementInboxEvent.updateMany.mockResolvedValue({ count: 1 });

    await expect(repository.reopenUnfinished('event-1')).resolves.toBe(true);
    expect(entitlementInboxEvent.updateMany).toHaveBeenCalledWith({
      where: { eventId: 'event-1', status: { in: ['FAILED', 'PENDING'] } },
      data: { status: 'PENDING' },
    });
  });
});
