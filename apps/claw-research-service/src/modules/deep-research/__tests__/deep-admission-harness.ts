import { randomUUID } from 'node:crypto';

import {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  type DeepResearchAdmissionResult,
  type DeepResearchAllowanceSnapshot,
  DeepResearchJobOrigin,
  DeepResearchJobSize,
  DeepResearchSettlement,
  type DeepResearchSettleRequest,
} from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import { NO_UNIT_COSTS } from '../../governance/constants/research-governance.constants';
import {
  DEEP_JOB_ADMITTING_STAGE,
  DEEP_JOB_RELEASING_STAGE,
} from '../constants/deep-admission.constants';
import { DEEP_JOB_DEFAULT_SETTINGS } from '../constants/deep-research.constants';
import { DeepAllowanceUnknownRequestError } from '../errors/deep-allowance-unknown-request.error';
import { DeepAllowanceRequestReleasedError } from '../errors/deep-allowance-request-released.error';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { DeepJobEndManager } from '../managers/deep-job-end.manager';
import { DeepAdmissionLimitsService } from '../services/deep-admission-limits.service';
import { DeepJobSettlementLoopService } from '../services/deep-job-settlement-loop.service';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DeepResearchAdmissionService } from '../services/deep-research-admission.service';
import type { DeepJobStartRequest } from '../types/deep-admission.types';
import type {
  DeepJobActivation,
  DeepJobOpenDecision,
  DeepJobOpenResult,
  DeepJobUsage,
  DeepJobUsageWindow,
} from '../types/deep-research.types';
import { makeJob } from './deep-research-harness';

const PENDING = [DEEP_JOB_ADMITTING_STAGE, DEEP_JOB_RELEASING_STAGE];
const ACTIVE: string[] = [
  ResearchJobStatus.QUEUED,
  ResearchJobStatus.RUNNING,
  ResearchJobStatus.WRITING,
];

/** The repository's admission rules in memory: one lock, unique request key, pending rows, conditional activation. */
export class FakeAdmissionStore {
  readonly rows: Map<string, ResearchJob> = new Map();
  private counter = 0;
  /** Throws once on the next `activate`, to stand in for a process that dies after auth-service said yes. */
  dieOnNextActivate = false;

  /** Rows an owner may see. */
  visible = (): ResearchJob[] =>
    [...this.rows.values()].filter((row) => !PENDING.includes(row.stage ?? ''));

  all = (): ResearchJob[] => [...this.rows.values()];

  addFinished(overrides: Partial<ResearchJob> = {}): ResearchJob {
    this.counter += 1;
    const job = makeJob({
      id: `old-${String(this.counter)}`,
      runId: `old-run-${String(this.counter)}`,
      status: ResearchJobStatus.CANCELLED,
      finishedAt: new Date(),
      ...overrides,
    });
    this.rows.set(job.id, job);
    return job;
  }

  usage = async (window: DeepJobUsageWindow): Promise<DeepJobUsage> => this.usageOf(window);

  private usageOf(window: DeepJobUsageWindow): DeepJobUsage {
    const mine = this.all().filter((row) => row.userId === window.userId);
    return {
      userActive: mine.filter((row) => ACTIVE.includes(row.status)).length,
      queued: this.all().filter((row) => row.status === ResearchJobStatus.QUEUED).length,
      jobsToday: 0,
      userStartsToday: mine.filter((row) => row.createdAt >= window.dayStart).length,
      queuedFree: 0,
      platformCommittedMicroUsd: 0,
      userMonthSpentMicroUsd: 0,
    };
  }

  queuedOrder = async (): Promise<string[]> =>
    this.visible()
      .filter((row) => row.status === ResearchJobStatus.QUEUED)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((row) => row.id);

  runningCount = async (): Promise<number> =>
    this.all().filter((row) => row.status === ResearchJobStatus.RUNNING).length;

  findByRequestKey = async (key: string): Promise<ResearchJob | null> =>
    this.all().find((row) => row.requestKey === key) ?? null;

  findById = async (id: string): Promise<ResearchJob | null> => this.rows.get(id) ?? null;

  /** Atomic like the database lock: no await between the read and the write. */
  openPending = async (
    window: DeepJobUsageWindow,
    requestKey: string,
    decide: (usage: DeepJobUsage) => DeepJobOpenDecision,
  ): Promise<DeepJobOpenResult> => {
    const existing = this.all().find((row) => row.requestKey === requestKey);
    if (existing !== undefined) {
      return { refusal: null, job: existing, existing: true };
    }
    const decision = decide(this.usageOf(window));
    if (decision.refusal !== null) {
      return { refusal: decision.refusal, job: null, existing: false };
    }
    const { input } = decision;
    this.counter += 1;
    const job = makeJob({
      id: `job-${String(this.counter)}`,
      runId: `run-${String(this.counter)}`,
      userId: input.userId,
      origin: input.origin,
      startedByAdmin: input.startedByAdmin,
      requestKey,
      topic: input.topic,
      questions: input.questions,
      stage: DEEP_JOB_ADMITTING_STAGE,
      status: ResearchJobStatus.QUEUED,
      maxQueries: input.caps.maxQueries,
      maxPages: input.caps.maxPages,
      maxMinutes: input.caps.maxMinutes,
      reportProvider: input.reportProvider,
      reportModel: input.reportModel,
      chatUserMessageId: input.chatUserMessageId,
      createdAt: input.now,
      nextRunAt: new Date('2999-12-31T00:00:00.000Z'),
    });
    this.rows.set(job.id, job);
    return { refusal: null, job, existing: false };
  };

  activate = async (input: DeepJobActivation): Promise<boolean> => {
    if (this.dieOnNextActivate) {
      this.dieOnNextActivate = false;
      throw new Error('process died');
    }
    const job = this.rows.get(input.jobId);
    if (job === undefined || job.stage !== DEEP_JOB_ADMITTING_STAGE) {
      return false;
    }
    this.rows.set(job.id, {
      ...job,
      stage: null,
      billing: input.billing,
      size: input.size,
      priceMicroUsd: BigInt(input.priceMicroUsd),
      maxQueries: input.caps.maxQueries,
      maxPages: input.caps.maxPages,
      maxMinutes: input.caps.maxMinutes,
      maxCostMicroUsd:
        input.caps.maxCostMicroUsd === null ? null : BigInt(input.caps.maxCostMicroUsd),
      pricePolicyVersion: input.pricePolicyVersion,
      ...(input.reportRetentionDays === undefined
        ? {}
        : { reportRetentionDays: input.reportRetentionDays }),
      nextRunAt: input.now,
    } as ResearchJob);
    return true;
  };

  discardPending = async (id: string): Promise<boolean> => {
    const job = this.rows.get(id);
    if (job === undefined || !PENDING.includes(job.stage ?? '')) {
      return false;
    }
    this.rows.delete(id);
    return true;
  };

  claimStalePending = async (before: Date, take: number): Promise<ResearchJob[]> => {
    const stale = this.all()
      .filter((row) => PENDING.includes(row.stage ?? '') && row.createdAt < before)
      .slice(0, take);
    const claimed: ResearchJob[] = [];
    for (const row of stale) {
      if (row.stage === DEEP_JOB_RELEASING_STAGE) {
        claimed.push(row);
      } else {
        this.rows.set(row.id, { ...row, stage: DEEP_JOB_RELEASING_STAGE });
        claimed.push(row);
      }
    }
    return claimed;
  };

  unsettled = async (take: number): Promise<ResearchJob[]> =>
    this.all()
      .filter((row) => !ACTIVE.includes(row.status) && row.settledAt === null)
      .sort(
        (a, b) =>
          (a.leaseUntil?.getTime() ?? -1) - (b.leaseUntil?.getTime() ?? -1) ||
          (a.finishedAt?.getTime() ?? 0) - (b.finishedAt?.getTime() ?? 0),
      )
      .slice(0, take);

  noteSettleTry = async (id: string, now: Date): Promise<void> => {
    const job = this.rows.get(id);
    if (job?.settledAt === null) {
      this.rows.set(id, { ...job, leaseUntil: now });
    }
  };

  oldestUnsettledSince = async (): Promise<Date | null> =>
    this.all()
      .filter((row) => !ACTIVE.includes(row.status) && row.settledAt === null)
      .map((row) => row.finishedAt ?? row.createdAt)
      .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;

  markSettled = async (id: string, now: Date): Promise<boolean> => {
    const job = this.rows.get(id);
    if (job === undefined || job.settledAt !== null) {
      return false;
    }
    this.rows.set(id, { ...job, settledAt: now });
    return true;
  };

  /** A worker (or a cancel) ends the job. */
  end(id: string, patch: Partial<ResearchJob>): ResearchJob {
    const job = this.rows.get(id);
    if (job === undefined) {
      throw new Error(`no job ${id}`);
    }
    const next = { ...job, finishedAt: new Date(), ...patch } as ResearchJob;
    this.rows.set(id, next);
    return next;
  }
}

export type AllowanceState = {
  limit: number | null;
  used: number;
  priceMicroUsd: number;
  creditMicroUsd: number;
  size: DeepResearchJobSize;
  exempt: boolean;
  refuseWith: DeepResearchAdmissionReason | null;
};

/**
 * auth-service as CONTRACTS section 3 describes it: `admit` is idempotent on (user, request id) and holds at
 * most once; `settle` is idempotent and the first settlement wins. `effects` counts what really happened, so a
 * test can prove "never two holds, never two charges" whatever the call count.
 */
type AdmitInput = {
  userId: string;
  requestId: string;
  confirmedPaid: boolean;
  budgetMicroUsd?: number;
  pricePolicyVersion?: number;
};

export class FakeAllowance {
  readonly state: AllowanceState = {
    limit: 5,
    used: 0,
    priceMicroUsd: 1_000_000,
    creditMicroUsd: 5_000_000,
    size: DeepResearchJobSize.STANDARD,
    exempt: false,
    refuseWith: null,
  };
  readonly decisions = new Map<string, DeepResearchAdmissionResult>();
  readonly settlements = new Map<string, DeepResearchSettlement>();
  readonly admitCalls: AdmitInput[] = [];
  readonly settleCalls: DeepResearchSettleRequest[] = [];
  /** Real holds made. */
  holds = 0;
  failAdmit = 0;
  failSettle = 0;
  /** Request ids auth-service refuses for good (a 4xx for that one job, not an outage). */
  readonly refuseFor = new Set<string>();
  releasedIds = new Set<string>();
  /** Runs after `admit` held and before its answer is returned: the answer is slow. */
  afterHold: (() => Promise<void>) | null = null;
  /** auth-service has no admission for the request: a CONSUME answers 404. */
  unknownOnConsume = false;
  failSnapshot = false;
  /** Fail the next `admit` AFTER it held (the answer is lost on the way back). */
  loseNextAnswer = false;
  /** Change the price after the snapshot was read, before `admit` decides. */
  priceMovesTo: number | null = null;

  private result(
    outcome: DeepResearchAdmissionOutcome,
    reason: DeepResearchAdmissionReason | null,
  ): DeepResearchAdmissionResult {
    const { limit, used, priceMicroUsd, creditMicroUsd, size } = this.state;
    return {
      outcome,
      reason,
      size,
      priceMicroUsd,
      limit,
      used,
      remaining: limit === null ? null : Math.max(0, limit - used),
      creditAvailableMicroUsd: creditMicroUsd,
    };
  }

  admit = vi.fn(async (input: AdmitInput) => {
    this.admitCalls.push(input);
    if (this.releasedIds.has(input.requestId)) {
      throw new DeepAllowanceRequestReleasedError(input.requestId);
    }
    if (this.failAdmit > 0) {
      this.failAdmit -= 1;
      throw new DeepAllowanceUnavailableError('no answer');
    }
    if (this.priceMovesTo !== null) {
      this.state.priceMicroUsd = this.priceMovesTo;
      this.priceMovesTo = null;
    }
    const key = `${input.userId}:${input.requestId}`;
    const held = this.decisions.get(key);
    if (held !== undefined) {
      return held;
    }
    const decision = this.decide(input.confirmedPaid);
    if (
      decision.outcome === DeepResearchAdmissionOutcome.INCLUDED ||
      decision.outcome === DeepResearchAdmissionOutcome.PAID
    ) {
      this.holds += 1;
      this.state.used += 1;
      this.decisions.set(key, decision);
    }
    if (this.afterHold !== null) {
      const run = this.afterHold;
      this.afterHold = null;
      await run();
    }
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      throw new DeepAllowanceUnavailableError('answer lost');
    }
    return decision;
  });

  private decide(confirmedPaid: boolean): DeepResearchAdmissionResult {
    const { limit, used, priceMicroUsd, creditMicroUsd, exempt, refuseWith } = this.state;
    if (refuseWith !== null) {
      return this.result(DeepResearchAdmissionOutcome.REFUSED, refuseWith);
    }
    if (exempt) {
      return this.result(DeepResearchAdmissionOutcome.EXEMPT, null);
    }
    if (limit === null || used < limit) {
      return this.result(DeepResearchAdmissionOutcome.INCLUDED, null);
    }
    if (creditMicroUsd < priceMicroUsd) {
      return this.result(
        DeepResearchAdmissionOutcome.REFUSED,
        DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT,
      );
    }
    return this.result(
      confirmedPaid
        ? DeepResearchAdmissionOutcome.PAID
        : DeepResearchAdmissionOutcome.NEEDS_CONSENT,
      null,
    );
  }

  settle = vi.fn(async (input: DeepResearchSettleRequest) => {
    this.settleCalls.push(input);
    if (this.failSettle > 0) {
      this.failSettle -= 1;
      throw new DeepAllowanceUnavailableError('no answer');
    }
    if (this.refuseFor.has(input.requestId)) {
      throw new DeepAllowanceUnavailableError('refused', false);
    }
    if (this.unknownOnConsume && input.settlement === DeepResearchSettlement.CONSUME) {
      throw new DeepAllowanceUnknownRequestError(input.requestId);
    }
    const key = `${input.userId}:${input.requestId}`;
    if (!this.settlements.has(key)) {
      this.settlements.set(key, input.settlement);
    }
  });

  allowance = vi.fn(async (): Promise<DeepResearchAllowanceSnapshot> => {
    if (this.failSnapshot) {
      throw new DeepAllowanceUnavailableError('no answer');
    }
    const { limit, used, priceMicroUsd, creditMicroUsd, size, exempt, refuseWith } = this.state;
    return {
      size,
      limit,
      used,
      remaining: limit === null ? null : Math.max(0, limit - used),
      priceMicroUsd,
      creditAvailableMicroUsd: creditMicroUsd,
      exempt,
      blockedBy: refuseWith,
    };
  });
}

export const startRequest = (
  overrides: Partial<DeepJobStartRequest> = {},
): DeepJobStartRequest => ({
  userId: 'user-1',
  origin: DeepResearchJobOrigin.PAGE,
  requestKey: `page:user-1:${randomUUID()}`,
  topic: 'solar panel recycling in Europe',
  questions: [],
  threadId: null,
  focus: null,
  language: null,
  model: null,
  chatUserMessageId: null,
  chatAssistantMessageId: null,
  confirmedPaid: false,
  confirmedPriceMicroUsd: null,
  budgetMicroUsd: null,
  requested: {},
  ...overrides,
});

export type AdmissionRig = {
  store: FakeAdmissionStore;
  allowance: FakeAllowance;
  state: {
    settings: typeof DEEP_JOB_DEFAULT_SETTINGS;
    plans: never[];
    facts: { readable: boolean; isAdmin: boolean; planSlug: string; researchAllowed: boolean };
  };
  events: { audit: Mock; finished: Mock };
  service: DeepResearchAdmissionService;
  settlement: DeepJobSettlementService;
  ends: DeepJobEndManager;
  loop: DeepJobSettlementLoopService;
  limits: DeepAdmissionLimitsService;
  /** How long a repeated press waits for the first one; 0 here so a spec of the 503 does not wait. */
  wait: { ms: number };
  writerPreflight: { assertCanWrite: Mock };
};

export function makeAdmission(
  disclosure: unknown = {
    enabled: () => false,
    assertStartAllowed: () => {},
    record: async () => {},
  },
): AdmissionRig {
  const store = new FakeAdmissionStore();
  const allowance = new FakeAllowance();
  const state = {
    settings: { ...DEEP_JOB_DEFAULT_SETTINGS, enabled: true },
    plans: [] as never[],
    facts: { readable: true, isAdmin: false, planSlug: 'pro', researchAllowed: true },
  };
  const events = { audit: vi.fn(), finished: vi.fn() };
  const limits = new DeepAdmissionLimitsService();
  const writerPreflight = { assertCanWrite: vi.fn(async () => {}) };
  const wait = { ms: 0 };
  const registryLimits = limits.current.bind(limits);
  limits.current = () => ({ ...registryLimits(), pendingWaitMs: wait.ms });
  const service = new DeepResearchAdmissionService(
    { current: async () => ({ settings: state.settings, plans: state.plans }) } as never,
    { of: async () => state.facts, assertTrialLive: async () => {} } as never,
    {
      current: async () => ({ settings: { unitCosts: { ...NO_UNIT_COSTS } }, plans: [] }),
    } as never,
    store as never,
    allowance as never,
    limits,
    events as never,
    writerPreflight as never,
    disclosure as never,
  );
  const settlement = new DeepJobSettlementService(
    store as never,
    allowance as never,
    events as never,
    limits,
  );
  const ends = new DeepJobEndManager(store as never, settlement, events as never);
  const loop = new DeepJobSettlementLoopService(
    store as never,
    settlement,
    allowance as never,
    limits,
  );
  return {
    store,
    allowance,
    state,
    events,
    service,
    settlement,
    ends,
    loop,
    limits,
    wait,
    writerPreflight,
  };
}
