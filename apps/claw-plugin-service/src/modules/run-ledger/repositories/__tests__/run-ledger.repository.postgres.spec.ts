import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RunClaimState } from '../../../../generated/prisma';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type NewClaim, type RunKey } from '../../types/run-ledger.types';
import { RunLedgerRepository } from '../run-ledger.repository';

// The sweep below deletes what expired before this; no other spec writes rows that old.
const PAST = new Date('1971-01-01T00:00:00.000Z');
const NOW = new Date('2026-05-01T00:00:00.000Z');
const LATER = new Date('2026-05-01T01:00:00.000Z');

describe.skipIf(!specDatabaseUrl)('RunLedgerRepository on PostgreSQL', () => {
  let close: () => Promise<void>;
  let repository: RunLedgerRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    close = database.close;
    repository = new RunLedgerRepository(database.prisma);
  });

  afterAll(async () => close());

  const key = (userId = uid('user')): RunKey => ({
    userId,
    runId: uid('run'),
    targetKey: 'target',
    toolName: 'tool',
  });

  const claim = (run: RunKey, ordinal: number, extra: Partial<NewClaim> = {}): NewClaim => ({
    ...run,
    id: uid('claim'),
    ordinal,
    ownerId: 'loop',
    callId: 'call',
    expiresAt: LATER,
    ownerKey: null,
    ...extra,
  });

  it('lets one call win an ordinal and settles it once', async () => {
    const run = key();
    const first = claim(run, 1, { ownerKey: uid('owner') });

    expect(await repository.insert(first)).toBe(true);
    expect(await repository.insert(claim(run, 1))).toBe(false);
    expect(await repository.insert(claim(run, 2))).toBe(true);
    expect((await repository.findOwnerRow(first.ownerKey ?? ''))?.id).toBe(first.id);
    expect((await repository.findByOrdinal(run, 1))?.state).toBe(RunClaimState.CLAIMED);
    expect((await repository.findLatest(run))?.ordinal).toBe(2);
    expect(await repository.findById(uid('user'), first.id)).toBeNull();

    const result = {
      outcome: 'OK',
      errorCode: null,
      unknown: false,
      content: 'text',
      truncated: true,
    };
    expect(await repository.settle(run.userId, first.id, result, NOW)).toBe(true);
    expect(await repository.settle(run.userId, first.id, result, NOW)).toBe(false);
    expect(await repository.release(run.userId, first.id)).toBe(false);
    expect(await repository.findById(run.userId, first.id)).toMatchObject({
      ...result,
      state: RunClaimState.SETTLED,
      settledAt: NOW,
    });
  });

  it('releases or marks unknown only a claim still open', async () => {
    const run = key();
    const released = claim(run, 1);
    const stale = claim(run, 2);
    await repository.insert(released);
    await repository.insert(stale);

    expect(await repository.release(run.userId, released.id)).toBe(true);
    await repository.markUnknown(run.userId, stale.id, NOW);

    expect(await repository.findById(run.userId, stale.id)).toMatchObject({
      state: RunClaimState.SETTLED,
      unknown: true,
      outcome: 'ERROR',
    });
  });

  it('extends a living owner only forwards and removes expired rows', async () => {
    const run = key();
    const ownerKey = uid('owner');
    const owner = claim(run, 1, { ownerKey });
    await repository.insert(owner);
    const expiry = async (): Promise<Date | undefined> =>
      (await repository.findOwnerRow(ownerKey))?.expiresAt;
    const further = new Date('2026-05-02T00:00:00.000Z');

    await repository.extendOwner(ownerKey, NOW, NOW);
    expect(await expiry()).toEqual(LATER);
    await repository.extendOwner(ownerKey, further, further);
    expect(await expiry()).toEqual(LATER);
    await repository.extendOwner(ownerKey, further, NOW);
    expect(await expiry()).toEqual(further);

    await repository.deleteExpiredRunTool(run, NOW);
    expect(await expiry()).toEqual(further);
    await repository.deleteExpiredRunTool(run, further);
    expect(await expiry()).toBeUndefined();

    const user = key();
    await repository.insert(claim(user, 1, { expiresAt: PAST }));
    await repository.insert(claim(user, 2));
    expect(await repository.deleteExpired(new Date('1972-01-01'))).toBe(1);
    expect(await repository.deleteForUser(user.userId)).toBe(1);
  });
});
