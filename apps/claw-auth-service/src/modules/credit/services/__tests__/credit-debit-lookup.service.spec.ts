import { CreditLedgerKind } from '../../../../generated/prisma';
import { creditDebitLookupSchema } from '../../dto/credit-debit-lookup.dto';
import { type CreditLedgerRepository } from '../../repositories/credit-ledger.repository';
import { CreditDebitLookupService } from '../credit-debit-lookup.service';

// What a user's wallet really paid for named holds: the same CONSUMPTION rows the user's own credit
// history shows. No rate, priced cost or provider ever leaves this service.

type Row = {
  userId: string;
  kind: CreditLedgerKind;
  requestId: string | null;
  reservationId: string | null;
  amountMicroUsd: bigint;
};

const SINCE = new Date('2026-11-30T00:00:00.000Z');

function ledger(rows: readonly Row[]): CreditLedgerRepository {
  return {
    findHoldsByRequestIds: async (userId: string, requestIds: readonly string[]) =>
      rows.filter(
        (row) =>
          row.userId === userId &&
          row.kind === CreditLedgerKind.RESERVATION &&
          requestIds.includes(row.requestId ?? ''),
      ),
    findSpendByReservationIds: async (userId: string, reservationIds: readonly string[]) =>
      rows.filter(
        (row) =>
          row.userId === userId &&
          (row.kind === CreditLedgerKind.CONSUMPTION ||
            row.kind === CreditLedgerKind.PROVIDER_FAILURE_REFUND) &&
          reservationIds.includes(row.reservationId ?? ''),
      ),
  } as unknown as CreditLedgerRepository;
}

function hold(requestId: string, reservationId: string, userId = 'user1'): Row {
  return {
    userId,
    kind: CreditLedgerKind.RESERVATION,
    requestId,
    reservationId,
    amountMicroUsd: -1_000n,
  };
}

function spent(reservationId: string, microUsd: bigint, userId = 'user1'): Row {
  return {
    userId,
    kind: CreditLedgerKind.CONSUMPTION,
    requestId: null,
    reservationId,
    amountMicroUsd: -microUsd,
  };
}

const ask = (rows: readonly Row[], groups: Array<{ key: string; requestIds: string[] }>) =>
  new CreditDebitLookupService(ledger(rows)).debits({ userId: 'user1', since: SINCE, groups });

describe('CreditDebitLookupService', () => {
  it('adds what was settled under each group of holds, never the amount held', async () => {
    const rows = [
      hold('a', 'res-a'),
      spent('res-a', 40n),
      hold('b', 'res-b'),
      spent('res-b', 2n),
      hold('c', 'res-c'),
      spent('res-c', 7n),
    ];

    await expect(
      ask(rows, [
        { key: 'job1', requestIds: ['a', 'b'] },
        { key: 'job2', requestIds: ['c'] },
      ]),
    ).resolves.toEqual({
      items: [
        { key: 'job1', debitedMicroUsd: 42 },
        { key: 'job2', debitedMicroUsd: 7 },
      ],
    });
  });

  it('is zero for a hold given back unspent, and for ids that never held anything', async () => {
    await expect(
      ask([hold('a', 'res-a')], [{ key: 'job1', requestIds: ['a', 'never'] }]),
    ).resolves.toEqual({ items: [{ key: 'job1', debitedMicroUsd: 0 }] });
  });

  it('counts a hold once, also when two ids of a group name it, and nets a refund', async () => {
    const rows: Row[] = [
      hold('a', 'res-a'),
      hold('a-again', 'res-a'),
      spent('res-a', 50n),
      {
        userId: 'user1',
        kind: CreditLedgerKind.PROVIDER_FAILURE_REFUND,
        requestId: null,
        reservationId: 'res-a',
        amountMicroUsd: 20n,
      },
    ];

    await expect(ask(rows, [{ key: 'job1', requestIds: ['a', 'a-again'] }])).resolves.toEqual({
      items: [{ key: 'job1', debitedMicroUsd: 30 }],
    });
  });

  it("never reads another user's rows, even under the same ids", async () => {
    const rows = [hold('a', 'res-x', 'someone-else'), spent('res-x', 999n, 'someone-else')];

    await expect(ask(rows, [{ key: 'job1', requestIds: ['a'] }])).resolves.toEqual({
      items: [{ key: 'job1', debitedMicroUsd: 0 }],
    });
  });

  it('answers each key with its total and nothing else', async () => {
    const answer = await ask(
      [hold('a', 'res-a'), spent('res-a', 1n)],
      [{ key: 'job1', requestIds: ['a'] }],
    );

    expect(Object.keys(answer.items[0] ?? {}).sort()).toEqual(['debitedMicroUsd', 'key']);
  });
});

describe('creditDebitLookupSchema', () => {
  const body = (groups: unknown): unknown => ({
    userId: 'user1',
    since: SINCE.toISOString(),
    groups,
  });
  const ids = (count: number): string[] =>
    Array.from({ length: count }, (_unused, index) => `id-${String(index)}`);

  it('accepts a bounded question', () => {
    expect(
      creditDebitLookupSchema.safeParse(body([{ key: 'job1', requestIds: ['a'] }])).success,
    ).toBe(true);
  });

  it.each([
    ['no group', []],
    ['51 groups', ids(51).map((key) => ({ key, requestIds: ['a'] }))],
    ['a group with no id', [{ key: 'job1', requestIds: [] }]],
    [
      'more than 2000 ids in all',
      [
        { key: 'job1', requestIds: ids(1_001) },
        { key: 'job2', requestIds: ids(1_000) },
      ],
    ],
    ['an id that is too long', [{ key: 'job1', requestIds: ['x'.repeat(201)] }]],
  ])('refuses %s', (_label, groups) => {
    expect(creditDebitLookupSchema.safeParse(body(groups)).success).toBe(false);
  });

  it('refuses a missing or unreadable start time', () => {
    expect(
      creditDebitLookupSchema.safeParse({
        userId: 'user1',
        since: 'yesterday',
        groups: [{ key: 'job1', requestIds: ['a'] }],
      }).success,
    ).toBe(false);
  });
});
