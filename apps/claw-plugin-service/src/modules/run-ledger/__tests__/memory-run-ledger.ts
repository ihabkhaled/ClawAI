import { RunClaimState } from '../../../generated/prisma';
import type { ClaimRow, NewClaim, RunKey, SettleClaim } from '../types/run-ledger.types';

/**
 * The run ledger table in memory, with the same rules as the Prisma repository: `ownerKey` and
 * (user, run, target, tool, ordinal) are unique, an insert that meets one of them changes nothing, a settle or a
 * release only touches a still-CLAIMED row, and every read names the owner. The check and the insert are one
 * synchronous step, as one statement is in the database, so two lanes racing end with one winner.
 */
export class MemoryRunLedger {
  readonly rows = new Map<string, ClaimRow & { ownerKey: string | null }>();
  failing = false;

  private guard(): void {
    if (this.failing) throw new Error('database down');
  }

  findOwnerRow(ownerKey: string): Promise<ClaimRow | null> {
    this.guard();
    const row = [...this.rows.values()].find((entry) => entry.ownerKey === ownerKey);
    return Promise.resolve(row === undefined ? null : { ...row });
  }

  findById(userId: string, id: string): Promise<ClaimRow | null> {
    this.guard();
    const row = this.rows.get(id);
    return Promise.resolve(row?.userId === userId ? { ...row } : null);
  }

  findByOrdinal(key: RunKey, ordinal: number): Promise<ClaimRow | null> {
    this.guard();
    const row = [...this.rows.values()].find(
      (entry) => this.sameKey(entry, key) && entry.ordinal === ordinal,
    );
    return Promise.resolve(row === undefined ? null : { ...row });
  }

  findLatest(key: RunKey): Promise<ClaimRow | null> {
    this.guard();
    const found = [...this.rows.values()]
      .filter((entry) => this.sameKey(entry, key))
      .sort((left, right) => right.ordinal - left.ordinal);
    return Promise.resolve(found[0] === undefined ? null : { ...found[0] });
  }

  insert(claim: NewClaim): Promise<boolean> {
    this.guard();
    const taken = [...this.rows.values()].some(
      (entry) =>
        (claim.ownerKey !== null && entry.ownerKey === claim.ownerKey) ||
        (this.sameKey(entry, claim) && entry.ordinal === claim.ordinal),
    );
    if (taken) return Promise.resolve(false);
    this.rows.set(claim.id, {
      ...claim,
      state: RunClaimState.CLAIMED,
      outcome: null,
      errorCode: null,
      unknown: false,
      content: null,
      truncated: false,
      createdAt: new Date(),
      settledAt: null,
    });
    return Promise.resolve(true);
  }

  settle(userId: string, id: string, settle: SettleClaim, now: Date): Promise<boolean> {
    this.guard();
    const row = this.rows.get(id);
    if (row?.userId !== userId || row.state !== RunClaimState.CLAIMED)
      return Promise.resolve(false);
    this.rows.set(id, { ...row, ...settle, state: RunClaimState.SETTLED, settledAt: now });
    return Promise.resolve(true);
  }

  release(userId: string, id: string): Promise<boolean> {
    this.guard();
    const row = this.rows.get(id);
    if (row?.userId !== userId || row.state !== RunClaimState.CLAIMED)
      return Promise.resolve(false);
    this.rows.delete(id);
    return Promise.resolve(true);
  }

  markUnknown(userId: string, id: string, now: Date): Promise<void> {
    this.guard();
    const row = this.rows.get(id);
    if (row?.userId === userId && row.state === RunClaimState.CLAIMED) {
      this.rows.set(id, {
        ...row,
        state: RunClaimState.SETTLED,
        unknown: true,
        outcome: 'ERROR',
        settledAt: now,
      });
    }
    return Promise.resolve();
  }

  deleteExpiredRunTool(key: RunKey, now: Date): Promise<void> {
    this.guard();
    for (const [id, row] of this.rows) {
      if (this.sameKey(row, key) && row.expiresAt <= now) this.rows.delete(id);
    }
    return Promise.resolve();
  }

  extendOwner(ownerKey: string, expiresAt: Date, now: Date): Promise<void> {
    this.guard();
    for (const [id, row] of this.rows) {
      if (row.ownerKey === ownerKey && row.expiresAt > now && row.expiresAt < expiresAt) {
        this.rows.set(id, { ...row, expiresAt });
      }
    }
    return Promise.resolve();
  }

  deleteExpired(now: Date): Promise<number> {
    this.guard();
    const old = [...this.rows.values()].filter((row) => row.expiresAt < now);
    for (const row of old) this.rows.delete(row.id);
    return Promise.resolve(old.length);
  }

  deleteForUser(userId: string): Promise<number> {
    const mine = [...this.rows.values()].filter((row) => row.userId === userId);
    for (const row of mine) this.rows.delete(row.id);
    return Promise.resolve(mine.length);
  }

  private sameKey(row: RunKey, key: RunKey): boolean {
    return (
      row.userId === key.userId &&
      row.runId === key.runId &&
      row.targetKey === key.targetKey &&
      row.toolName === key.toolName
    );
  }
}
