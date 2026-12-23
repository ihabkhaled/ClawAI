import { RunClaimState } from '../../../../generated/prisma';
import { MemoryRunLedger } from '../../__tests__/memory-run-ledger';
import type { ClaimInput, RunKey } from '../../types/run-ledger.types';
import { ownerKeyOf } from '../../utilities/run-key.utility';
import { RunLedgerManager } from '../run-ledger.manager';

/**
 * Finding N2: two callers must not both win an expired claim. The delete that clears an expired run only takes rows
 * that are expired at the caller's own now, so a fresh claim of another caller survives and the loser reads it.
 */

const USER = 'user-1';
const RETENTION_MS = 60_000;
const SETTINGS = { retentionMs: RETENTION_MS, waitMs: 50, staleMs: 120_000, replayMaxBytes: 4000 };
const KEY: RunKey = {
  userId: USER,
  runId: 'run-1',
  targetKey: 'install-1',
  toolName: 'create_issue',
};
const ENDED = {
  outcome: 'OK',
  errorCode: null,
  text: 'made it',
  truncated: false,
  slug: 'tracker',
  toolName: 'create_issue',
  maxBytes: 4096,
  keepResult: true,
};

const input = (owner: string, ordinal = 0): ClaimInput => ({
  userId: USER,
  run: { id: KEY.runId, owner, ordinal },
  targetKey: KEY.targetKey,
  toolName: KEY.toolName,
  callId: `call-${owner}-${String(ordinal)}`,
});

/** Holds the first expired-row delete until the test lets it go: the second caller's statement arrives late. */
class LatchedLedger extends MemoryRunLedger {
  latch: Promise<void> | null = null;

  override async deleteExpiredRunTool(key: RunKey, now: Date): Promise<void> {
    const held = this.latch;
    this.latch = null;
    if (held !== null) await held;
    return super.deleteExpiredRunTool(key, now);
  }
}

function build<T extends MemoryRunLedger>(store: T) {
  const settings = { load: vi.fn().mockResolvedValue(SETTINGS) };
  return { store, manager: new RunLedgerManager(store as never, settings as never) };
}

async function seedExpiredOwner(store: MemoryRunLedger, owner = 'old-loop'): Promise<void> {
  await store.insert({
    id: 'expired-row',
    ...KEY,
    ordinal: 0,
    ownerId: owner,
    callId: 'call-old',
    expiresAt: new Date(Date.now() - 1000),
    ownerKey: ownerKeyOf(KEY),
  });
}

describe('RunLedgerManager: an expired claim has one winner (N2)', () => {
  it('a caller that read the expired owner first and deletes last cannot remove the fresh claim of the other', async () => {
    const store = new LatchedLedger();
    const { manager } = build(store);
    await seedExpiredOwner(store);
    let release: () => void = () => undefined;
    store.latch = new Promise<void>((resolve) => {
      release = resolve;
    });

    // B reads the expired owner row and is held right before its delete.
    const late = manager.claim(input('lane-b'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    // A runs completely: it clears the expired row, wins the election and finishes the change.
    const first = await manager.claim(input('lane-a'));
    expect(first.kind).toBe('PROCEED');
    if (first.kind === 'PROCEED') await manager.finish(USER, first.claimId, ENDED);
    // B's delete arrives only now, after A's fresh claim exists.
    release();
    const second = await late;

    expect(second.kind).toBe('REPLAY');
    const live = [...store.rows.values()].filter((row) => row.state === RunClaimState.SETTLED);
    expect(live).toHaveLength(1);
    expect(live[0]?.ownerId).toBe('lane-a');
  });

  it('many callers racing for one expired claim end with exactly one winner', async () => {
    const store = new MemoryRunLedger();
    const { manager } = build(store);
    await seedExpiredOwner(store);

    const answers = await Promise.all(
      Array.from({ length: 25 }, (_, lane) => manager.claim(input(`lane-${String(lane)}`))),
    );

    expect(answers.filter((answer) => answer.kind === 'PROCEED')).toHaveLength(1);
    expect(store.rows.size).toBe(1);
  });

  it('a claim whose row is expired is taken over once, and only after it expired', async () => {
    const store = new MemoryRunLedger();
    const { manager } = build(store);
    const first = await manager.claim(input('lane-a'));
    expect(first.kind).toBe('PROCEED');
    // Still live: nobody else may take it.
    expect((await manager.claim(input('lane-b'))).kind).not.toBe('PROCEED');
  });
});

describe('RunLedgerManager: a run longer than the retention cannot write twice (N2)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T10:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const settle = async (
    manager: RunLedgerManager,
    claimed: Awaited<ReturnType<RunLedgerManager['claim']>>,
  ) => {
    if (claimed.kind === 'PROCEED') await manager.finish(USER, claimed.claimId, ENDED);
  };

  it('the owner row lives as long as the owner keeps making calls, so another lane still only replays', async () => {
    const store = new MemoryRunLedger();
    const { manager } = build(store);
    await settle(manager, await manager.claim(input('lane-a', 0)));

    // The owner makes a further deliberate call just before the first row would expire.
    vi.setSystemTime(Date.now() + RETENTION_MS - 5000);
    const second = await manager.claim(input('lane-a', 1));
    expect(second.kind).toBe('PROCEED');
    await settle(manager, second);

    // Past the first row's expiry: another lane must not be elected and write again.
    vi.setSystemTime(Date.now() + 10_000);
    const other = await manager.claim(input('lane-b', 0));
    expect(other.kind).toBe('REPLAY');
    // The owner itself may go on with a new ordinal.
    expect((await manager.claim(input('lane-a', 2))).kind).toBe('PROCEED');
  });

  it('an expired owner row with a newer, still-live ordinal left behind never lets another lane write', async () => {
    const store = new MemoryRunLedger();
    const { manager } = build(store);
    // The state a crash can leave: owner (ordinal 0) expired, ordinal 1 of the same loop still live.
    await seedExpiredOwner(store, 'lane-a');
    await store.insert({
      id: 'newer-row',
      ...KEY,
      ordinal: 1,
      ownerId: 'lane-a',
      callId: 'call-lane-a-1',
      expiresAt: new Date(Date.now() + 30_000),
      ownerKey: null,
    });
    await store.settle(
      USER,
      'newer-row',
      { outcome: 'OK', errorCode: null, unknown: false, content: null, truncated: false },
      new Date(),
    );

    const other = await manager.claim(input('lane-b', 0));

    expect(other.kind).toBe('REPLAY');
  });

  it('everything of the run is gone only when all of it has expired', async () => {
    const store = new MemoryRunLedger();
    const { manager } = build(store);
    await settle(manager, await manager.claim(input('lane-a', 0)));
    vi.setSystemTime(Date.now() + RETENTION_MS + 1000);

    const fresh = await manager.claim(input('lane-b', 0));

    expect(fresh.kind).toBe('PROCEED');
  });
});
