// Refund status races and credit top-up refunds over a REAL PostgreSQL with every payment migration.
// Switched on like second-purchase.postgres.spec.ts: PAYMENT_RACE_PG_URL, a THROWAWAY database only.
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { BillingGateway, EventPattern } from '@claw/shared-types';
import { Logger } from '@nestjs/common';

import {
  buildRealWorld,
  DAY_MS,
  insertSession,
  insertSubscription,
  insertTopupSession,
  newUser,
  payment,
  PRICE_MINOR,
  type RealWorld,
} from '../../../checkout/services/__tests__/support/real-database.harness';

const URL = process.env['PAYMENT_RACE_PG_URL'];
const ROUNDS = 40;
const HEADERS = {} as never;

const refundEvent = (captureId: string, refundId: string, amount = '19.99'): string =>
  JSON.stringify({
    id: `evt-${randomUUID()}`,
    event_type: 'PAYMENT.CAPTURE.REFUNDED',
    resource: {
      id: refundId,
      amount: { value: amount, currency_code: 'USD' },
      links: [{ rel: 'up', href: `https://api.paypal.com/v2/payments/captures/${captureId}` }],
    },
  });

type Bought = { userId: string; captureId: string; chargeId: string };

describe.skipIf(URL === undefined)('refunds on a real PostgreSQL', () => {
  let world: RealWorld;

  beforeAll(async () => {
    for (const level of ['debug', 'log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    world = await buildRealWorld(URL as string);
  }, 60_000);

  afterAll(async () => {
    await world.prisma.$disconnect();
  });

  const chargeOf = async (userId: string, captureId: string): Promise<Bought> => {
    const row = await world.prisma.paymentTransaction.findFirstOrThrow({
      where: { userId, providerTransactionId: captureId },
    });
    return { userId, captureId, chargeId: row.id };
  };

  const refusedCapture = async (): Promise<Bought> => {
    const userId = newUser();
    await insertSubscription(world, userId, {
      currentPeriodEnd: new Date(Date.now() + 10 * DAY_MS),
    });
    const session = await insertSession(world, userId);
    const captureId = `cap-${session.id}`;
    await world.activation.activate(payment(session.id, captureId)).catch(() => undefined);
    return chargeOf(userId, captureId);
  };

  const topup = async (): Promise<Bought> => {
    const userId = newUser();
    const session = await insertTopupSession(world, userId);
    const captureId = `cap-${session.id}`;
    await world.activation.activate(payment(session.id, captureId));
    return chargeOf(userId, captureId);
  };

  const compensate = async ({ userId, captureId, chargeId }: Bought): Promise<void> => {
    const row = await world.prisma.paymentTransaction.findUniqueOrThrow({
      where: { id: chargeId },
    });
    await world.compensation.compensate({
      checkoutSessionId: row.checkoutSessionId as string,
      userId,
      gateway: BillingGateway.PAYPAL,
      providerTransactionId: captureId,
      providerOrderId: null,
      amountMinor: PRICE_MINOR,
      currency: 'USD',
      failureCode: 'PAYMENT_NOT_VERIFIED',
      reason: 'POST_CAPTURE_ACTIVATION_FAILURE',
    });
  };

  const handRefund = (
    { chargeId }: Bought,
    amountMinor = PRICE_MINOR,
  ): Promise<{ status: string }> =>
    world.refundManager.request({
      requestedByUserId: 'admin',
      paymentTransactionId: chargeId,
      amountMinor,
      idempotencyKey: `hand-${randomUUID()}`,
      reason: 'asked',
    });

  const gatewayEvent = (bought: Bought, refundId: string, amount?: string): Promise<unknown> =>
    world.paypalWebhook.handle(refundEvent(bought.captureId, refundId, amount), HEADERS);

  // The gateway refunds, its webhook arrives while our call is still open, then our call times out.
  const webhookThenTimeout = (bought: Bought, amount?: string): void => {
    world.paypal.refundCapture.mockImplementationOnce(async () => {
      await gatewayEvent(bought, `rf-${randomUUID()}`, amount);
      throw new Error('timeout');
    });
  };

  const ledger = async ({
    userId,
    chargeId,
  }: Bought): Promise<{ refunds: string[]; reversals: number; creditEvents: number }> => {
    const [rows, reversals, creditEvents] = await Promise.all([
      world.prisma.refund.findMany({ where: { paymentTransactionId: chargeId } }),
      world.prisma.paymentTransaction.count({ where: { userId, type: 'REFUND' } }),
      world.prisma.outboxEvent.count({
        where: {
          pattern: EventPattern.BILLING_CREDIT_TOPUP_REVERSED,
          payloadJson: { path: ['userId'], equals: userId },
        },
      }),
    ]);
    return { refunds: rows.map((row) => row.status).sort(), reversals, creditEvents };
  };
  const RETURNED_ONCE = { refunds: ['SUCCEEDED'], reversals: 1, creditEvents: 0 };

  const repeated = async (
    round: () => Promise<{ bought: Bought; expected: unknown }>,
  ): Promise<void> => {
    const wrong: unknown[] = [];
    for (let index = 0; index < ROUNDS; index += 1) {
      // A round whose refund was already finished never calls the gateway, and would leave its
      // one-time answer for the next round.
      world.paypal.refundCapture.mockReset().mockImplementation(async () => ({
        refundId: `rf-${randomUUID()}`,
        status: 'COMPLETED',
      }));
      const { bought, expected } = await round();
      const state = await ledger(bought);
      if (JSON.stringify(state) !== JSON.stringify(expected)) {
        wrong.push(state);
      }
    }
    expect(wrong).toEqual([]);
  };

  describe('a finished refund is never reopened', () => {
    it.each([0, 11])(
      'stays finished when the automatic attempt times out after %i failures',
      async (attempts) => {
        await repeated(async () => {
          const bought = await refusedCapture();
          if (attempts > 0) {
            world.paypal.refundCapture.mockRejectedValueOnce(new Error('down'));
            await compensate(bought).catch(() => undefined);
            await world.prisma.refund.updateMany({
              where: { paymentTransactionId: bought.chargeId },
              data: { attempts },
            });
          }
          webhookThenTimeout(bought);
          await compensate(bought);
          await expect(handRefund(bought)).rejects.toMatchObject({
            code: 'REFUND_AMOUNT_EXCEEDS_REMAINING',
          });
          return { bought, expected: RETURNED_ONCE };
        });
      },
      120_000,
    );

    it('survives the webhook and our own completion at the same instant', async () => {
      await repeated(async () => {
        const bought = await refusedCapture();
        const refundId = `rf-${randomUUID()}`;
        world.paypal.refundCapture.mockResolvedValueOnce({ refundId, status: 'COMPLETED' });
        await Promise.allSettled([compensate(bought), gatewayEvent(bought, refundId)]);
        return { bought, expected: RETURNED_ONCE };
      });
    }, 120_000);

    it('stays finished when a hand refund times out after the webhook', async () => {
      await repeated(async () => {
        const bought = await topup();
        webhookThenTimeout(bought);
        await handRefund(bought).catch(() => undefined);
        await expect(handRefund(bought)).rejects.toMatchObject({
          code: 'REFUND_AMOUNT_EXCEEDS_REMAINING',
        });
        return { bought, expected: { refunds: ['SUCCEEDED'], reversals: 1, creditEvents: 1 } };
      });
    }, 120_000);

    it('keeps the automatic retry when a hand refund fails while compensation arrives', async () => {
      await repeated(async () => {
        const bought = await refusedCapture();
        world.paypal.refundCapture.mockImplementationOnce(async () => {
          await compensate(bought);
          throw new Error('down');
        });
        await handRefund(bought).catch(() => undefined);
        const due = await world.refunds.listRetryableAutomaticCompensations(
          new Date(Date.now() + 1000),
          1000,
        );
        const mine = due.filter((row) => row.refund.paymentTransactionId === bought.chargeId);
        expect(mine).toHaveLength(1);
        await world.compensation.retry(mine[0] as (typeof mine)[number]);
        return {
          bought,
          expected: { refunds: ['FAILED', 'SUCCEEDED'], reversals: 1, creditEvents: 0 },
        };
      });
    }, 120_000);
  });

  describe('a credit top-up refund', () => {
    it('made by an administrator takes the credit back once', async () => {
      const bought = await topup();

      await expect(handRefund(bought)).resolves.toMatchObject({ status: 'SUCCEEDED' });

      await expect(ledger(bought)).resolves.toEqual({
        refunds: ['SUCCEEDED'],
        reversals: 1,
        creditEvents: 1,
      });
      await expect(handRefund(bought, 1)).rejects.toMatchObject({
        code: 'REFUND_AMOUNT_EXCEEDS_REMAINING',
      });
    });

    it('made at PayPal is recorded once, however often it is delivered', async () => {
      const bought = await topup();
      const event = refundEvent(bought.captureId, `rf-${randomUUID()}`, '10.00');

      await world.paypalWebhook.handle(event, HEADERS);
      await world.paypalWebhook.handle(event, HEADERS);

      await expect(ledger(bought)).resolves.toEqual({
        refunds: ['SUCCEEDED'],
        reversals: 1,
        creditEvents: 1,
      });
    });

    it('in part, with the webhook inside our own call, takes the credit back once', async () => {
      await repeated(async () => {
        const bought = await topup();
        const refundId = `rf-${randomUUID()}`;
        world.paypal.refundCapture.mockImplementationOnce(async () => {
          await gatewayEvent(bought, refundId, '10.00');
          return { refundId, status: 'COMPLETED' };
        });
        await handRefund(bought, 1000);
        return { bought, expected: { refunds: ['SUCCEEDED'], reversals: 1, creditEvents: 1 } };
      });
    }, 120_000);

    it('never exceeds its own charge, even asked twice at once', async () => {
      await repeated(async () => {
        const bought = await topup();
        await Promise.allSettled([handRefund(bought), handRefund(bought)]);
        return { bought, expected: { refunds: ['SUCCEEDED'], reversals: 1, creditEvents: 1 } };
      });
    }, 120_000);
  });
  describe('the gateway event and the gateway answer in the same instant', () => {
    type Answer = { refundId: string; status: string };
    const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

    // The event is on its way while the answer returns; the pause moves where they meet.
    const answerWithEvent = (bought: Bought, status: string, round: number, amount?: string) => {
      const refundId = `rf-${randomUUID()}`;
      const sent: Promise<unknown>[] = [];
      world.paypal.refundCapture.mockImplementationOnce(async () => {
        sent.push(gatewayEvent(bought, refundId, amount));
        await pause(round % 8);
        return { refundId, status };
      });
      return sent;
    };

    it.each(['COMPLETED', 'PENDING'])(
      'records one partial hand refund once and leaves the rest refundable (%s answer)',
      async (status) => {
        let round = 0;
        await repeated(async () => {
          const bought = await topup();
          const sent = answerWithEvent(bought, status, round++, '5.00');
          await handRefund(bought, 500);
          await Promise.all(sent);
          await expect(handRefund(bought, PRICE_MINOR - 500)).resolves.toBeDefined();
          return {
            bought,
            expected: { refunds: ['SUCCEEDED', 'SUCCEEDED'], reversals: 2, creditEvents: 2 },
          };
        });
      },
      120_000,
    );

    it('finishes an automatic refund answered PENDING, with one ledger row', async () => {
      let round = 0;
      await repeated(async () => {
        const bought = await refusedCapture();
        const sent = answerWithEvent(bought, 'PENDING', round++);
        await compensate(bought);
        await Promise.all(sent);
        return { bought, expected: RETURNED_ONCE };
      });
    }, 120_000);

    // Two hand refunds of the same amount, both calls open until the test answers them.
    const twoOpenCalls = async (bought: Bought) => {
      const calls: { resolve: (answer: Answer) => void; reject: (error: Error) => void }[] = [];
      world.paypal.refundCapture.mockImplementation(
        () =>
          new Promise<Answer>((resolve, reject) => {
            calls.push({ resolve, reject });
          }),
      );
      const open = async (count: number): Promise<Promise<{ status: string }>> => {
        const request = handRefund(bought, 500);
        request.catch(() => undefined);
        while (calls.length < count) {
          await pause(1);
        }
        return request;
      };
      const first = { request: open(1) };
      await pause(0);
      while (calls.length < 1) {
        await pause(1);
      }
      const second = { request: open(2) };
      while (calls.length < 2) {
        await pause(1);
      }
      return { first, second, calls };
    };

    it('lets two equal partial hand refunds both succeed, events and answers crossed', async () => {
      let round = 0;
      await repeated(async () => {
        const bought = await topup();
        const { first, second, calls } = await twoOpenCalls(bought);
        const ids = [`rf-${randomUUID()}`, `rf-${randomUUID()}`] as const;
        const event = (index: 0 | 1): Promise<unknown> => gatewayEvent(bought, ids[index], '5.00');
        const answer = async (index: 0 | 1): Promise<void> => {
          calls[index]?.resolve({ refundId: ids[index], status: 'COMPLETED' });
          await expect(index === 0 ? first.request : second.request).resolves.toBeDefined();
        };
        const orders = [
          [() => event(0), () => answer(0), () => answer(1), () => event(1)],
          [() => event(1), () => answer(1), () => answer(0), () => event(0)],
          [() => event(1), () => answer(0), () => event(0), () => answer(1)],
          [() => event(0), () => answer(1), () => answer(0), () => event(1)],
        ];
        for (const step of orders[round++ % orders.length] ?? []) {
          await step();
        }
        return {
          bought,
          expected: { refunds: ['SUCCEEDED', 'SUCCEEDED'], reversals: 2, creditEvents: 2 },
        };
      });
    }, 120_000);

    it('fails the right call when one of two equal refunds is refused by the gateway', async () => {
      let round = 0;
      await repeated(async () => {
        const bought = await topup();
        const { first, second, calls } = await twoOpenCalls(bought);
        const refundId = `rf-${randomUUID()}`;
        const succeed = async (): Promise<void> => {
          calls[0]?.resolve({ refundId, status: 'COMPLETED' });
          await expect(first.request).resolves.toBeDefined();
        };
        const fail = async (): Promise<void> => {
          calls[1]?.reject(new Error('refused'));
          await expect(second.request).rejects.toMatchObject({ code: 'GATEWAY_UNAVAILABLE' });
        };
        await gatewayEvent(bought, refundId, '5.00');
        for (const step of round++ % 2 === 0 ? [succeed, fail] : [fail, succeed]) {
          await step();
        }
        return {
          bought,
          expected: { refunds: ['FAILED', 'SUCCEEDED'], reversals: 1, creditEvents: 1 },
        };
      });
    }, 120_000);

    it('does not call a failed hand refund a success because a dashboard refund closed it', async () => {
      await repeated(async () => {
        const bought = await topup();
        world.paypal.refundCapture.mockImplementationOnce(async () => {
          await gatewayEvent(bought, `dashboard-${randomUUID()}`, '5.00');
          throw new Error('refused');
        });
        await expect(handRefund(bought, 500)).rejects.toMatchObject({
          code: 'GATEWAY_UNAVAILABLE',
        });
        return { bought, expected: { refunds: ['SUCCEEDED'], reversals: 1, creditEvents: 1 } };
      });
    }, 120_000);
  });

  describe('a hand refund of bought credit stops at the unspent part', () => {
    // The pack grants 5_000_000 micro-USD for 1999 minor units; 1_000_000 unspent is worth 399.
    const UNSPENT_MAX = 399;

    const wallet = (purchasedMicroUsd: number, availableMicroUsd = purchasedMicroUsd): void => {
      world.wallet.read.mockResolvedValue({ purchasedMicroUsd, availableMicroUsd });
    };

    beforeEach(() => {
      wallet(1_000_000);
      world.paypal.refundCapture.mockClear();
    });

    afterAll(() => wallet(1e12));

    const secondTopup = async (userId: string): Promise<Bought> => {
      const session = await insertTopupSession(world, userId);
      const captureId = `cap-${session.id}`;
      await world.activation.activate(payment(session.id, captureId));
      return chargeOf(userId, captureId);
    };

    const refusedWith = (max: number): object => ({
      code: 'REFUND_EXCEEDS_UNSPENT_CREDIT',
      response: { details: { max } },
    });

    it('refuses more than the unspent credit, names the highest amount, calls no gateway', async () => {
      const bought = await topup();

      await expect(handRefund(bought)).rejects.toMatchObject(refusedWith(UNSPENT_MAX));
      expect(world.paypal.refundCapture).not.toHaveBeenCalled();
      expect((await ledger(bought)).refunds).toEqual([]);
      await expect(handRefund(bought, UNSPENT_MAX)).resolves.toMatchObject({ status: 'SUCCEEDED' });
    });

    it('does not count credit held by a running request', async () => {
      wallet(3_000_000, 1_000_000);

      await expect(handRefund(await topup())).rejects.toMatchObject(refusedWith(UNSPENT_MAX));
    });

    it('counts a refund whose reversal auth may not have applied yet, then stops counting it', async () => {
      const bought = await topup();
      await handRefund(bought, UNSPENT_MAX);

      // The balance still shows the old figure.
      await expect(handRefund(bought, UNSPENT_MAX)).rejects.toMatchObject(refusedWith(0));

      await world.prisma.outboxEvent.updateMany({
        where: { payloadJson: { path: ['userId'], equals: bought.userId } },
        data: { publishedAt: new Date(Date.now() - DAY_MS) },
      });
      await expect(handRefund(bought, UNSPENT_MAX)).resolves.toMatchObject({ status: 'SUCCEEDED' });
    });

    it('lets two parallel refunds of one purchase use the unspent credit once', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const bought = await topup();

        const results = await Promise.allSettled([
          handRefund(bought, UNSPENT_MAX),
          handRefund(bought, UNSPENT_MAX),
        ]);

        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      }
      expect(world.paypal.refundCapture).toHaveBeenCalledTimes(ROUNDS);
    }, 120_000);

    it('lets parallel refunds of two purchases use the unspent credit once', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const first = await topup();
        const second = await secondTopup(first.userId);
        // A gateway that has not finished: the first refund stays open.
        world.paypal.refundCapture.mockImplementation(async () => ({
          refundId: `rf-${randomUUID()}`,
          status: 'PENDING',
        }));

        const results = await Promise.allSettled([
          handRefund(first, UNSPENT_MAX),
          handRefund(second, UNSPENT_MAX),
        ]);

        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      }
      world.paypal.refundCapture.mockImplementation(async () => ({
        refundId: `ref-${randomUUID()}`,
        status: 'COMPLETED',
      }));
    }, 120_000);

    it('refuses when the balance cannot be read, and reserves nothing', async () => {
      const bought = await topup();
      world.wallet.read.mockRejectedValueOnce(new Error('down'));

      await expect(handRefund(bought, 1)).rejects.toMatchObject({
        code: 'REFUND_CREDIT_BALANCE_UNAVAILABLE',
      });
      expect((await ledger(bought)).refunds).toEqual([]);
      expect(world.paypal.refundCapture).not.toHaveBeenCalled();
    });

    it('leaves automatic refunds, plan refunds and dashboard refunds as they were', async () => {
      wallet(0);
      world.wallet.read.mockClear();

      const refused = await refusedCapture();
      await compensate(refused);
      const dashboard = await topup();
      await gatewayEvent(dashboard, `rf-${randomUUID()}`);

      expect((await ledger(refused)).refunds).toEqual(['SUCCEEDED']);
      expect((await ledger(dashboard)).refunds).toEqual(['SUCCEEDED']);
      expect(world.wallet.read).not.toHaveBeenCalled();
    });
  });
});
