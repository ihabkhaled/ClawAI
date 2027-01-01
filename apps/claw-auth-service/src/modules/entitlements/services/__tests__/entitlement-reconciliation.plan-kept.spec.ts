import { vi } from 'vitest';
import { SubscriptionStatus } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import { createLoadedSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { PaymentEntitlementClient } from '../../clients/payment-entitlement.client';
import { type EntitlementInboxRepository } from '../../repositories/entitlement-inbox.repository';
import { EntitlementApplierService } from '../entitlement-applier.service';
import { EntitlementReconciliationService } from '../entitlement-reconciliation.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  httpRequest: vi.fn(),
}));
vi.mock('../../../../app/config/app.config');

// Real client, reconciliation and applier: only payment-service's answer and the database rows are made up.
const NOW = '2026-07-26T12:00:00.000Z';
const LATER = '2026-08-26T12:00:00.000Z';

const held = (grantType: string, sourceSubscriptionId: string | null = null) => ({
  id: 'a0',
  planId: 'plan-9',
  grantType,
  sourceSubscriptionId,
  planPriceVersionId: null,
  startsAt: new Date(0),
});

const boughtUntil = (grantType: string, entitlementValidUntil: string | null) => ({
  ...held(grantType, 'sub-1'),
  entitlementValidUntil: entitlementValidUntil === null ? null : new Date(entitlementValidUntil),
});

const answer = (
  subscriptionId: string | null,
  status: SubscriptionStatus | null,
  paid = false,
) => ({
  userId: 'user-1',
  subscriptionId,
  hasPaidEntitlement: paid,
  planId: paid ? 'plan-1' : null,
  planSlug: paid ? 'pro' : 'free',
  planPriceVersionId: paid ? 'price-1' : null,
  subscriptionStatus: status,
  effectiveAt: NOW,
  entitlementValidUntil: paid ? LATER : NOW,
});

async function reconcile(current: unknown, response: unknown) {
  const tx = {
    planPriceVersion: {
      findUnique: vi.fn().mockResolvedValue({ planId: 'plan-1', billingInterval: 'MONTHLY' }),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    userPlanAssignment: {
      findFirst: vi.fn().mockResolvedValue(current),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({ id: 'a1' }),
    },
    planTrialRedemption: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn() },
    user: { update: vi.fn().mockResolvedValue({}) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  const prisma = prismaDouble({
    plan: { findUnique: vi.fn().mockResolvedValue({ id: 'free', trialDurationDays: 30 }) },
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  });
  const repository = {
    claim: vi.fn().mockResolvedValue(true),
    markProcessed: vi.fn(),
    markFailed: vi.fn(),
  };
  vi.mocked(AppConfig.get).mockReturnValue({
    PAYMENT_SERVICE_URL: 'http://payment-service:4018',
    INTER_SERVICE_AUTH_TOKEN: 'service-token-with-at-least-32-characters',
  } as ReturnType<typeof AppConfig.get>);
  vi.mocked(httpRequest).mockImplementation(async () => {
    if (response instanceof Error) {
      throw response;
    }
    return typeof response === 'number'
      ? { ok: false, status: response, data: null }
      : { ok: true, status: 200, data: response };
  });
  const service = new EntitlementReconciliationService(
    repository as unknown as EntitlementInboxRepository,
    new PaymentEntitlementClient(await createLoadedSettingsReader()),
    new EntitlementApplierService(prisma, {} as never),
  );
  const outcome = await service
    .handle({
      eventId: 'event-1',
      schemaVersion: 1,
      producer: 'claw-payment-service',
      causationId: null,
      correlationId: 'correlation-1',
      occurredAt: NOW,
      userId: 'user-1',
      subscriptionId: null,
      reasonCode: 'ENTITLEMENT_DRIFT',
    })
    .catch(() => 'FAILED');
  return { outcome, written: tx.userPlanAssignment.create.mock.calls[0]?.[0].data, tx, repository };
}

describe('what a reconciliation may do to the plan a user holds', () => {
  it.each([
    ['an admin grant, no payment record', held('ADMIN_GRANT'), answer(null, null)],
    [
      'an admin grant given after an ended subscription',
      held('ADMIN_GRANT'),
      answer('sub-old', SubscriptionStatus.EXPIRED),
    ],
    ['a promotional plan', held('PROMOTIONAL'), answer(null, null)],
    ['a trial', held('FREE_DEFAULT'), answer(null, null)],
    ['a paid plan, no payment record', held('PAID_SUBSCRIPTION', 'sub-1'), answer(null, null)],
    [
      'a paid plan while another subscription is the ended one',
      held('PAID_SUBSCRIPTION', 'sub-1'),
      answer('sub-2', SubscriptionStatus.EXPIRED),
    ],
  ])('leaves %s alone', async (_name, current, response) => {
    const { outcome, written, tx } = await reconcile(current, response);

    expect(written).toBeUndefined();
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(outcome).toBe('SKIPPED_STALE');
  });

  it('ends a bought plan whose time has run out, when a newer subscription row is the unpaid one', async () => {
    const { written, outcome } = await reconcile(
      boughtUntil('PAID_SUBSCRIPTION', '2026-07-01T00:00:00.000Z'),
      answer('sub-2', SubscriptionStatus.EXPIRED),
    );

    expect(outcome).toBe('APPLIED');
    expect(written).toMatchObject({ planId: 'free', grantType: 'FREE_DEFAULT' });
  });

  it.each([
    ['still has time', 'PAID_SUBSCRIPTION', LATER, answer('sub-2', SubscriptionStatus.EXPIRED)],
    ['has no end date', 'PAID_SUBSCRIPTION', null, answer('sub-2', SubscriptionStatus.EXPIRED)],
    [
      'is an admin grant',
      'ADMIN_GRANT',
      '2026-07-01T00:00:00.000Z',
      answer('sub-2', SubscriptionStatus.EXPIRED),
    ],
    [
      'is a promotion',
      'PROMOTIONAL',
      '2026-07-01T00:00:00.000Z',
      answer('sub-2', SubscriptionStatus.EXPIRED),
    ],
    ['has no payment record', 'PAID_SUBSCRIPTION', '2026-07-01T00:00:00.000Z', answer(null, null)],
  ])(
    'leaves a plan that %s alone under another subscription',
    async (_name, type, until, reply) => {
      const { written } = await reconcile(boughtUntil(type, until), reply);

      expect(written).toBeUndefined();
    },
  );

  it.each([SubscriptionStatus.EXPIRED, SubscriptionStatus.CANCELLED])(
    'ends the plan its own %s subscription bought',
    async (status) => {
      const { written } = await reconcile(
        held('PAID_SUBSCRIPTION', 'sub-1'),
        answer('sub-1', status),
      );

      expect(written).toMatchObject({ planId: 'free', grantType: 'FREE_DEFAULT' });
    },
  );

  it.each([SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE])(
    'keeps a %s subscription on its paid plan',
    async (status) => {
      const { written } = await reconcile(
        held('PAID_SUBSCRIPTION', 'sub-1'),
        answer('sub-1', status, true),
      );

      expect(written).toMatchObject({ planId: 'plan-1', grantType: 'PAID_SUBSCRIPTION' });
    },
  );

  it.each([
    ['is down', new Error('connect ECONNREFUSED')],
    ['answers 404', 404],
    ['answers 503', 503],
    ['answers nonsense', { hasPaidEntitlement: false }],
  ])('changes nothing when payment-service %s', async (_name, response) => {
    const { outcome, written, repository } = await reconcile(held('ADMIN_GRANT'), response);

    expect(outcome).toBe('FAILED');
    expect(written).toBeUndefined();
    expect(repository.markFailed).toHaveBeenCalledTimes(1);
    expect(repository.markProcessed).not.toHaveBeenCalled();
  });
});
