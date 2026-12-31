// What a customer is sent (eligibility, a job, a refusal, a consent question) carries no fee or margin and nothing
// the job may spend, at any depth; the job itself still stores the cap auth-service decided (ADR-311).
import {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  type DeepResearchAdmissionResult,
  type DeepResearchAllowanceSnapshot,
  DeepResearchJobSize,
} from '@claw/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';

import { BusinessException } from '../../../common/errors/business.exception';
import { admissionResultSchema, allowanceSnapshotSchema } from '../schemas/deep-allowance.schema';
import { toJobView } from '../utilities/deep-job-view.utility';
import { makeAdmission, startRequest } from './deep-admission-harness';
import { makeJob } from './deep-research-harness';

const INTERNAL_KEY = /margin|fee|maxCost|costMicroUsd|reserveMicroUsd/iu;
const CAP = 1_234_567;

/** Every key of an answer, at any depth. */
const keysOf = (value: unknown): string[] =>
  typeof value !== 'object' || value === null
    ? []
    : Object.entries(value).flatMap(([key, child]) => [key, ...keysOf(child)]);

const internalKeysOf = (value: unknown): string[] =>
  keysOf(value).filter((key) => INTERNAL_KEY.test(key));

/** As an older auth-service still sends it: the margin is there and the client's schema has to remove it. */
const OLD_BUDGET = {
  minMicroUsd: 1_000_000,
  maxMicroUsd: 20_000_000,
  defaultMicroUsd: 1_000_000,
  marginBps: 1060,
};

const snapshot = (): DeepResearchAllowanceSnapshot =>
  allowanceSnapshotSchema.parse({
    size: DeepResearchJobSize.STANDARD,
    limit: 5,
    used: 1,
    remaining: 4,
    priceMicroUsd: 1_000_000,
    creditAvailableMicroUsd: 9_000_000,
    exempt: false,
    blockedBy: null,
    maxCostMicroUsdPerJob: CAP,
    budget: OLD_BUDGET,
  });

const answer = (
  outcome: DeepResearchAdmissionOutcome,
  reason: DeepResearchAdmissionReason | null = null,
): DeepResearchAdmissionResult =>
  admissionResultSchema.parse({
    outcome,
    reason,
    size: DeepResearchJobSize.STANDARD,
    priceMicroUsd: 1_000_000,
    limit: 5,
    used: 5,
    remaining: 0,
    creditAvailableMicroUsd: 9_000_000,
    maxCostMicroUsd: CAP,
    budget: OLD_BUDGET,
  });

describe('customer answers carry no fee and no internal cost cap', () => {
  let t: ReturnType<typeof makeAdmission>;

  beforeEach(() => {
    t = makeAdmission();
  });

  it('eligibility: allowance, caps and start caps', async () => {
    t.allowance.allowance.mockResolvedValue(snapshot());

    const eligibility = await t.service.eligibility('user-1');

    expect(eligibility.caps).not.toBeNull();
    expect(eligibility.allowance?.budget?.maxMicroUsd).toBe(OLD_BUDGET.maxMicroUsd);
    expect(internalKeysOf(eligibility)).toEqual([]);
    expect(JSON.stringify(eligibility)).not.toContain(String(CAP));
  });

  it('a started job: the answer hides the cap, the stored job keeps it', async () => {
    t.allowance.admit.mockResolvedValue(answer(DeepResearchAdmissionOutcome.INCLUDED));

    const view = await t.service.start(startRequest());

    expect(internalKeysOf(view)).toEqual([]);
    expect(t.store.visible()[0]?.maxCostMicroUsd).toBe(BigInt(CAP));
  });

  it('a job read back, with a cap and spend on the row', () => {
    const view = toJobView(makeJob({ maxCostMicroUsd: BigInt(CAP), costMicroUsd: 7n }), new Date());

    expect(internalKeysOf(view)).toEqual([]);
  });

  it.each([
    [DeepResearchAdmissionOutcome.NEEDS_CONSENT, null],
    [DeepResearchAdmissionOutcome.REFUSED, DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT],
  ])('a %s answer: the details keep the range only', async (outcome, reason) => {
    t.allowance.admit.mockResolvedValue(answer(outcome, reason));

    const error = await t.service.start(startRequest()).catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(BusinessException);
    const body = (error as BusinessException).getResponse();
    expect(JSON.stringify(body)).toContain('maxMicroUsd');
    expect(internalKeysOf(body)).toEqual([]);
  });
});
