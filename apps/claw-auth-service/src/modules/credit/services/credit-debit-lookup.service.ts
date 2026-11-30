import { Injectable } from '@nestjs/common';

import { CreditLedgerRepository } from '../repositories/credit-ledger.repository';
import {
  type CreditDebitLookupInput,
  type CreditDebitLookupResult,
  type CreditHoldRow,
  type CreditSpendRow,
} from '../types/credit-debit-lookup.types';

/**
 * What a user's wallet really paid for named holds, for a caller that groups many holds into one
 * piece of work (a Highlight Studio job). It reads the same CONSUMPTION rows the user's own credit
 * history shows (`GET credit/me/ledger`), net of a provider-failure refund, so it discloses nothing
 * new: a hold given back, an unmetered call and a free one all count 0. It moves no money.
 */
@Injectable()
export class CreditDebitLookupService {
  constructor(private readonly ledger: CreditLedgerRepository) {}

  async debits(input: CreditDebitLookupInput): Promise<CreditDebitLookupResult> {
    const requestIds = [...new Set(input.groups.flatMap((group) => group.requestIds))];
    const holds = await this.ledger.findHoldsByRequestIds(input.userId, requestIds, input.since);
    const reservationIds = [
      ...new Set(
        holds.flatMap((hold) => (hold.reservationId === null ? [] : [hold.reservationId])),
      ),
    ];
    const spend =
      reservationIds.length === 0
        ? []
        : await this.ledger.findSpendByReservationIds(input.userId, reservationIds, input.since);
    const paid = CreditDebitLookupService.paidByReservation(spend);
    return {
      items: input.groups.map((group) => ({
        key: group.key,
        debitedMicroUsd: CreditDebitLookupService.total(group.requestIds, holds, paid),
      })),
    };
  }

  /** CONSUMPTION rows are stored negative and a refund positive, so the debit is the negated sum. */
  private static paidByReservation(rows: readonly CreditSpendRow[]): Map<string, bigint> {
    const paid = new Map<string, bigint>();
    for (const row of rows) {
      if (row.reservationId === null) continue;
      paid.set(row.reservationId, (paid.get(row.reservationId) ?? 0n) - row.amountMicroUsd);
    }
    return paid;
  }

  /** Each of the group's holds once, however many of its ids name it. */
  private static total(
    requestIds: readonly string[],
    holds: readonly CreditHoldRow[],
    paid: ReadonlyMap<string, bigint>,
  ): number {
    const asked = new Set(requestIds);
    const mine = new Set(
      holds.flatMap((hold) =>
        hold.requestId !== null && asked.has(hold.requestId) && hold.reservationId !== null
          ? [hold.reservationId]
          : [],
      ),
    );
    const sum = [...mine].reduce((total, id) => total + (paid.get(id) ?? 0n), 0n);
    return sum > 0n ? Number(sum) : 0;
  }
}
