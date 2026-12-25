import { QuotaWindow } from '@claw/shared-types';

import { HighlightTokenHoldState } from '../../../../../generated/prisma';
import type { HighlightTokenQuota } from '../../../contracts/types/highlight-token.types';
import type { HighlightTokenHoldRepository } from '../../repositories/highlight-token-hold.repository';
import type { HighlightTokenHoldRow } from '../../types/highlight-token-meter.types';
import type { HighlightTokenQuotaClient } from '../../clients/highlight-token-quota.client';

type Recorded = { inputTokens: number; outputTokens: number; provider: string; model: string };

/** `highlight_token_holds` in memory, with the same conditional transitions the real queries make. */
export class MemoryTokenHolds {
  readonly rows = new Map<string, HighlightTokenHoldRow>();
  readonly generations = new Map<string, number>();
  readonly jobStatus = new Map<string, string>();
  readonly records = new Map<string, Recorded & { jobId: string }>();
  private sequence = 0;

  /** The repository the manager under test is given. */
  asRepository(): HighlightTokenHoldRepository {
    return this as unknown as HighlightTokenHoldRepository;
  }

  state(holdKey: string): HighlightTokenHoldState | undefined {
    return this.rows.get(holdKey)?.state;
  }

  jobGeneration(jobId: string): Promise<number | null> {
    return Promise.resolve(this.generations.get(jobId) ?? null);
  }

  findByKey(holdKey: string): Promise<HighlightTokenHoldRow | null> {
    const row = this.rows.get(holdKey);
    return Promise.resolve(row === undefined ? null : { ...row });
  }

  create(input: {
    jobId: string;
    userId: string;
    holdKey: string;
    requestId: string;
    generation: number;
    estimatedTokens: number;
  }): Promise<HighlightTokenHoldRow> {
    if (this.rows.has(input.holdKey)) return Promise.reject(new Error('unique violation'));
    this.sequence += 1;
    const row: HighlightTokenHoldRow = {
      id: `row${String(this.sequence)}`,
      ...input,
      state: HighlightTokenHoldState.PENDING,
      heldTokens: null,
      inputTokens: null,
      outputTokens: null,
      createdAt: new Date(),
    };
    this.rows.set(input.holdKey, row);
    return Promise.resolve({ ...row });
  }

  private byId(id: string): HighlightTokenHoldRow | undefined {
    return [...this.rows.values()].find((row) => row.id === id);
  }

  private move(
    id: string,
    from: readonly HighlightTokenHoldState[],
    change: Partial<HighlightTokenHoldRow>,
  ): boolean {
    const row = this.byId(id);
    if (row === undefined || !from.includes(row.state)) return false;
    Object.assign(row, change);
    return true;
  }

  reopen(id: string, input: { generation: number; estimatedTokens: number }): Promise<boolean> {
    return Promise.resolve(
      this.move(id, [HighlightTokenHoldState.RELEASED], {
        state: HighlightTokenHoldState.PENDING,
        ...input,
        heldTokens: null,
        inputTokens: null,
        outputTokens: null,
        createdAt: new Date(),
      }),
    );
  }

  markOpen(id: string, heldTokens: number): Promise<boolean> {
    return Promise.resolve(
      this.move(id, [HighlightTokenHoldState.PENDING], {
        state: HighlightTokenHoldState.OPEN,
        heldTokens,
      }),
    );
  }

  claimSettling(id: string, inputTokens: number, outputTokens: number): Promise<boolean> {
    return Promise.resolve(
      this.move(id, [HighlightTokenHoldState.OPEN], {
        state: HighlightTokenHoldState.SETTLING,
        inputTokens,
        outputTokens,
      }),
    );
  }

  markSettled(id: string): Promise<void> {
    this.move(id, [HighlightTokenHoldState.SETTLING], { state: HighlightTokenHoldState.SETTLED });
    return Promise.resolve();
  }

  claimRelease(id: string): Promise<HighlightTokenHoldState | null> {
    for (const from of [HighlightTokenHoldState.OPEN, HighlightTokenHoldState.PENDING]) {
      if (this.move(id, [from], { state: HighlightTokenHoldState.RELEASED })) {
        return Promise.resolve(from);
      }
    }
    return Promise.resolve(null);
  }

  findOpenForJob(jobId: string): Promise<HighlightTokenHoldRow[]> {
    return Promise.resolve(
      [...this.rows.values()].filter(
        (row) =>
          row.jobId === jobId &&
          (row.state === HighlightTokenHoldState.OPEN ||
            row.state === HighlightTokenHoldState.PENDING),
      ),
    );
  }

  findUnended(olderThan: Date, limit: number): Promise<HighlightTokenHoldRow[]> {
    const unended: readonly HighlightTokenHoldState[] = [
      HighlightTokenHoldState.PENDING,
      HighlightTokenHoldState.OPEN,
      HighlightTokenHoldState.SETTLING,
    ];
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => unended.includes(row.state) && row.createdAt < olderThan)
        .slice(0, limit),
    );
  }

  liveJobs(jobIds: readonly string[]): Promise<Map<string, { status: string }>> {
    return Promise.resolve(
      new Map(
        jobIds
          .filter((id) => this.generations.has(id))
          .map((id) => [id, { status: this.jobStatus.get(id) ?? 'RUNNING' }]),
      ),
    );
  }

  findRecordedUsage(jobId: string, requestId: string): Promise<Recorded | null> {
    const record = this.records.get(requestId);
    return Promise.resolve(record?.jobId === jobId ? record : null);
  }

  pruneEnded(): Promise<number> {
    return Promise.resolve(0);
  }

  /** Makes a row look older, as time passing would. */
  age(holdKey: string, ms: number): void {
    const row = this.rows.get(holdKey);
    if (row) row.createdAt = new Date(row.createdAt.getTime() - ms);
  }
}

/**
 * auth-service's quota windows as the one counter: an atomic day check on reserve (like its
 * INCRBY then compare), finalize that moves the counter by actual minus held, release by held.
 */
export class FakeAuthWindows {
  used = 0;
  limit = 100_000;
  week: { limit: number; used: number } | null = null;
  admin = false;
  moneyReached = false;
  readReason: Error | null = null;
  reserveFails: Error | null = null;
  readonly calls: string[] = [];
  readonly ledger: Array<{ held: number; input: number; output: number }> = [];

  asClient(): HighlightTokenQuotaClient {
    return this as unknown as HighlightTokenQuotaClient;
  }

  windows(): Promise<HighlightTokenQuota> {
    this.calls.push('windows');
    if (this.readReason !== null) return Promise.reject(this.readReason);
    const snapshot = this.used;
    return Promise.resolve({
      dailyLimit: this.limit,
      used: snapshot,
      unlimited: false,
      adminBypass: this.admin,
      providerCostReached: this.moneyReached,
      windows: [
        { window: QuotaWindow.DAY, limit: this.limit, used: snapshot },
        ...(this.week === null
          ? []
          : [{ window: QuotaWindow.WEEK, limit: this.week.limit, used: this.week.used }]),
      ],
    });
  }

  // The check and the increment are one step, as INCRBY then compare is at auth.
  reserve(_userId: string, estimate: number): Promise<{ ok: true; held: number } | { ok: false }> {
    this.calls.push('reserve');
    if (this.reserveFails !== null) return Promise.reject(this.reserveFails);
    if (this.admin) return Promise.resolve({ ok: true, held: 0 });
    if (this.used + estimate > this.limit) return Promise.resolve({ ok: false });
    this.used += estimate;
    return Promise.resolve({ ok: true, held: estimate });
  }

  finalize(
    _userId: string,
    held: number,
    usage: { inputTokens: number; outputTokens: number },
  ): Promise<void> {
    this.calls.push('finalize');
    this.used += usage.inputTokens + usage.outputTokens - held;
    this.ledger.push({ held, input: usage.inputTokens, output: usage.outputTokens });
    return Promise.resolve();
  }

  release(_userId: string, held: number): Promise<void> {
    this.calls.push('release');
    this.used -= held;
    return Promise.resolve();
  }
}
