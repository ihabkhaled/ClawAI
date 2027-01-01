import { PaymentTransactionType } from '@claw/shared-types';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { RefundStatus } from '../../../../generated/prisma';
import {
  chargeRow,
  refundRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { BillingRecordService } from '../../../billing/services/billing-record.service';
import { CreditTopupLifecycleService } from '../../../billing/services/credit-topup-lifecycle.service';
import { InvoiceWriteRepository } from '../../../billing/repositories/invoice-write.repository';
import { PaymentTransactionRepository } from '../../../billing/repositories/payment-transaction.repository';
import {
  buildRealWorld,
  type RealWorld,
} from '../../../checkout/services/__tests__/support/real-database.harness';
import { OutboxRepository } from '../../../outbox/repositories/outbox.repository';
import { createLoadedSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { REFUND_ANSWER_UNKNOWN_CODE } from '../../constants/payment-compensation.constants';
import { RefundResolutionOutcome } from '../../enums/refund-resolution-outcome.enum';
import { RefundCompletionService } from '../refund-completion.service';
import { RefundResolutionService } from '../refund-resolution.service';
import { TopupRefundCapService } from '../topup-refund-cap.service';

describe.skipIf(!specDatabaseUrl)('refund transactions on PostgreSQL', () => {
  let world: RealWorld;
  let completion: RefundCompletionService;
  let resolution: RefundResolutionService;
  let cap: TopupRefundCapService;
  const audit = { record: vi.fn() };

  beforeAll(async () => {
    for (const level of ['debug', 'log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    world = await buildRealWorld(specDatabaseUrl ?? '');
    const db = world.prisma as never;
    const records = new BillingRecordService(
      new PaymentTransactionRepository(db),
      new InvoiceWriteRepository(),
    );
    const outbox = new OutboxRepository(db);
    const creditTopups = new CreditTopupLifecycleService(db, outbox, records);
    completion = new RefundCompletionService(db, world.refunds, records, outbox, creditTopups);
    resolution = new RefundResolutionService(
      db,
      world.refunds,
      completion,
      world.paymob as never,
      audit as never,
    );
    cap = new TopupRefundCapService(
      db,
      world.refunds,
      world.wallet as never,
      await createLoadedSettingsReader(),
    );
  });

  afterAll(async () => world.prisma.close());

  const topup = (): ReturnType<typeof chargeRow> =>
    chargeRow(world.prisma as never, {
      type: PaymentTransactionType.CREDIT_TOPUP,
      amountMinor: 1000,
      priceSnapshotJson: {
        kind: 'CREDIT_TOPUP',
        packageId: 'pack-1',
        packageVersionId: 'pack-v1',
        creditMicroUsd: '10000000',
        amountMinor: 1000,
        currency: 'USD',
      },
    });

  it('serialises work on one charge', async () => {
    const charge = await topup();
    const order: string[] = [];
    const work = (name: string): Promise<void> =>
      completion.withChargeLock(charge.id, async () => {
        order.push(`${name} in`);
        await new Promise((resolve) => setTimeout(resolve, 50));
        order.push(`${name} out`);
      });

    await Promise.all([work('a'), work('b')]);

    expect(order[1]).toBe(order[0]?.replace('in', 'out'));
  });

  it('reserves and re-claims a top-up refund under the user credit lock', async () => {
    const charge = await topup();
    const input = {
      requestedByUserId: uid('admin'),
      paymentTransactionId: charge.id,
      amountMinor: 100,
      idempotencyKey: uid('idem'),
      reason: 'asked',
      charge: {
        id: charge.id,
        userId: charge.userId,
        subscriptionId: null,
        type: PaymentTransactionType.CREDIT_TOPUP,
        gateway: charge.gateway,
        amountMinor: 1000,
        currency: 'USD',
        providerAmountMinor: 1000,
        providerCurrency: 'USD',
        providerTransactionId: charge.providerTransactionId ?? '',
      },
      providerAmountMinor: 100,
      providerCurrency: 'USD',
      providerIdempotencyKey: uid('pidem'),
    };

    const reserved = await cap.reserveWithinUnspentCredit(input);
    expect(reserved).toMatchObject({ amountMinor: 100, status: RefundStatus.PENDING });
    await world.refunds.markAnswerUnknown(reserved?.id ?? '');

    expect(await cap.claimResendWithinUnspentCredit(reserved as never, input.charge)).toBe(true);
    expect(await cap.claimResendWithinUnspentCredit(reserved as never, input.charge)).toBe(false);
  });

  it('closes an unanswered refund once, and records who did it', async () => {
    const charge = await topup();
    const refund = await refundRow(world.prisma as never, charge, {
      failureCode: REFUND_ANSWER_UNKNOWN_CODE,
    });
    const close = (): Promise<unknown> =>
      resolution.resolve(refund.id, 'admin-1', {
        outcome: RefundResolutionOutcome.NOT_REFUNDED,
        note: 'checked the dashboard',
      });

    const results = await Promise.allSettled([close(), close()]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await world.refunds.findWithCharge(refund.id))?.status).toBe(RefundStatus.FAILED);
    expect(
      await world.prisma.orm.public.RefundResolution.where({ refundId: refund.id }).all(),
    ).toHaveLength(1);
    expect(audit.record).toHaveBeenCalledOnce();
  });
});
