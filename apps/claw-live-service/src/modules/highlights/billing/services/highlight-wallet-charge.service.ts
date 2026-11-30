import { Injectable } from '@nestjs/common';

import type { HighlightWalletChargePort } from '../../contracts/ports/highlight-wallet-charge.port';
import type { HighlightWalletJob } from '../../contracts/types/highlight-wallet.types';
import { HighlightAuthDebitClient } from '../clients/highlight-auth-debit.client';
import { HIGHLIGHT_AUTH_DEBIT_CLOCK_MARGIN_MS } from '../constants/highlight-wallet.constants';
import { HighlightSpendRepository } from '../repositories/highlight-spend.repository';
import {
  highlightDebitBatches,
  highlightDebitGroups,
} from '../utilities/highlight-wallet-groups.utility';

/**
 * What users see as spent (owner decision 2026-11-30): the debits in auth's ledger under the job's
 * own holds. It is the same figure the user's credit history shows, and never the amount reserved
 * against the approval, a provider price or a rate. A job that never held anything (a Free job, an
 * unmetered account's fixed units) took nothing.
 */
@Injectable()
export class HighlightWalletChargeService implements HighlightWalletChargePort {
  constructor(
    private readonly repository: HighlightSpendRepository,
    private readonly auth: HighlightAuthDebitClient,
  ) {}

  async chargesFor(
    userId: string,
    jobs: readonly HighlightWalletJob[],
  ): Promise<ReadonlyMap<string, number | null>> {
    const charges = new Map<string, number | null>(jobs.map((job) => [job.id, 0]));
    if (jobs.length === 0) return charges;
    const holds = await this.repository.listHoldKeys(jobs.map((job) => job.id));
    const since = new Date(
      Math.min(...jobs.map((job) => job.createdAt.getTime())) -
        HIGHLIGHT_AUTH_DEBIT_CLOCK_MARGIN_MS,
    );
    for (const batch of highlightDebitBatches(highlightDebitGroups(holds))) {
      const answered = await this.auth.debits(userId, since, batch);
      for (const group of batch) charges.set(group.key, answered?.get(group.key) ?? null);
    }
    return charges;
  }
}
