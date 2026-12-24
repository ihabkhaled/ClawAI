import { BreakerDecision } from '../../../common/enums/breaker-decision.enum';
import { CallEffect } from '../../../common/enums/call-effect.enum';
import { InvokeErrorCode } from '../../../common/enums/invoke-error-code.enum';
import { InvokeOutcome } from '../../../common/enums/invoke-outcome.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { internalInvokeBodySchema } from '../../runtime/dto/internal-plugin.dto';
import { ConsentGateManager } from '../../runtime/managers/consent-gate.manager';
import { ToolArgumentsManager } from '../../runtime/managers/tool-arguments.manager';
import { PluginInvokeService } from '../../runtime/services/plugin-invoke.service';
import { builtinTarget, INSTALL } from '../../runtime/__tests__/runtime-fixtures';
import { RunLedgerManager } from '../managers/run-ledger.manager';
import { RunClaimState } from '../../../generated/prisma';
import { MemoryRunLedger } from './memory-run-ledger';

/**
 * Finding B1: "a fan-out run executes a WRITE once per lane". Through the real invoke service and the real ledger
 * manager (the table is the in-memory twin), with an "Always" grant on a WRITE tool so no card stands in the way,
 * four lanes that word the same change differently, a fallback model, an escalation tier and a redelivered event
 * write exactly once, and a deliberate second change from the same loop still runs.
 */

const USER = 'user-ledger';
const OTHER_USER = 'user-other';
const SETTINGS = {
  userServersEnabled: true,
  requireApproval: false,
  callTimeoutMs: 30_000,
  maxResultBytes: 262_144,
  ratePerMinute: 60,
  concurrentPerUser: 5,
  askBeforeRead: false,
};
const LEDGER_SETTINGS = {
  retentionMs: 60_000,
  waitMs: 2000,
  staleMs: 120_000,
  replayMaxBytes: 4000,
};
const SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' }, body: { type: 'string' } },
  additionalProperties: false,
};

let counter = 0;
const nextCall = (): string => `chat-call-${String((counter += 1)).padStart(6, '0')}`;
const signal = (): AbortSignal => new AbortController().signal;
const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

type Ended = {
  outcome: InvokeOutcome;
  text: string;
  errorCode: InvokeErrorCode | null;
  serverFault: boolean;
  truncated: boolean;
  effect?: CallEffect;
};

type Rig = ReturnType<typeof build>;

function build(options: { risk?: RiskLevel; granted?: boolean; flow?: unknown } = {}) {
  const store = new MemoryRunLedger();
  const target = builtinTarget({
    slug: 'tracker',
    toolName: 'create_issue',
    title: 'Create an issue',
    riskLevel: options.risk ?? RiskLevel.WRITE,
    consentGranted: options.granted ?? true,
    inputSchema: SCHEMA,
    timeoutMs: 10_000,
    maxResultBytes: 16_384,
  });
  let executed = 0;
  const execute = vi.fn(async (): Promise<Ended> => {
    executed += 1;
    const mine = executed;
    await pause(20);
    return {
      outcome: InvokeOutcome.OK,
      text: `created issue number ${String(mine)}`,
      errorCode: null,
      serverFault: false,
      truncated: false,
    };
  });
  const audited: Array<{
    userId: string;
    callId: string;
    status: string;
    errorCode: string | null;
  }> = [];
  const audit = {
    record: vi.fn((row: (typeof audited)[number]) => {
      audited.push(row);
      return Promise.resolve();
    }),
    alreadyRecorded: (userId: string, callId: string) =>
      Promise.resolve(audited.some((row) => row.userId === userId && row.callId === callId)),
  };
  const quota = {
    reserve: vi.fn().mockResolvedValue({ allowed: true, reservationId: 'hold-1' }),
    settle: vi.fn().mockResolvedValue(undefined),
  };
  const ledgerSettings = { load: vi.fn().mockResolvedValue(LEDGER_SETTINGS) };
  const ledger = new RunLedgerManager(store as never, ledgerSettings as never);
  const service = new PluginInvokeService(
    { resolve: vi.fn().mockResolvedValue({ target, blocked: null }) } as never,
    { assertAllowed: vi.fn().mockResolvedValue(undefined) } as never,
    new ToolArgumentsManager(),
    new ConsentGateManager(),
    { load: vi.fn().mockResolvedValue(SETTINGS) } as never,
    { acquire: vi.fn().mockResolvedValue({ ok: true, release: vi.fn() }) } as never,
    quota as never,
    { execute } as never,
    { execute } as never,
    {
      admit: vi.fn().mockResolvedValue(BreakerDecision.ALLOW),
      succeeded: vi.fn(),
      failed: vi.fn(),
    } as never,
    audit as never,
    options.flow as never,
    ledger,
  );
  return { service, store, execute, audited, quota, ledgerSettings, ledger };
}

/** The body chat-service sends, validated by the real internal schema (so a bad field name fails here). */
function body(
  userId: string,
  run: { id: string; owner: string; ordinal: number } | undefined,
  args: Record<string, unknown>,
  more: Record<string, unknown> = {},
) {
  const parsed = internalInvokeBodySchema.parse({
    userId,
    installId: INSTALL,
    toolName: 'create_issue',
    args,
    callId: nextCall(),
    surface: 'compare',
    conversationId: 'thread-1',
    messageId: 'msg-1',
    tainted: false,
    ...(run === undefined ? {} : { run }),
    ...more,
  });
  const { userId: _owner, ...call } = parsed;
  return call;
}

const call = (rig: Rig, userId: string, parsedBody: ReturnType<typeof body>) =>
  rig.service.invoke(userId, parsedBody as never, signal());

describe('the run ledger on the invoke path (finding B1)', () => {
  it('four Compare lanes with different wording and an "Always" grant write ONCE', async () => {
    const rig = build();
    const run = 'run-compare-1';
    const wordings = [
      'Fix the login page',
      'Login is broken',
      'Repair sign-in',
      'Bug: login fails',
    ];

    const answers = await Promise.all(
      wordings.map((title, lane) =>
        call(
          rig,
          USER,
          body(USER, { id: run, owner: `lane-${String(lane)}`, ordinal: 0 }, { title }),
        ),
      ),
    );

    expect(rig.execute).toHaveBeenCalledTimes(1);
    expect(rig.quota.reserve).toHaveBeenCalledTimes(1);
    for (const answer of answers) {
      expect(answer.status).toBe(InvokeOutcome.OK);
      expect(answer.content).toContain('created issue number 1');
    }
    const replayed = rig.audited.filter((row) => row.errorCode === InvokeErrorCode.RUN_REPLAYED);
    expect(replayed).toHaveLength(3);
    expect(rig.audited).toHaveLength(4);
  });

  it('a fallback model, an escalation tier and a redelivered event do not write again', async () => {
    const rig = build();
    const run = 'run-chat-1';
    const first = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'model-1', ordinal: 0 }, { title: 'A' }),
    );
    expect(first.status).toBe(InvokeOutcome.OK);

    // The first model failed on its next round: the next candidate starts a new loop on the same request.
    const fallback = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'model-2', ordinal: 0 }, { title: 'B' }),
    );
    // A later escalation tier shares the context, so it asks again under yet another loop.
    const tier = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'tier-2', ordinal: 0 }, { title: 'C' }),
    );
    // The same event delivered again: a fresh loop id and fresh call ids, the same request.
    const redelivered = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'redelivery-1', ordinal: 0 }, { title: 'A' }),
    );

    expect(rig.execute).toHaveBeenCalledTimes(1);
    for (const answer of [fallback, tier, redelivered]) {
      expect(answer.status).toBe(InvokeOutcome.OK);
      expect(answer.content).toContain('created issue number 1');
      expect(answer.content).toContain('not made again');
    }
  });

  it('two deliberate changes from the SAME loop both run; another lane only ever replays', async () => {
    const rig = build();
    const run = 'run-two-issues';
    const one = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-a', ordinal: 0 }, { title: 'First' }),
    );
    const two = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-a', ordinal: 1 }, { title: 'Second' }),
    );
    const otherLane = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 0 }, { title: 'First?' }),
    );
    const otherLaneSecond = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 1 }, { title: 'Second?' }),
    );
    const otherLaneThird = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 2 }, { title: 'Third?' }),
    );

    expect(rig.execute).toHaveBeenCalledTimes(2);
    expect(one.content).toContain('created issue number 1');
    expect(two.content).toContain('created issue number 2');
    expect(otherLane.content).toContain('created issue number 1');
    expect(otherLaneSecond.content).toContain('created issue number 2');
    // Past what the owner made, the latest of the owner's is what a replay can say; nothing new runs.
    expect(otherLaneThird.content).toContain('created issue number 2');
  });

  it('a new request, another user and an expired claim each write on their own', async () => {
    const rig = build();
    await call(rig, USER, body(USER, { id: 'run-x', owner: 'l1', ordinal: 0 }, { title: 'a' }));
    await call(rig, USER, body(USER, { id: 'run-y', owner: 'l1', ordinal: 0 }, { title: 'a' }));
    await call(
      rig,
      OTHER_USER,
      body(OTHER_USER, { id: 'run-x', owner: 'l1', ordinal: 0 }, { title: 'a' }),
    );
    expect(rig.execute).toHaveBeenCalledTimes(3);

    for (const row of rig.store.rows.values()) {
      if (row.runId === 'run-x' && row.userId === USER) row.expiresAt = new Date(Date.now() - 1000);
    }
    await call(rig, USER, body(USER, { id: 'run-x', owner: 'l2', ordinal: 0 }, { title: 'a' }));
    expect(rig.execute).toHaveBeenCalledTimes(4);
  });

  it('a lane that arrives while the first call is still running waits and gets its result, sending nothing', async () => {
    const rig = build();
    const run = 'run-wait';
    const slow = call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-a', ordinal: 0 }, { title: 'x' }),
    );
    await pause(5);
    const late = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 0 }, { title: 'y' }),
    );
    await slow;
    expect(rig.execute).toHaveBeenCalledTimes(1);
    expect(late.content).toContain('created issue number 1');
  });

  it('never repeats a call whose end is not known (a timeout) and says so', async () => {
    const rig = build();
    rig.execute.mockImplementationOnce(async () => ({
      outcome: InvokeOutcome.TIMEOUT,
      text: 'The tool took too long and was stopped.',
      errorCode: InvokeErrorCode.TIMED_OUT,
      serverFault: true,
      truncated: false,
    }));
    const run = 'run-timeout';
    const first = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-a', ordinal: 0 }, { title: 'x' }),
    );
    const second = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 0 }, { title: 'y' }),
    );
    expect(first.status).toBe(InvokeOutcome.TIMEOUT);
    expect(second).toMatchObject({
      status: InvokeOutcome.ERROR,
      errorCode: InvokeErrorCode.RUN_OUTCOME_UNKNOWN,
    });
    expect(second.content).toContain('not known');
    expect(rig.execute).toHaveBeenCalledTimes(1);
  });

  it('a claim left CLAIMED past the stale time (a crash after the send) is answered "unknown", never repeated', async () => {
    const rig = build();
    const run = 'run-crash';
    // The first process claimed, sent, and died: a CLAIMED row with no outcome.
    await rig.ledger.claim({
      userId: USER,
      run: { id: run, owner: 'dead-loop', ordinal: 0 },
      targetKey: INSTALL,
      toolName: 'create_issue',
      callId: 'chat-call-dead-0001',
    });
    for (const row of rig.store.rows.values()) row.createdAt = new Date(Date.now() - 10 * 60_000);

    const answer = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'redelivery', ordinal: 0 }, { title: 'x' }),
    );

    expect(answer).toMatchObject({
      status: InvokeOutcome.ERROR,
      errorCode: InvokeErrorCode.RUN_OUTCOME_UNKNOWN,
    });
    expect(rig.execute).not.toHaveBeenCalled();
    expect([...rig.store.rows.values()].every((row) => row.state === RunClaimState.SETTLED)).toBe(
      true,
    );
  });

  it('answers "still running" when the first call outlasts the wait bound, without repeating it', async () => {
    const rig = build();
    rig.ledgerSettings.load.mockResolvedValue({ ...LEDGER_SETTINGS, waitMs: 300 });
    const run = 'run-hung';
    await rig.ledger.claim({
      userId: USER,
      run: { id: run, owner: 'hung-loop', ordinal: 0 },
      targetKey: INSTALL,
      toolName: 'create_issue',
      callId: 'chat-call-hung-0001',
    });
    const answer = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 0 }, { title: 'x' }),
    );
    expect(answer).toMatchObject({
      status: InvokeOutcome.ERROR,
      errorCode: InvokeErrorCode.RUN_IN_PROGRESS,
    });
    expect(rig.execute).not.toHaveBeenCalled();
  });

  it('a call that never left (quota refused, no credential) frees the claim for another lane', async () => {
    const rig = build();
    rig.quota.reserve.mockResolvedValueOnce({
      allowed: false,
      errorCode: InvokeErrorCode.CALLS_EXHAUSTED,
      detail: null,
    });
    const run = 'run-refused';
    const refused = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-a', ordinal: 0 }, { title: 'x' }),
    );
    expect(refused.status).toBe(InvokeOutcome.QUOTA_EXCEEDED);
    expect(rig.store.rows.size).toBe(0);

    const next = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 0 }, { title: 'y' }),
    );
    expect(next.status).toBe(InvokeOutcome.OK);
    expect(rig.execute).toHaveBeenCalledTimes(1);

    rig.execute.mockImplementationOnce(async () => ({
      outcome: InvokeOutcome.BLOCKED,
      text: 'The credential for this server is missing.',
      errorCode: InvokeErrorCode.CREDENTIAL_UNREADABLE,
      serverFault: false,
      truncated: false,
    }));
    const run2 = 'run-no-credential';
    await call(rig, USER, body(USER, { id: run2, owner: 'lane-a', ordinal: 0 }, { title: 'x' }));
    expect([...rig.store.rows.values()].filter((row) => row.runId === run2)).toHaveLength(0);
  });

  it('refuses the change when the ledger cannot be read: nothing is made unguarded', async () => {
    const rig = build();
    rig.store.failing = true;
    const answer = await call(
      rig,
      USER,
      body(USER, { id: 'run-down', owner: 'lane-a', ordinal: 0 }, { title: 'x' }),
    );
    expect(answer).toMatchObject({
      status: InvokeOutcome.ERROR,
      errorCode: InvokeErrorCode.RUN_LEDGER_UNAVAILABLE,
    });
    expect(rig.execute).not.toHaveBeenCalled();
  });

  it('leaves a READ call and a call with no run id (the coding agent, the user route) as they were', async () => {
    const reads = build({ risk: RiskLevel.READ, granted: false });
    await call(
      reads,
      USER,
      body(USER, { id: 'run-read', owner: 'l1', ordinal: 0 }, { title: 'x' }),
    );
    await call(
      reads,
      USER,
      body(USER, { id: 'run-read', owner: 'l2', ordinal: 0 }, { title: 'x' }),
    );
    expect(reads.execute).toHaveBeenCalledTimes(2);
    expect(reads.store.rows.size).toBe(0);

    const plain = build();
    await call(plain, USER, body(USER, undefined, { title: 'x' }));
    await call(plain, USER, body(USER, undefined, { title: 'x' }));
    expect(plain.execute).toHaveBeenCalledTimes(2);
    expect(plain.store.rows.size).toBe(0);
  });

  it('asks no card of a lane whose change another lane already made (nothing to approve twice)', async () => {
    const flow = {
      review: vi.fn().mockResolvedValue({ redeemed: false, extraGrant: false, refusal: null }),
      open: vi.fn(),
    };
    const rig = build({ granted: false, flow });
    const run = 'run-ask';
    // Lane A was approved earlier (the approval is spent on its resumed call): it claims and runs.
    flow.review.mockResolvedValueOnce({ redeemed: true, extraGrant: false, refusal: null });
    await call(rig, USER, body(USER, { id: run, owner: 'lane-a', ordinal: 0 }, { title: 'x' }));
    expect(rig.execute).toHaveBeenCalledTimes(1);

    const late = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 0 }, { title: 'other words' }),
    );

    expect(late.status).toBe(InvokeOutcome.OK);
    expect(late.content).toContain('created issue number 1');
    expect(flow.open).not.toHaveBeenCalled();
    expect(rig.execute).toHaveBeenCalledTimes(1);
  });

  it('keeps no result text for a zero-retention turn, and says so in the replay', async () => {
    const rig = build();
    const run = 'run-zero';
    await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-a', ordinal: 0 }, { title: 'x' }, { zeroRetention: true }),
    );
    for (const row of rig.store.rows.values()) expect(row.content).toBeNull();
    const replay = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 0 }, { title: 'y' }, { zeroRetention: true }),
    );
    expect(replay.content).toContain('result was not kept');
    expect(rig.execute).toHaveBeenCalledTimes(1);
  });

  it('stores no tool arguments in the ledger', async () => {
    const rig = build();
    await call(
      rig,
      USER,
      body(
        USER,
        { id: 'run-args', owner: 'lane-a', ordinal: 0 },
        { title: 'PRIVATE-TITLE-TEXT', body: 'PRIVATE-BODY-TEXT' },
      ),
    );
    expect(JSON.stringify([...rig.store.rows.values()])).not.toContain('PRIVATE');
  });

  it('rejects a malformed run field at the door', () => {
    expect(() => body(USER, { id: '', owner: 'x', ordinal: 0 }, {})).toThrow();
    expect(() => body(USER, { id: 'r', owner: 'x', ordinal: -1 }, {})).toThrow();
  });
});

describe('a change whose effect is not known (finding N4)', () => {
  const failed = (
    outcome: InvokeOutcome,
    errorCode: InvokeErrorCode,
    effect?: CallEffect,
  ): Ended => ({
    outcome,
    text: 'it failed in some way',
    errorCode,
    serverFault: true,
    truncated: false,
    ...(effect === undefined ? {} : { effect }),
  });

  it.each([
    ['our timeout', InvokeOutcome.TIMEOUT, InvokeErrorCode.TIMED_OUT, CallEffect.UNKNOWN],
    [
      'an oversized answer',
      InvokeOutcome.ERROR,
      InvokeErrorCode.RESULT_TOO_LARGE,
      CallEffect.UNKNOWN,
    ],
    [
      'a connection cut after the send',
      InvokeOutcome.ERROR,
      InvokeErrorCode.TOOL_FAILED,
      CallEffect.UNKNOWN,
    ],
    ['an adapter that crashed', InvokeOutcome.ERROR, InvokeErrorCode.ADAPTER_FAILED, undefined],
  ])(
    '%s answers RUN_OUTCOME_UNKNOWN, stores the claim as unknown and is never repeated',
    async (_name, outcome, code, effect) => {
      const rig = build();
      rig.execute.mockImplementationOnce(async () => failed(outcome, code, effect));
      const run = 'run-unknown-effect';

      const first = await call(
        rig,
        USER,
        body(USER, { id: run, owner: 'lane-a', ordinal: 0 }, { title: 'x' }),
      );
      const second = await call(
        rig,
        USER,
        body(USER, { id: run, owner: 'lane-b', ordinal: 0 }, { title: 'y' }),
      );

      expect(first.errorCode).toBe(InvokeErrorCode.RUN_OUTCOME_UNKNOWN);
      expect(first.content).toContain('not known');
      expect(first.content).not.toContain('did not run');
      expect(second.errorCode).toBe(InvokeErrorCode.RUN_OUTCOME_UNKNOWN);
      const rows = [...rig.store.rows.values()];
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ unknown: true, state: RunClaimState.SETTLED });
      expect(rig.execute).toHaveBeenCalledTimes(1);
    },
  );

  it('a failure that surely happened before the send stays a known failure and frees the claim', async () => {
    const rig = build();
    rig.execute.mockImplementationOnce(async () =>
      failed(InvokeOutcome.ERROR, InvokeErrorCode.TOOL_FAILED, CallEffect.NOT_SENT),
    );
    const run = 'run-not-sent';

    const first = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-a', ordinal: 0 }, { title: 'x' }),
    );

    expect(first.errorCode).toBe(InvokeErrorCode.TOOL_FAILED);
    expect(rig.store.rows.size).toBe(0);
    const next = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 0 }, { title: 'y' }),
    );
    expect(next.status).toBe(InvokeOutcome.OK);
    expect(rig.execute).toHaveBeenCalledTimes(2);
  });

  it('a failure the platform itself reported is a known failure, kept and replayed as it is', async () => {
    const rig = build();
    rig.execute.mockImplementationOnce(async () =>
      failed(InvokeOutcome.ERROR, InvokeErrorCode.TOOL_FAILED),
    );
    const run = 'run-known';

    const first = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-a', ordinal: 0 }, { title: 'x' }),
    );
    const second = await call(
      rig,
      USER,
      body(USER, { id: run, owner: 'lane-b', ordinal: 0 }, { title: 'y' }),
    );

    expect(first.errorCode).toBe(InvokeErrorCode.TOOL_FAILED);
    expect(second.errorCode).toBe(InvokeErrorCode.TOOL_FAILED);
    expect([...rig.store.rows.values()][0]?.unknown).toBe(false);
    expect(rig.execute).toHaveBeenCalledTimes(1);
  });

  it('a call with no run id (the coding agent route) is told the same, though no claim is kept', async () => {
    const rig = build();
    rig.execute.mockImplementationOnce(async () =>
      failed(InvokeOutcome.TIMEOUT, InvokeErrorCode.TIMED_OUT, CallEffect.UNKNOWN),
    );

    const answer = await call(rig, USER, body(USER, undefined, { title: 'x' }));

    expect(answer.errorCode).toBe(InvokeErrorCode.RUN_OUTCOME_UNKNOWN);
    expect(rig.store.rows.size).toBe(0);
  });

  it('the service deadline itself is an unknown effect for a change', async () => {
    vi.useFakeTimers();
    try {
      const rig = build();
      rig.execute.mockImplementationOnce(() => new Promise<Ended>(() => undefined));
      const pending = call(
        rig,
        USER,
        body(USER, { id: 'run-hard', owner: 'lane-a', ordinal: 0 }, { title: 'x' }),
      );
      await vi.advanceTimersByTimeAsync(20_000);
      const answer = await pending;

      expect(answer.status).toBe(InvokeOutcome.TIMEOUT);
      expect(answer.errorCode).toBe(InvokeErrorCode.RUN_OUTCOME_UNKNOWN);
      expect([...rig.store.rows.values()][0]?.unknown).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a READ call keeps its own codes: nothing was changed, so nothing is unknown', async () => {
    const rig = build({ risk: RiskLevel.READ, granted: false });
    rig.execute.mockImplementationOnce(async () =>
      failed(InvokeOutcome.TIMEOUT, InvokeErrorCode.TIMED_OUT, CallEffect.UNKNOWN),
    );
    rig.execute.mockImplementationOnce(async () =>
      failed(InvokeOutcome.ERROR, InvokeErrorCode.RESULT_TOO_LARGE, CallEffect.UNKNOWN),
    );

    const timedOut = await call(
      rig,
      USER,
      body(USER, { id: 'run-read-1', owner: 'l', ordinal: 0 }, { title: 'x' }),
    );
    const tooLarge = await call(
      rig,
      USER,
      body(USER, { id: 'run-read-2', owner: 'l', ordinal: 0 }, { title: 'x' }),
    );

    expect(timedOut.errorCode).toBe(InvokeErrorCode.TIMED_OUT);
    expect(tooLarge.errorCode).toBe(InvokeErrorCode.RESULT_TOO_LARGE);
  });
});
