import { vi } from 'vitest';

import { WebhookDeliveryRepository } from '../webhook-delivery.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('WebhookDeliveryRepository.list', () => {
  it('lists deliveries without their raw request bodies', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new WebhookDeliveryRepository(
      prismaDouble({ webhookDelivery: { findMany } }),
    );

    await repository.list({ limit: 100 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 100, select: expect.objectContaining({ bodyBytes: true }) }),
    );
    expect(findMany.mock.calls[0]?.[0].select).not.toHaveProperty('rawPayload');
  });
});
