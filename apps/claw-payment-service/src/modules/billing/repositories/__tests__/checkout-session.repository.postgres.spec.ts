import { BillingGateway, CheckoutSessionStatus } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type CheckoutSession,
  type CheckoutSessionCreateInput,
  CheckoutSessionPurpose,
} from '../../../../generated/prisma';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { CHECKOUT_CAPTURING_STATUS } from '../../../checkout/constants/checkout.constants';
import { CheckoutSessionRepository } from '../checkout-session.repository';

describe.skipIf(!specDatabaseUrl)('CheckoutSessionRepository on PostgreSQL', () => {
  let close: () => Promise<void>;
  let repository: CheckoutSessionRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    close = database.close;
    repository = new CheckoutSessionRepository(database.prisma);
  });

  afterAll(async () => close());

  const start = (overrides: Partial<CheckoutSessionCreateInput> = {}): Promise<CheckoutSession> =>
    repository.create({
      userId: uid('user'),
      purpose: CheckoutSessionPurpose.NEW_SUBSCRIPTION,
      status: CheckoutSessionStatus.CREATED,
      gateway: BillingGateway.PAYPAL,
      planId: 'plan-pro',
      planSlug: 'pro',
      planPriceVersionId: 'ppv-1',
      billingInterval: 'MONTHLY',
      baseAmountMinor: 1999,
      baseCurrency: 'USD',
      chargeAmountMinor: 1999,
      chargeCurrency: 'USD',
      fxFinalRateScaled: 50_000_000_000n,
      idempotencyKey: uid('idem'),
      stateNonce: 'nonce',
      expiresAt: new Date(Date.now() + 3_600_000),
      ...overrides,
    });

  it('stores a session and finds it by id, idempotency key and provider order', async () => {
    const order = uid('order');
    const session = await start({ providerOrderId: order });

    expect((await repository.findById(session.id))?.fxFinalRateScaled).toBe(50_000_000_000n);
    expect((await repository.findByProviderOrderId(BillingGateway.PAYPAL, order))?.id).toBe(
      session.id,
    );
    expect(await repository.findByProviderOrderId(BillingGateway.PAYMOB, order)).toBeNull();
    expect(
      (await repository.findByIdempotencyKey(session.userId, session.idempotencyKey))?.id,
    ).toBe(session.id);
    expect(await repository.findByIdempotencyKey(uid('user'), session.idempotencyKey)).toBeNull();
    await expect(
      start({ userId: session.userId, idempotencyKey: session.idempotencyKey }),
    ).rejects.toThrow('duplicate key');
  });

  it('walks a session forward and lets one capture claim it', async () => {
    const { id, userId } = await start();
    const order = uid('order');
    await repository.attachProviderOrder(id, order, 'https://pay.example/x');
    expect(await repository.findById(id)).toMatchObject({
      status: CheckoutSessionStatus.AWAITING_PAYMENT,
      hostedCheckoutUrl: 'https://pay.example/x',
    });

    expect(await repository.claimForCapture(uid('other'), id, order)).toBe(false);
    expect(await repository.claimForCapture(userId, id, order)).toBe(true);
    expect(await repository.claimForCapture(userId, id, order)).toBe(false);
    expect((await repository.findById(id))?.status).toBe(CHECKOUT_CAPTURING_STATUS);

    await repository.markStatus(id, CheckoutSessionStatus.VERIFIED);
    await repository.markVerified(id, order);
    const done = await repository.findById(id);
    expect(done).toMatchObject({ status: CheckoutSessionStatus.COMPLETED });
    expect(done?.verifiedAt).toBeInstanceOf(Date);
  });

  it('never takes a session out of COMPLETED', async () => {
    const { id } = await start();
    await repository.markPaymentMethodSetupCompleted(id);
    await repository.markStatus(id, CheckoutSessionStatus.FAILED);
    await repository.markFailed(id, 'LATE');
    await repository.attachProviderOrder(id, uid('order'), null);
    await repository.markVerified(id, uid('order'));

    expect(await repository.findById(id)).toMatchObject({
      status: CheckoutSessionStatus.COMPLETED,
      failureCode: null,
      providerOrderId: null,
    });
  });

  it('lists only expired sessions worth asking the gateway about, least recently touched first', async () => {
    const old = { expiresAt: new Date('1975-01-01T00:00:00.000Z') };
    const at = (day: number): Date => new Date(Date.UTC(1975, 0, day));
    const first = await start({ ...old, updatedAt: at(1) });
    const second = await start({ ...old, updatedAt: at(2) });
    const unverified = await start({ ...old, updatedAt: at(3) });
    await repository.markFailed(unverified.id, 'PAYMENT_NOT_VERIFIED');
    const refused = await start(old);
    await repository.markFailed(refused.id, 'DECLINED');
    const setup = await start({
      ...old,
      purpose: CheckoutSessionPurpose.PAYMENT_METHOD_SETUP,
      planId: null,
      planSlug: null,
      planPriceVersionId: null,
      billingInterval: null,
      fxFinalRateScaled: null,
      paymentMethodConsentedAt: new Date(),
    });
    const paid = await start(old);
    await repository.markPaymentMethodSetupCompleted(paid.id);

    const nowMs = Date.UTC(1976, 0, 1);
    const ids = (await repository.listExpiredPending(nowMs, 100)).map((row) => row.id);
    expect(ids).toEqual([first.id, second.id, unverified.id]);
    expect(ids).not.toContain(setup.id);
    expect(await repository.countExpiredPending(nowMs)).toBe(3);

    await repository.touch(first.id);
    const touched = (await repository.listExpiredPending(nowMs, 100)).map((row) => row.id);
    expect(touched.at(-1)).toBe(first.id);
  });
});
