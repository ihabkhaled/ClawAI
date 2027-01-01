import {
  BillingGateway,
  EventPattern,
  PaymentTransactionStatus,
  PaymentTransactionType,
} from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createLoadedSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';

import { RefundStatus } from '../../../../generated/prisma';
import {
  chargeRow,
  refundRow,
  subscriptionRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  AUTOMATIC_REFUND_ACTOR,
  AUTOMATIC_REFUND_EXHAUSTED_CODE,
  HAND_CALL_FAILED_CODE,
  REFUND_ANSWER_UNKNOWN_CODE,
  REFUND_IN_FLIGHT_CODE,
  REFUND_NOT_PAID_CODE,
} from '../../constants/payment-compensation.constants';
import { AutomaticAttemptOutcome } from '../../enums/automatic-attempt-outcome.enum';
import { AutomaticRefundState } from '../../enums/automatic-refund-state.enum';
import { type AutomaticCompensationInput, type ReserveRefundInput } from '../../types/refund.types';
import { RefundRepository } from '../refund.repository';

const HOUR_MS = 3_600_000;

describe.skipIf(!specDatabaseUrl)('RefundRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: RefundRepository;

  beforeAll(async () => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new RefundRepository(prisma, await createLoadedSettingsReader());
  });

  afterAll(async () => close());

  const read = (id: string): ReturnType<RefundRepository['findWithCharge']> =>
    repository.findWithCharge(id);

  const reservation = async (
    overrides: Partial<ReserveRefundInput> = {},
  ): Promise<ReserveRefundInput> => {
    const charge = await chargeRow(prisma, {
      providerAmountMinor: 61_000,
      providerCurrency: 'EGP',
    });
    const captured = await repository.findCapturedCharge(charge.id);
    if (captured === null) {
      throw new Error('fixture');
    }
    return {
      requestedByUserId: uid('admin'),
      paymentTransactionId: charge.id,
      amountMinor: 700,
      idempotencyKey: uid('idem'),
      reason: 'asked',
      charge: captured,
      providerAmountMinor: 21_000,
      providerCurrency: 'EGP',
      providerIdempotencyKey: uid('pidem'),
      ...overrides,
    };
  };

  it('finds only a captured, nameable, refundable charge and falls back to its own money', async () => {
    const good = await chargeRow(prisma);
    const failed = await chargeRow(prisma, { status: PaymentTransactionStatus.FAILED });
    const nameless = await chargeRow(prisma, { providerTransactionId: null });
    const reversal = await chargeRow(prisma, { type: PaymentTransactionType.REFUND });

    expect(await repository.findCapturedCharge(good.id)).toMatchObject({
      id: good.id,
      amountMinor: 1999,
      providerAmountMinor: 1999,
      providerCurrency: 'USD',
      subscriptionId: null,
    });
    for (const other of [failed, nameless, reversal]) {
      expect(await repository.findCapturedCharge(other.id)).toBeNull();
    }
  });

  it('reserves once per idempotency key and counts only live refunds', async () => {
    const input = await reservation();
    const refund = await repository.reserve(input);
    const other = await refundRow(prisma, await requireCharge(input.paymentTransactionId), {
      status: RefundStatus.FAILED,
      amountMinor: 1,
    });

    expect(refund).toMatchObject({ status: RefundStatus.PENDING, amountMinor: 700, attempts: 0 });
    await expect(repository.reserve(input)).rejects.toThrow('duplicate key');
    expect(
      (await repository.findByIdempotencyKey(input.requestedByUserId, input.idempotencyKey))?.id,
    ).toBe(refund.id);
    expect(await repository.findByIdempotencyKey(uid('x'), input.idempotencyKey)).toBeNull();
    expect(await repository.listReservedAmounts(input.paymentTransactionId)).toEqual([700]);
    expect(
      await repository.listReservedAmounts(input.paymentTransactionId, prisma, refund.id),
    ).toEqual([]);
    expect(await repository.listReservedProviderAmounts(input.paymentTransactionId)).toEqual([
      21_000,
    ]);
    expect((await repository.findUnaccepted(input.paymentTransactionId, 700))?.id).toBe(refund.id);
    expect(
      await repository.findUnaccepted(input.paymentTransactionId, other.amountMinor),
    ).toBeNull();
    expect((await read(refund.id))?.paymentTransaction.providerAmountMinor).toBe(61_000);
  });

  it('lets one call per charge be open at a time, also under a race', async () => {
    const input = await reservation();
    const results = await Promise.all([
      repository.reserveForCall(input),
      repository.reserveForCall({
        ...input,
        idempotencyKey: uid('idem'),
        providerIdempotencyKey: uid('pidem'),
      }),
    ]);

    const won = results.filter((result) => result !== null);
    expect(won).toHaveLength(1);
    expect(won[0]?.failureCode).toBe(REFUND_IN_FLIGHT_CODE);
    expect((await repository.findOpenCall(input.paymentTransactionId))?.id).toBe(won[0]?.id);
  });

  it('gives an automatic call to one caller only', async () => {
    const charge = await chargeRow(prisma);
    const refund = await refundRow(prisma, charge, { automatic: true, nextAttemptAt: new Date() });

    const claims = await Promise.all([
      repository.claimAutomaticCall(refund.id),
      repository.claimAutomaticCall(refund.id),
    ]);

    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await read(refund.id)).toMatchObject({
      failureCode: REFUND_IN_FLIGHT_CODE,
      nextAttemptAt: null,
    });
  });

  it('asks again only for an unanswered call or one that went stale', async () => {
    const charge = await chargeRow(prisma);
    const unknown = await refundRow(prisma, charge, { failureCode: REFUND_ANSWER_UNKNOWN_CODE });
    const running = await refundRow(prisma, charge, { failureCode: REFUND_IN_FLIGHT_CODE });
    const stale = await refundRow(prisma, charge, {
      failureCode: REFUND_IN_FLIGHT_CODE,
      updatedAt: new Date(Date.now() - 24 * HOUR_MS),
    });

    expect(await repository.claimResend(running.id)).toBe(false);
    expect(await repository.claimResend(unknown.id)).toBe(true);
    expect(await repository.claimResend(unknown.id)).toBe(false);
    expect(await repository.claimResend(stale.id)).toBe(true);
    // The claim restamps the row, so the call counts as running again.
    expect(await repository.claimResend(stale.id)).toBe(false);
  });

  it('records a gateway answer, counts the attempt and never reopens a finished refund', async () => {
    const charge = await chargeRow(prisma);
    const failed = await refundRow(prisma, charge, {
      status: RefundStatus.FAILED,
      failureCode: 'X',
      updatedAt: new Date('2020-01-01T00:00:00.000Z'),
    });
    const providerRefundId = uid('ref');

    const accepted = await prisma.transaction((tx) =>
      repository.markProviderAccepted(tx, failed.id, providerRefundId),
    );

    expect(accepted).toMatchObject({
      status: RefundStatus.PENDING,
      providerRefundId,
      failureCode: null,
      attempts: 1,
    });
    expect(accepted.updatedAt.getTime()).toBeGreaterThan(Date.now() - HOUR_MS);
    expect((await repository.findByProviderRefundId(charge.gateway, providerRefundId))?.id).toBe(
      failed.id,
    );
    expect(
      await repository.findByProviderRefundId(BillingGateway.PAYMOB, providerRefundId),
    ).toBeNull();

    const completedAt = new Date('2026-03-04T05:06:07.008Z');
    const done = await prisma.transaction((tx) =>
      repository.markSucceeded(tx, failed.id, providerRefundId, completedAt),
    );
    expect(done.completedAt).toEqual(completedAt);
    const again = await prisma.transaction((tx) =>
      repository.markProviderAccepted(tx, failed.id, uid('ref')),
    );
    expect(again).toMatchObject({ status: RefundStatus.SUCCEEDED, providerRefundId, attempts: 1 });
    expect(await prisma.transaction((tx) => repository.sumSucceededAmount(tx, charge.id))).toBe(
      500,
    );
    expect(await repository.sumSucceededAmount(prisma, uid('charge'))).toBe(0);
    await expect(repository.markSucceeded(prisma, uid('r'), 'x', completedAt)).rejects.toThrow(
      'Refund',
    );
  });

  it('moves a crossed answer to the call it belongs to', async () => {
    const charge = await chargeRow(prisma);
    const completedAt = new Date('2026-03-04T05:06:07.000Z');
    const holder = await refundRow(prisma, charge, {
      status: RefundStatus.SUCCEEDED,
      providerRefundId: uid('ref'),
      completedAt,
      failureCode: HAND_CALL_FAILED_CODE,
    });
    const own = await refundRow(prisma, charge);

    const moved = await prisma.transaction((tx) => repository.moveAnswer(tx, holder, own));

    expect(moved).toMatchObject({
      id: own.id,
      status: RefundStatus.SUCCEEDED,
      providerRefundId: holder.providerRefundId,
      completedAt,
    });
    expect(await read(holder.id)).toMatchObject({
      status: RefundStatus.FAILED,
      providerRefundId: null,
      completedAt: null,
    });
  });

  it('locks a row for resolution, frees the amount and keeps one resolution per refund', async () => {
    const refund = await refundRow(prisma, await chargeRow(prisma), { nextAttemptAt: new Date() });
    const resolution = {
      refundId: refund.id,
      resolvedByUserId: uid('admin'),
      outcome: 'NOT_REFUNDED',
      providerReference: null,
      note: 'checked',
    };

    await prisma.transaction(async (tx) => {
      expect((await repository.findForResolution(refund.id, tx))?.id).toBe(refund.id);
      await repository.markConfirmedNotRefunded(refund.id, tx);
      await repository.createResolution(resolution, tx);
    });

    expect(await read(refund.id)).toMatchObject({
      status: RefundStatus.FAILED,
      failureCode: REFUND_NOT_PAID_CODE,
      nextAttemptAt: null,
    });
    await expect(repository.createResolution(resolution, prisma)).rejects.toThrow('duplicate key');
    expect(await prisma.transaction((tx) => repository.findForResolution(uid('r'), tx))).toBeNull();
    await expect(repository.markConfirmedNotRefunded(uid('r'), prisma)).rejects.toThrow('Refund');
  });

  it('keeps an unanswered call pending, and marks one an event already finished', async () => {
    const charge = await chargeRow(prisma);
    const open = await refundRow(prisma, charge, { nextAttemptAt: new Date() });
    const done = await refundRow(prisma, charge, { status: RefundStatus.SUCCEEDED });

    expect(await repository.markAnswerUnknown(open.id)).toBe(true);
    expect(await repository.markAnswerUnknown(done.id)).toBe(false);

    expect(await read(open.id)).toMatchObject({
      status: RefundStatus.PENDING,
      failureCode: REFUND_ANSWER_UNKNOWN_CODE,
      nextAttemptAt: null,
      attempts: 1,
    });
    expect(await read(done.id)).toMatchObject({
      status: RefundStatus.SUCCEEDED,
      failureCode: REFUND_ANSWER_UNKNOWN_CODE,
      attempts: 0,
    });
  });

  it('fails a refused call, but never turns a finished refund back', async () => {
    const charge = await chargeRow(prisma);
    const open = await refundRow(prisma, charge);
    const done = await refundRow(prisma, charge, { status: RefundStatus.SUCCEEDED });

    expect(await repository.markFailed(open.id, 'REFUSED')).toBe(true);
    expect(await repository.markFailed(done.id, 'REFUSED')).toBe(false);

    expect(await read(open.id)).toMatchObject({
      status: RefundStatus.FAILED,
      failureCode: 'REFUSED',
    });
    expect(await read(done.id)).toMatchObject({
      status: RefundStatus.SUCCEEDED,
      failureCode: HAND_CALL_FAILED_CODE,
    });
  });

  it('defers an automatic attempt with a growing wait, then gives up', async () => {
    const charge = await chargeRow(prisma);
    const refund = await refundRow(prisma, charge, { automatic: true });

    const before = Date.now();
    expect(await repository.markAutomaticAttemptFailed(refund.id, 'DOWN')).toBe(
      AutomaticAttemptOutcome.DEFERRED,
    );
    const deferred = await read(refund.id);
    expect(deferred).toMatchObject({ status: RefundStatus.PENDING, attempts: 1 });
    expect(deferred?.nextAttemptAt?.getTime()).toBeGreaterThan(before);

    await prisma.orm.public.Refund.where({ id: refund.id }).updateAndCount({ attempts: 1000 });
    expect(await repository.markAutomaticAttemptFailed(refund.id, 'DOWN')).toBe(
      AutomaticAttemptOutcome.EXHAUSTED,
    );
    expect(await read(refund.id)).toMatchObject({
      status: RefundStatus.FAILED,
      failureCode: AUTOMATIC_REFUND_EXHAUSTED_CODE,
      attempts: 1001,
      nextAttemptAt: null,
    });
    expect(await repository.markAutomaticAttemptFailed(refund.id, 'DOWN')).toBe(
      AutomaticAttemptOutcome.SETTLED,
    );
  });

  it('lists due automatic refunds oldest first, only those the gateway can be asked about', async () => {
    const sessionless = await chargeRow(prisma);
    const due = async (at: string, charge = sessionless): Promise<string> =>
      (await refundRow(prisma, charge, { automatic: true, nextAttemptAt: new Date(at) })).id;
    const checkoutSessionId = (await sessionRow()).id;
    const linked = await chargeRow(prisma, { checkoutSessionId });
    const later = await due('1971-01-02T00:00:00.000Z', linked);
    const earlier = await due('1971-01-01T00:00:00.000Z', linked);
    const unaskable = await due('1971-01-01T00:00:00.000Z');
    const future = await due('2999-01-01T00:00:00.000Z', linked);

    const listed = await repository.listRetryableAutomaticCompensations(
      new Date('1972-01-01T00:00:00.000Z'),
      100,
    );

    const ids = listed.map((row) => row.refund.id);
    expect(ids.filter((id) => [later, earlier, unaskable, future].includes(id))).toEqual([
      earlier,
      later,
    ]);
    expect(listed.find((row) => row.refund.id === earlier)).toMatchObject({
      checkoutSessionId,
      providerTransactionId: linked.providerTransactionId,
    });
  });

  it('lists a top-up only while unanswered, and a plan charge with its reserved amounts', async () => {
    const at = new Date('2999-05-05T00:00:00.000Z');
    const subscription = await subscriptionRow(prisma);
    const plan = await chargeRow(prisma, { subscriptionId: subscription.id, capturedAt: at });
    await refundRow(prisma, plan, { status: RefundStatus.SUCCEEDED, amountMinor: 100 });
    await refundRow(prisma, plan, { status: RefundStatus.FAILED, amountMinor: 200 });
    const topup = await chargeRow(prisma, {
      type: PaymentTransactionType.CREDIT_TOPUP,
      capturedAt: at,
    });
    const hanging = await refundRow(prisma, topup, {
      failureCode: REFUND_ANSWER_UNKNOWN_CODE,
      amountMinor: 300,
    });
    const quietTopup = await chargeRow(prisma, {
      type: PaymentTransactionType.CREDIT_TOPUP,
      capturedAt: at,
    });
    const refused = await chargeRow(prisma, { failureCode: 'REFUSED', capturedAt: at });
    const owed = await refundRow(prisma, refused, { automatic: true });
    const unexplained = await chargeRow(prisma, { capturedAt: at });

    const rows = await repository.listRefundableCharges();
    const row = (id: string): (typeof rows)[number] | undefined =>
      rows.find((candidate) => candidate.id === id);

    expect(row(plan.id)).toMatchObject({
      subscriptionId: subscription.id,
      reservedAmounts: [100],
      automaticRefund: null,
      providerAmountMinor: 1999,
    });
    expect(row(topup.id)).toMatchObject({
      automaticRefund: AutomaticRefundState.UNKNOWN,
      unansweredRefundId: hanging.id,
      unansweredAmountMinor: 300,
    });
    expect(row(refused.id)).toMatchObject({
      subscriptionId: '',
      reservedAmounts: [owed.amountMinor],
    });
    expect(row(quietTopup.id)).toBeUndefined();
    expect(row(unexplained.id)).toBeUndefined();
  });

  it('counts only hand refunds of bought credit that are still open', async () => {
    const userId = uid('user');
    const topup = await chargeRow(prisma, {
      userId,
      type: PaymentTransactionType.CREDIT_TOPUP,
      priceSnapshotJson: { creditMicroUsd: '5000000' },
    });
    const open = await refundRow(prisma, topup, { amountMinor: 400 });
    await refundRow(prisma, topup, { automatic: true });
    await refundRow(prisma, topup, { status: RefundStatus.SUCCEEDED });
    await refundRow(prisma, await chargeRow(prisma, { userId }));

    expect(await repository.listOpenTopupRefunds(userId, prisma)).toEqual([
      { amountMinor: 400, chargedMinor: 1999, priceSnapshot: { creditMicroUsd: '5000000' } },
    ]);
    expect(await repository.listOpenTopupRefunds(userId, prisma, open.id)).toEqual([]);
    expect(await repository.findPriceSnapshot(topup.id, prisma)).toEqual({
      creditMicroUsd: '5000000',
    });
    await expect(repository.findPriceSnapshot(uid('c'), prisma)).rejects.toThrow(
      'PaymentTransaction',
    );
  });

  it('reads the unsettled reversal credits of one user', async () => {
    const userId = uid('user');
    const since = new Date('2026-01-01T00:00:00.000Z');
    const event = async (
      owner: string,
      creditMicroUsd: string,
      publishedAt: Date | null,
    ): Promise<void> => {
      await prisma.orm.public.OutboxEvent.create({
        pattern: EventPattern.BILLING_CREDIT_TOPUP_REVERSED,
        eventId: uid('evt'),
        aggregateType: 'Refund',
        aggregateId: uid('agg'),
        status: 'PENDING',
        payloadJson: { userId: owner, creditMicroUsd },
        publishedAt,
      });
    };
    await event(userId, '1', null);
    await event(userId, '2', new Date('2026-02-01T00:00:00.000Z'));
    await event(userId, '3', new Date('2025-01-01T00:00:00.000Z'));
    await event(uid('user'), '4', null);

    const credits = await repository.listUnsettledReversalCredits(userId, since, prisma);

    expect([...credits].sort()).toEqual(['1', '2']);
    await prisma.transaction((tx) => repository.lockUserCredit(tx, userId));
  });

  const sessionRow = (): Promise<{ id: string }> =>
    prisma.orm.public.CheckoutSession.create({
      userId: uid('user'),
      purpose: 'NEW_SUBSCRIPTION',
      status: 'COMPLETED',
      gateway: BillingGateway.PAYPAL,
      planId: 'plan-pro',
      planSlug: 'pro',
      planPriceVersionId: 'ppv-1',
      billingInterval: 'MONTHLY',
      baseAmountMinor: 1999,
      baseCurrency: 'USD',
      chargeAmountMinor: 1999,
      chargeCurrency: 'USD',
      idempotencyKey: uid('idem'),
      stateNonce: 'nonce',
      expiresAt: new Date(),
    });

  const requireCharge = async (id: string): ReturnType<typeof chargeRow> => {
    const row = await prisma.orm.public.PaymentTransaction.where({ id }).first();
    if (row === null) {
      throw new Error('fixture');
    }
    return row;
  };

  const compensation = async (
    overrides: Partial<AutomaticCompensationInput> = {},
  ): Promise<AutomaticCompensationInput> => ({
    checkoutSessionId: (await sessionRow()).id,
    userId: uid('user'),
    gateway: BillingGateway.PAYPAL,
    providerTransactionId: uid('ptx'),
    providerOrderId: null,
    amountMinor: 1999,
    currency: 'USD',
    failureCode: 'REFUSED',
    reason: 'nothing was given',
    ...overrides,
  });

  it('opens one automatic refund per captured payment, however often it is delivered', async () => {
    const input = await compensation();

    const first = await repository.prepareAutomaticCompensation(input);
    const again = await repository.prepareAutomaticCompensation(input);
    const second = await repository.prepareAutomaticCompensation({
      ...input,
      providerTransactionId: uid('ptx'),
    });

    expect(again?.refund.id).toBe(first?.refund.id);
    expect(first?.refund).toMatchObject({
      requestedByUserId: AUTOMATIC_REFUND_ACTOR,
      amountMinor: 1999,
      providerAmountMinor: 1999,
      automatic: true,
      idempotencyKey: `automatic:${input.checkoutSessionId}`,
    });
    // A second payment of the same checkout gets its own gateway key.
    expect(second?.refund.id).not.toBe(first?.refund.id);
    expect(second?.refund.idempotencyKey).toBe(
      `automatic:${input.checkoutSessionId}:${String(second?.refund.paymentTransactionId)}`,
    );
  });

  it('never refunds by itself a payment that bought a plan or credit', async () => {
    const subscription = await subscriptionRow(prisma);
    for (const bought of [
      await chargeRow(prisma, { subscriptionId: subscription.id }),
      await chargeRow(prisma, { type: PaymentTransactionType.CREDIT_TOPUP }),
    ]) {
      const input = await compensation({
        providerTransactionId: bought.providerTransactionId ?? '',
      });
      expect(await repository.prepareAutomaticCompensation(input)).toBeNull();
    }
  });

  it('opens the automatic refund after a hand refund of a refused capture failed', async () => {
    const charge = await chargeRow(prisma, {
      failureCode: 'REFUSED',
      checkoutSessionId: (await sessionRow()).id,
    });
    await refundRow(prisma, charge, { status: RefundStatus.FAILED });

    await repository.restoreAutomaticRefund(charge.id);
    await repository.restoreAutomaticRefund(charge.id);
    await repository.restoreAutomaticRefund(uid('charge'));

    const automatic = await prisma.orm.public.Refund.where({
      paymentTransactionId: charge.id,
      automatic: true,
    }).all();
    expect(automatic).toMatchObject([{ status: RefundStatus.PENDING, amountMinor: 1999 }]);
  });

  it('loads a refund with its charge and plan for completion', async () => {
    const subscription = await subscriptionRow(prisma);
    const charge = await chargeRow(prisma, { subscriptionId: subscription.id });
    const refund = await refundRow(prisma, charge, { subscriptionId: subscription.id });

    const context = await repository.findForCompletion(prisma, refund.id);

    expect(context?.refund).toEqual(refund);
    expect(context?.charge.id).toBe(charge.id);
    expect(context?.subscription?.id).toBe(subscription.id);
    expect(await repository.findForCompletion(prisma, uid('r'))).toBeNull();
    expect((await repository.findById(prisma, refund.id)).id).toBe(refund.id);
    await expect(repository.findById(prisma, uid('r'))).rejects.toThrow('Refund');
  });
});
