import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SubscriptionRenewalClient } from '../clients/subscription-renewal.client';

const request = vi.fn();

vi.mock('@claw/shared-utilities', () => ({
  httpRequest: (options: unknown) => request(options),
}));
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ PAYMENT_SERVICE_URL: 'http://payment.test' }) },
}));
vi.mock('../../../common/utilities', () => ({ buildInterServiceAuthHeader: () => 'Service t' }));

const client = new SubscriptionRenewalClient({ get: () => 1000 } as never);
const answer = {
  subscriptionId: 'sub-1',
  userId: 'u-1',
  status: 'ACTIVE',
  cancelAtPeriodEnd: false,
  gatewayRenews: false,
  billingInterval: 'YEARLY',
  currentPeriodEnd: '2027-01-20T00:00:00.000Z',
  planSlug: 'pro',
};
const reply = (data: unknown, ok = true): void => {
  request.mockResolvedValue({ ok, status: ok ? 200 : 500, data });
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('asking payment-service whether a subscription will go on', () => {
  it('returns the paid term of a running subscription that was not cancelled', async () => {
    reply(answer);

    expect(await client.findTerm('sub-1', 'u-1')).toEqual({
      interval: 'YEARLY',
      endsAt: new Date('2027-01-20T00:00:00.000Z'),
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://payment.test/api/v1/internal/payments/subscriptions/sub-1/status',
        headers: { Authorization: 'Service t' },
      }),
    );
  });

  it.each([
    ['cancelled at the period end', { ...answer, cancelAtPeriodEnd: true }],
    ['already ended', { ...answer, status: 'CANCELLED' }],
    ['one the gateway still collects for', { ...answer, gatewayRenews: true }],
    ['another user', { ...answer, userId: 'u-2' }],
    ['another subscription', { ...answer, subscriptionId: 'sub-2' }],
  ])('says nothing for %s', async (_name, data) => {
    reply(data);

    expect(await client.findTerm('sub-1', 'u-1')).toBeNull();
  });

  it.each([
    ['an older payment-service without the field', { ...answer, cancelAtPeriodEnd: undefined }],
    ['an answer without the paid end', { ...answer, currentPeriodEnd: undefined }],
  ])('counts %s as unanswered', async (_name, data) => {
    reply(data);

    await expect(client.findTerm('sub-1', 'u-1')).rejects.toThrow('unusable answer');
  });

  it('says nothing when payment-service fails or cannot be reached', async () => {
    reply(answer, false);
    await expect(client.findTerm('sub-1', 'u-1')).rejects.toThrow('unusable answer');

    request.mockRejectedValue(new Error('down'));
    await expect(client.findTerm('sub-1', 'u-1')).rejects.toThrow('down');
  });
});
