import { vi } from 'vitest';

import { WebhookDeliveryRepository } from '../webhook-delivery.repository';

describe('WebhookDeliveryRepository.list', () => {
  it('lists deliveries without their raw request bodies', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new WebhookDeliveryRepository({ webhookDelivery: { findMany } } as never);

    await repository.list({ limit: 100 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 100, omit: { rawPayload: true } }),
    );
  });
});
