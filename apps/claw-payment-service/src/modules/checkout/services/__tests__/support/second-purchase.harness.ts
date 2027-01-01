import { type Mock, vi } from 'vitest';
import {
  BillingGateway,
  BillingInterval,
  CheckoutPurpose,
  CheckoutSessionStatus,
  SubscriptionStatus,
} from '@claw/shared-types';

import { prismaDouble } from '../../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { CheckoutSessionRepository } from '../../../../billing/repositories/checkout-session.repository';
import { PaymentTransactionRepository } from '../../../../billing/repositories/payment-transaction.repository';
import { SubscriptionLifecycleService } from '../../../../billing/services/subscription-lifecycle.service';
import { RefundManager } from '../../../../refunds/managers/refund.manager';
import { RefundRepository } from '../../../../refunds/repositories/refund.repository';
import { PaymentCompensationService } from '../../../../refunds/services/payment-compensation.service';
import { RefundCompletionService } from '../../../../refunds/services/refund-completion.service';
import { SubscriptionRepository } from '../../../../subscriptions/repositories/subscription.repository';
import { createLoadedSettingsReader } from '../../../../tunable-settings/__tests__/support/settings-reader.helper';
import { PaymentActivationService } from '../../../../webhooks/services/payment-activation.service';
import { CheckoutService } from '../../checkout.service';
import { PaymobCheckoutCompletionService } from '../../paymob-checkout-completion.service';
import { PaypalCheckoutCompletionService } from '../../paypal-checkout-completion.service';

// The real services and repositories over an in-memory database. Nothing here
// reaches a database or a gateway. The two unique indexes that matter are kept,
// and a failed transaction is rolled back.
export type Row = Record<string, unknown>;

export const DAY_MS = 86_400_000;

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === 'OR') {
      return (expected as Row[]).some((branch) => matches(row, branch));
    }
    if (expected !== null && typeof expected === 'object' && !(expected instanceof Date)) {
      const filter = expected as Row;
      if ('in' in filter) {
        return (filter['in'] as unknown[]).includes(Reflect.get(row, key));
      }
      if ('notIn' in filter) {
        return !(filter['notIn'] as unknown[]).includes(Reflect.get(row, key));
      }
      if ('lte' in filter) {
        const value = Reflect.get(row, key) as Date | null | undefined;
        return (value ?? null) !== null && Number(value) <= Number(filter['lte']);
      }
      // Anything else is a compound unique key: userId_idempotencyKey and friends.
      return 'not' in filter
        ? (Reflect.get(row, key) ?? null) !== filter['not']
        : matches(row, filter);
    }
    return (Reflect.get(row, key) ?? null) === expected;
  });
}

function apply(row: Row, data: Row): void {
  for (const [key, value] of Object.entries(data)) {
    const increment = (value as { increment?: number } | null)?.increment;
    const next = increment === undefined ? value : Number(Reflect.get(row, key) ?? 0) + increment;
    Reflect.set(row, key, next);
  }
}

function table(prefix: string, uniques: string[][]): Row {
  const rows: Row[] = [];
  const insert = (data: Row): Row => {
    const clash = uniques.some((fields) =>
      rows.some((row) =>
        fields.every(
          (f) =>
            (Reflect.get(data, f) ?? null) !== null && Reflect.get(row, f) === Reflect.get(data, f),
        ),
      ),
    );
    if (clash) {
      throw new Error(`Unique constraint failed on ${prefix}`);
    }
    const id = `${prefix}-${String(rows.length + 1)}`;
    // The column defaults the code under test reads.
    const defaults = { providerRefundId: null, automatic: false, attempts: 0, completedAt: null };
    const row = { id, ...defaults, createdAt: new Date(), ...data };
    rows.push(row);
    return row;
  };
  const find = (where: Row): Row | null => rows.find((row) => matches(row, where)) ?? null;
  // Reads return copies, as a database does: a row read earlier does not change under you.
  const copy = (row: Row | null): Row | null => (row === null ? null : { ...row });
  return {
    rows,
    insert,
    findUnique: async ({ where }: { where: Row }) => copy(find(where)),
    findFirst: async ({ where }: { where: Row }) => copy(find(where)),
    findMany: async ({ where }: { where: Row }) => rows.filter((row) => matches(row, where)),
    findUniqueOrThrow: async ({ where }: { where: Row }) => copy(find(where)) as Row,
    create: async ({ data }: { data: Row }) => ({ ...insert(data) }),
    upsert: async ({ where, create }: { where: Row; create: Row }) =>
      copy(find(where)) ?? { ...insert(create) },
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const row = find(where) as Row;
      apply(row, data);
      return { ...row };
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = rows.filter((row) => matches(row, where));
      for (const row of found) {
        apply(row, data);
      }
      return { count: found.length };
    },
  };
}

// Puts every table back the way it was, keeping the row objects themselves.
function snapshot(tables: Row[][]): () => void {
  const saved = tables.map((rows) => ({
    rows,
    before: rows.map((row) => ({ row, data: { ...row } })),
  }));
  return () => {
    for (const { rows, before } of saved) {
      rows.length = 0;
      rows.push(...before.map(({ row, data }) => Object.assign(row, data)));
    }
  };
}

type Table = {
  rows: Row[];
  insert: (data: Row) => Row;
  findUnique: (args: { where: Row }) => Promise<Row | null>;
  findMany: (args: { where: Row }) => Promise<Row[]>;
};

export async function buildWorld(): Promise<World> {
  const subscription = table('sub', [['uniqueActiveKey']]) as unknown as Table;
  const checkoutSession = table('cs', []) as unknown as Table;
  const paymentTransaction = table('tx', [
    ['gateway', 'providerTransactionId'],
  ]) as unknown as Table;
  const refund = table('refund', []) as unknown as Table;

  // Joins the two relations the refund reads ask for.
  const prisma = {
    subscription,
    checkoutSession,
    prorationQuote: table('quote', []),
    paymentTransaction: {
      ...paymentTransaction,
      findMany: async ({ where }: { where: Row }) => {
        const { refunds, ...own } = where;
        const statuses = (row: Row): string[] =>
          refund.rows
            .filter((entry) => entry['paymentTransactionId'] === row['id'])
            .map((entry) => String(entry['status']));
        const rows = await paymentTransaction.findMany({ where: own });
        return rows
          .filter(
            (row) =>
              refunds === undefined ||
              (statuses(row).some((s) => s !== 'SUCCEEDED') &&
                !statuses(row).includes('SUCCEEDED')),
          )
          .map((row) => ({
            ...row,
            refunds: refund.rows.filter((entry) => entry['paymentTransactionId'] === row['id']),
          }));
      },
    },
    refund: {
      ...refund,
      findUnique: async (args: { where: Row; include?: Row }) => {
        const row = await refund.findUnique(args);
        if (row === null || args.include === undefined) {
          return row;
        }
        return {
          ...row,
          paymentTransaction: await paymentTransaction.findUnique({
            where: { id: row['paymentTransactionId'] },
          }),
          subscription: null,
        };
      },
    },
    $queryRaw: async (): Promise<unknown[]> => [],
    $transaction: async (work: (tx: unknown) => Promise<unknown>): Promise<unknown> => {
      const rollback = snapshot([
        subscription.rows,
        checkoutSession.rows,
        paymentTransaction.rows,
        refund.rows,
      ]);
      try {
        return await work(prisma);
      } catch (error: unknown) {
        rollback();
        throw error;
      }
    },
  };
  const db = prismaDouble(prisma);

  const settings = await createLoadedSettingsReader();
  const paypal = {
    createOrder: vi.fn().mockResolvedValue({ orderId: 'PP-1', approvalUrl: 'https://pp/approve' }),
    captureOrder: vi.fn(),
    getOrder: vi.fn(),
    refundCapture: vi.fn().mockResolvedValue({ refundId: 'PP-REF-1', status: 'COMPLETED' }),
  };
  const paymob = {
    createIntention: vi.fn().mockResolvedValue({ providerOrderId: 'PM-1', clientSecret: 's' }),
    fetchTransactionByReference: vi.fn(),
    refund: vi.fn().mockResolvedValue({ refundId: 'PM-REF-1' }),
  };
  const customers = { ensureForUser: vi.fn().mockResolvedValue({ id: 'bc-1' }) };
  const records = {
    recordCharge: vi.fn().mockResolvedValue({ transactionId: 'tx', invoiceNumber: 'CLAW-1' }),
    recordReversal: vi.fn().mockResolvedValue('reversal-1'),
  };
  const outbox = { enqueue: vi.fn() };
  const sessions = new CheckoutSessionRepository(db);
  const subscriptions = new SubscriptionRepository(db);
  const transactions = new PaymentTransactionRepository(db);
  const refunds = new RefundRepository(db, settings);
  const completion = new RefundCompletionService(
    db,
    refunds,
    records as never,
    outbox as never,
    {} as never,
  );
  const compensation = new PaymentCompensationService(
    refunds,
    paypal as never,
    paymob as never,
    completion,
  );
  const lifecycle = new SubscriptionLifecycleService(
    db,
    outbox as never,
    records as never,
    settings,
  );
  const activation = new PaymentActivationService(
    sessions,
    customers as never,
    lifecycle,
    {} as never,
    settings,
    subscriptions,
    transactions,
    compensation,
  );
  const charges = {
    resolve: vi.fn().mockResolvedValue({
      planSlug: 'pro',
      planPriceVersionId: 'ppv-1',
      baseAmountMinor: 1999,
      baseCurrency: 'USD',
      chargeAmountMinor: 1999,
      chargeCurrency: 'USD',
      fxQuoteId: null,
      fxFinalRateScaled: null,
    }),
    convertQuotedAmount: vi.fn().mockResolvedValue({
      baseAmountMinor: 500,
      baseCurrency: 'USD',
      chargeAmountMinor: 500,
      chargeCurrency: 'USD',
      fxQuoteId: null,
      fxFinalRateScaled: null,
    }),
  };

  return {
    subscription,
    checkoutSession,
    paymentTransaction,
    refund,
    paypal,
    paymob,
    customers,
    refunds,
    activation,
    compensation,
    refundManager: new RefundManager(
      refunds,
      paypal as never,
      paymob as never,
      completion,
      {} as never,
    ),
    checkout: new CheckoutService(
      sessions,
      charges as never,
      paypal as never,
      paymob as never,
      { getPaymobCheckout: vi.fn().mockResolvedValue({ publicKey: 'pk' }) } as never,
      settings,
      subscriptions,
    ),
    paypalReturn: new PaypalCheckoutCompletionService(
      sessions,
      paypal as never,
      activation,
      compensation,
      subscriptions,
    ),
    paymobReturn: new PaymobCheckoutCompletionService(
      sessions,
      paymob as never,
      activation,
      compensation,
    ),
  };
}

export type World = {
  subscription: Table;
  checkoutSession: Table;
  paymentTransaction: Table;
  refund: Table;
  paypal: { createOrder: Mock; captureOrder: Mock; getOrder: Mock; refundCapture: Mock };
  paymob: { createIntention: Mock; fetchTransactionByReference: Mock; refund: Mock };
  customers: { ensureForUser: Mock };
  refunds: RefundRepository;
  activation: PaymentActivationService;
  compensation: PaymentCompensationService;
  refundManager: RefundManager;
  checkout: CheckoutService;
  paypalReturn: PaypalCheckoutCompletionService;
  paymobReturn: PaymobCheckoutCompletionService;
};

export function holderRow(overrides: Row = {}): Row {
  return {
    userId: 'user-1',
    uniqueActiveKey: 'user-1',
    status: SubscriptionStatus.ACTIVE,
    currentPeriodEnd: new Date(Date.now() + 10 * DAY_MS),
    gracePeriodEndsAt: null,
    encryptedGatewaySubscriptionId: null,
    gatewaySubscriptionLookupHash: null,
    entitlementValidUntil: new Date(Date.now() + 13 * DAY_MS),
    version: 1,
    ...overrides,
  };
}

export function sessionRow(overrides: Row = {}): Row {
  return {
    userId: 'user-1',
    billingEmail: 'buyer@example.com',
    purpose: CheckoutPurpose.NEW_SUBSCRIPTION,
    status: CheckoutSessionStatus.AWAITING_PAYMENT,
    gateway: BillingGateway.PAYPAL,
    planId: 'plan-pro',
    planSlug: 'pro',
    planPriceVersionId: 'ppv-1',
    billingInterval: BillingInterval.MONTHLY,
    baseAmountMinor: 1999,
    baseCurrency: 'USD',
    chargeAmountMinor: 1999,
    chargeCurrency: 'USD',
    providerOrderId: 'ORDER-1',
    stateNonce: 'nonce',
    idempotencyKey: 'idem-tab',
    subscriptionId: null,
    prorationQuoteId: null,
    creditPackageId: null,
    creditPackageVersionId: null,
    creditMicroUsd: null,
    expiresAt: new Date(Date.now() + DAY_MS),
    ...overrides,
  };
}

export const START = {
  userId: 'user-1',
  userEmail: 'buyer@example.com',
  planId: 'plan-pro',
  billingInterval: BillingInterval.MONTHLY,
  gateway: BillingGateway.PAYPAL,
  idempotencyKey: 'idem-new',
};
