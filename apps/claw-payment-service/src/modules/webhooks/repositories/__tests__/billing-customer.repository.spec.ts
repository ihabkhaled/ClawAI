import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BillingCustomerRepository } from '../billing-customer.repository';

describe('BillingCustomerRepository.ensureForUser', () => {
  const billingCustomer = { upsert: vi.fn(), findUnique: vi.fn() };
  const repository = new BillingCustomerRepository({ billingCustomer } as never);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('gives the loser of a first-purchase race the row the winner inserted', async () => {
    billingCustomer.upsert.mockRejectedValueOnce(new Error('Unique constraint failed'));
    billingCustomer.findUnique.mockResolvedValueOnce({ id: 'customer-winner' });

    await expect(repository.ensureForUser('user-1', 'PAYPAL')).resolves.toEqual({
      id: 'customer-winner',
    });
  });

  it('rethrows the original error when no row exists', async () => {
    billingCustomer.upsert.mockRejectedValueOnce(new Error('database down'));
    billingCustomer.findUnique.mockResolvedValueOnce(null);

    await expect(repository.ensureForUser('user-1', 'PAYPAL')).rejects.toThrow('database down');
  });
});
