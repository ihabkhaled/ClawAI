// ADR-257: the manager that holds, settles and gives back a user's daily tokens for one call. The
// repository and auth's windows are in memory; what is proved is the state machine: every hold is
// counted once, settled once, given back once, and never "free".
import { HighlightErrorCode } from '@claw/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';

import { HighlightTokenHoldState } from '../../../../generated/prisma';
import { HighlightTokenReserveKind } from '../../contracts/enums/highlight-token-reserve-kind.enum';
import { HighlightTokenMeterManager } from '../managers/highlight-token-meter.manager';
import {
  HIGHLIGHT_TOKEN_HOLD_STALE_MS,
  HIGHLIGHT_TOKEN_SWEEP_MIN_AGE_MS,
} from '../constants/highlight-token-meter.constants';
import { FakeAuthWindows, MemoryTokenHolds } from './support/highlight-token-hold.memory';

let holds: MemoryTokenHolds;
let auth: FakeAuthWindows;
let meter: HighlightTokenMeterManager;

const input = (overrides: Record<string, unknown> = {}) => ({
  jobId: 'job1',
  userId: 'user1',
  holdKey: 'hlm:job1:a',
  requestId: 'hlm:job1:a',
  estimatedTokens: 10_000,
  ...overrides,
});

const USAGE = { inputTokens: 2_000, outputTokens: 500, provider: 'GEMINI', model: 'm' };

async function held(overrides: Record<string, unknown> = {}) {
  const answer = await meter.reserve(input(overrides));
  if (answer.kind !== HighlightTokenReserveKind.HELD) throw new Error(`not held: ${answer.kind}`);
  return answer.hold;
}

beforeEach(() => {
  holds = new MemoryTokenHolds();
  holds.generations.set('job1', 1);
  auth = new FakeAuthWindows();
  meter = new HighlightTokenMeterManager(holds.asRepository(), auth.asClient());
});

describe('holding', () => {
  it('counts the estimate once on the day window, before any call', async () => {
    const hold = await held();
    expect(hold.heldTokens).toBe(10_000);
    expect(auth.used).toBe(10_000);
    expect(holds.state('hlm:job1:a')).toBe(HighlightTokenHoldState.OPEN);
  });

  it('answers EMPTY when the day has no room, and counts nothing', async () => {
    auth.used = 95_000;
    expect((await meter.reserve(input())).kind).toBe(HighlightTokenReserveKind.EMPTY);
    expect(auth.used).toBe(95_000);
    expect(auth.calls).not.toContain('reserve');
    expect(holds.state('hlm:job1:a')).toBe(HighlightTokenHoldState.RELEASED);
  });

  it('answers EMPTY when a longer window has no room though the day does', async () => {
    auth.week = { limit: 5_000, used: 0 };
    expect((await meter.reserve(input())).kind).toBe(HighlightTokenReserveKind.EMPTY);
    expect(auth.used).toBe(0);
  });

  it('lets the atomic day check at auth decide when the read was stale', async () => {
    // The read said there was room (100 000 - 91 000 >= 10 000 after another call took more).
    auth.used = 91_000;
    const reading = auth.windows.bind(auth);
    auth.windows = async () => {
      const seen = await reading();
      auth.used = 95_000;
      return seen;
    };
    expect((await meter.reserve(input())).kind).toBe(HighlightTokenReserveKind.EMPTY);
    expect(auth.used).toBe(95_000);
  });

  it('never lets two jobs of one user in parallel hold more than the window', async () => {
    const answers = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((index) => {
        holds.generations.set(`job${String(index)}`, 1);
        return meter.reserve(
          input({
            jobId: `job${String(index)}`,
            holdKey: `hlm:job${String(index)}:a`,
            requestId: `hlm:job${String(index)}:a`,
            estimatedTokens: 30_000,
          }),
        );
      }),
    );
    const taken = answers.filter((answer) => answer.kind === HighlightTokenReserveKind.HELD);
    expect(taken).toHaveLength(3);
    expect(auth.used).toBe(90_000);
    expect(auth.used).toBeLessThanOrEqual(auth.limit);
  });

  it.each([
    ['the windows cannot be read', (): void => void (auth.readReason = new Error('down'))],
    ['auth cannot hold', (): void => void (auth.reserveFails = new Error('down'))],
  ])('is UNAVAILABLE, never free and never EMPTY, when %s', async (_label, fail) => {
    fail();
    expect((await meter.reserve(input())).kind).toBe(HighlightTokenReserveKind.UNAVAILABLE);
    expect(holds.state('hlm:job1:a')).toBe(HighlightTokenHoldState.RELEASED);
  });

  it('is UNAVAILABLE for a job that no longer exists', async () => {
    holds.generations.clear();
    expect((await meter.reserve(input())).kind).toBe(HighlightTokenReserveKind.UNAVAILABLE);
    expect(auth.calls).toEqual([]);
  });

  it('does not refuse an administrator and counts nothing for the hold', async () => {
    auth.admin = true;
    auth.used = 100_000;
    const hold = await held();
    expect(hold.heldTokens).toBe(0);
    expect(auth.used).toBe(100_000);
  });
});

describe('an attempt is held once', () => {
  it('refuses to hold the same attempt twice while its holder is alive', async () => {
    await held();
    await expect(meter.reserve(input())).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_INVALID_STATE,
    );
    expect(auth.used).toBe(10_000);
  });

  it('holds the same attempt again once it was given back (a retry of the same request id)', async () => {
    const first = await held();
    await meter.release(first);
    const second = await held();
    expect(second.id).toBe(first.id);
    expect(auth.used).toBe(10_000);
  });

  it('never holds an attempt whose usage is already counted', async () => {
    const hold = await held();
    await meter.settle(hold, USAGE);
    expect((await meter.reserve(input())).kind).toBe(HighlightTokenReserveKind.UNAVAILABLE);
    expect(auth.used).toBe(2_500);
  });

  it('gives back the hold of a holder from an older lease generation before taking its own', async () => {
    await held();
    holds.generations.set('job1', 2);
    const again = await held();
    expect(again.heldTokens).toBe(10_000);
    expect(auth.used).toBe(10_000);
    expect(auth.calls.filter((call) => call === 'release')).toHaveLength(1);
  });

  it('settles an older holder from the stored record instead of counting its call twice', async () => {
    await held();
    holds.records.set('hlm:job1:a', { jobId: 'job1', ...USAGE });
    holds.generations.set('job1', 2);
    const again = await meter.reserve(input());
    // The record was counted at its real size; the attempt itself is closed for good.
    expect(auth.ledger).toEqual([{ held: 10_000, input: 2_000, output: 500 }]);
    expect(again.kind).toBe(HighlightTokenReserveKind.UNAVAILABLE);
    expect(auth.used).toBe(2_500);
  });
});

describe('settling', () => {
  it('replaces the hold by the reported usage, once', async () => {
    const hold = await held();
    await meter.settle(hold, USAGE);
    await meter.settle(hold, USAGE);
    expect(auth.used).toBe(2_500);
    expect(auth.ledger).toEqual([{ held: 10_000, input: 2_000, output: 500 }]);
    expect(holds.state('hlm:job1:a')).toBe(HighlightTokenHoldState.SETTLED);
  });

  it('counts a call that used more than it held, as chat counts a reply', async () => {
    const hold = await held({ estimatedTokens: 1_000 });
    await meter.settle(hold, USAGE);
    expect(auth.used).toBe(2_500);
  });

  it('is not repeated when auth did not confirm: counted at most once, never twice', async () => {
    const hold = await held();
    auth.finalize = () => Promise.reject(new Error('lost'));
    await meter.settle(hold, USAGE);
    await meter.settle(hold, USAGE);
    expect(holds.state('hlm:job1:a')).toBe(HighlightTokenHoldState.SETTLED);
    // The estimate stays counted until the window resets: never a free call.
    expect(auth.used).toBe(10_000);
  });

  it('does nothing after the hold was given back (a deleted job)', async () => {
    const hold = await held();
    await meter.release(hold);
    await meter.settle(hold, USAGE);
    expect(auth.ledger).toEqual([]);
    expect(auth.used).toBe(0);
  });
});

describe('giving back', () => {
  it('returns the estimate once, however often it is asked', async () => {
    const hold = await held();
    await meter.release(hold);
    await meter.release(hold);
    expect(auth.used).toBe(0);
    expect(auth.calls.filter((call) => call === 'release')).toHaveLength(1);
  });

  it('does not tell auth about a hold auth never confirmed', async () => {
    const created = await holds.create({
      jobId: 'job1',
      userId: 'user1',
      holdKey: 'k',
      requestId: 'k',
      generation: 1,
      estimatedTokens: 10,
    });
    await meter.release({ id: created.id, userId: 'user1', heldTokens: 10 });
    expect(auth.calls).toEqual([]);
  });

  it('gives back every open hold of a deleted job, and only that job', async () => {
    holds.generations.set('job2', 1);
    await held();
    await held({ jobId: 'job2', holdKey: 'hlm:job2:a', requestId: 'hlm:job2:a' });
    expect(await meter.releaseForJob('job1')).toBe(1);
    expect(auth.used).toBe(10_000);
    expect(holds.state('hlm:job1:a')).toBe(HighlightTokenHoldState.RELEASED);
    expect(holds.state('hlm:job2:a')).toBe(HighlightTokenHoldState.OPEN);
    expect(await meter.releaseForJob('job1')).toBe(0);
  });
});

describe('the sweep', () => {
  const later = (ms: number): Date => new Date(Date.now() + ms);

  it('leaves a young hold of a running job alone', async () => {
    await held();
    expect(await meter.sweep(later(HIGHLIGHT_TOKEN_SWEEP_MIN_AGE_MS + 1_000))).toBe(0);
    expect(auth.used).toBe(10_000);
  });

  it('gives back a hold nobody holds any more, and settles one that has a stored record', async () => {
    holds.generations.set('job2', 1);
    await held();
    await held({ jobId: 'job2', holdKey: 'hlm:job2:a', requestId: 'hlm:job2:a' });
    holds.records.set('hlm:job2:a', { jobId: 'job2', ...USAGE });
    expect(await meter.sweep(later(HIGHLIGHT_TOKEN_HOLD_STALE_MS + 1_000))).toBe(2);
    expect(auth.used).toBe(2_500);
    expect(holds.state('hlm:job1:a')).toBe(HighlightTokenHoldState.RELEASED);
    expect(holds.state('hlm:job2:a')).toBe(HighlightTokenHoldState.SETTLED);
  });

  it('gives back the hold of a job that is gone or stopped, without waiting for the age', async () => {
    holds.generations.set('job2', 1);
    holds.jobStatus.set('job2', 'DELETING');
    await held();
    await held({ jobId: 'job2', holdKey: 'hlm:job2:a', requestId: 'hlm:job2:a' });
    holds.generations.delete('job1');
    expect(await meter.sweep(later(HIGHLIGHT_TOKEN_SWEEP_MIN_AGE_MS + 1_000))).toBe(2);
    expect(auth.used).toBe(0);
  });

  it('closes an unconfirmed hold without telling auth, and a half-settled one without repeating it', async () => {
    const created = await holds.create({
      jobId: 'job1',
      userId: 'user1',
      holdKey: 'k',
      requestId: 'k',
      generation: 1,
      estimatedTokens: 10,
    });
    const settling = await held();
    await holds.claimSettling(settling.id, 1, 1);
    expect(created.state).toBe(HighlightTokenHoldState.PENDING);
    await meter.sweep(later(HIGHLIGHT_TOKEN_HOLD_STALE_MS + 1_000));
    expect(holds.state('k')).toBe(HighlightTokenHoldState.RELEASED);
    expect(holds.state('hlm:job1:a')).toBe(HighlightTokenHoldState.SETTLED);
    expect(auth.calls.filter((call) => call !== 'windows' && call !== 'reserve')).toEqual([]);
  });
});

describe('the monthly money limit reached while a job runs (REQ-QUOTA-001)', () => {
  it('pauses once, charges nothing twice, and holds again in the next month', async () => {
    const first = await held();
    await meter.settle(first, USAGE);
    const next = { holdKey: 'hlm:job1:b', requestId: 'hlm:job1:b' };
    auth.moneyReached = true;

    expect((await meter.reserve(input(next))).kind).toBe(HighlightTokenReserveKind.EMPTY);
    await meter.sweep(new Date(Date.now() + HIGHLIGHT_TOKEN_HOLD_STALE_MS + 1_000));

    // The finished call stays counted once; the refused one was never held or counted.
    expect(auth.calls.filter((call) => call === 'reserve')).toHaveLength(1);
    expect(auth.ledger).toHaveLength(1);
    expect(auth.used).toBe(USAGE.inputTokens + USAGE.outputTokens);

    auth.moneyReached = false;
    holds.generations.set('job1', 2);
    const again = await held(next);
    await meter.settle(again, USAGE);

    expect(auth.ledger).toHaveLength(2);
    expect(auth.used).toBe(2 * (USAGE.inputTokens + USAGE.outputTokens));
  });
});
