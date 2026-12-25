import { vi } from 'vitest';

import { DEFAULT_CAPABILITY_POLICIES } from '../../../../common/constants/capability-policy.constants';
import {
  PATTERN_REQUEST_BUDGET_MS,
  PATTERN_REQUEST_MAX_RUNS,
  PATTERN_RUN_TIMEOUT_MS,
} from '../../../../common/constants/policy-regex.constants';
import { CapabilityBlastRadius } from '../../../../common/enums/capability-blast-radius.enum';
import { CapabilityClass } from '../../../../common/enums/capability-class.enum';
import { CapabilityInvocationStatus } from '../../../../common/enums/capability-invocation-status.enum';
import { CapabilityOperation } from '../../../../common/enums/capability-operation.enum';
import { CapabilityReversibility } from '../../../../common/enums/capability-reversibility.enum';
import { PolicyKind } from '../../../../common/enums/policy-kind.enum';
import { RiskLabel } from '../../../../common/enums/risk-label.enum';
import {
  createPatternBudget,
  runWithinPatternBudget,
} from '../../../../common/utilities/pattern-budget.utility';
import { matchesCapabilityTarget } from '../../../../common/utilities/policy-target-matcher.utility';
import { compilePolicyPattern } from '../../../../common/utilities/policy-regex.utility';
import { CapabilityApprovalManager } from '../../managers/capability-approval.manager';
import { CapabilityDualWriteMetricsService } from '../capability-dual-write-metrics.service';
import { CapabilityRiskService } from '../capability-risk.service';
import { CommandRiskService } from '../command-risk.service';
import type { AccessPolicy } from '../../../../generated/prisma';
import type { PolicyRepository } from '../../repositories/policy.repository';
import type { CapabilityInvocationRepository } from '../../repositories/capability-invocation.repository';
import type { RiskAssessmentInput } from '../../types/capability.types';
import type { PatternBudget } from '../../../../common/types/pattern-budget.types';
import type { RabbitMQService } from '@claw/shared-rabbitmq';
import { startCpuTimer } from '../../../../__tests__/support/cpu-time.helper';

const TIMED_OUT = { code: 'POLICY_CHECK_TIMED_OUT', status: 422 };

/** Shapes the nested-quantifier check allows and that run for seconds or for ever. */
const SLOW_SHAPES: [string, string][] = [
  ['(a|a)*$', `${'a'.repeat(60)}!`],
  ['(a|aa)+$', `${'a'.repeat(70)}!`],
  ['(a*)+$', `${'a'.repeat(60)}!`],
  ['(a{1,}){1,}$', `${'a'.repeat(60)}!`],
  [String.raw`(\w|\d)+$`, `${'1'.repeat(60)}!`],
  ['^(a|a?)+$', `${'a'.repeat(60)}!`],
  [`^${'a*'.repeat(12)}b$`, 'a'.repeat(200)],
  ['a.*a.*b', 'a'.repeat(4000)],
  ['a.*a.*a.*b', 'a'.repeat(1500)],
  [String.raw`\s*\s*!$`, ' '.repeat(4000)],
];

function policy(overrides: Record<string, unknown>): AccessPolicy {
  return {
    id: String(overrides['name'] ?? 'p'),
    name: 'p',
    kind: PolicyKind.DENY,
    pattern: '',
    riskScore: 90,
    riskLabel: RiskLabel.CRITICAL,
    priority: 100,
    isActive: true,
    capabilityClass: null,
    capabilityOperation: null,
    targetMatcherJson: null,
    autoApproveMaxRiskScore: null,
    ...overrides,
  } as unknown as AccessPolicy;
}

function repoWith(policies: AccessPolicy[]): PolicyRepository {
  return {
    findActive: vi.fn().mockResolvedValue(policies),
    findActiveForCapabilityClass: vi.fn().mockResolvedValue(policies),
    findOrgIdsForUser: vi.fn().mockResolvedValue([]),
  } as unknown as PolicyRepository;
}

function commandService(policies: AccessPolicy[]): CommandRiskService {
  return new CommandRiskService(
    repoWith(policies),
    { assess: vi.fn().mockResolvedValue({}) } as unknown as CapabilityRiskService,
    new CapabilityDualWriteMetricsService(),
  );
}

function input(overrides: Partial<RiskAssessmentInput> = {}): RiskAssessmentInput {
  return {
    capabilityClass: CapabilityClass.NOTIFICATION,
    capabilityOperation: CapabilityOperation.READ,
    targetDescriptor: {},
    payload: {},
    blastRadius: CapabilityBlastRadius.NONE,
    reversibility: CapabilityReversibility.REVERSIBLE,
    userId: 'u1',
    deviceId: 'd1',
    deviceAgeDays: 30,
    userInvocationsThisClassCount: 100,
    ...overrides,
  };
}

async function timed(work: () => Promise<unknown>): Promise<{ ms: number; error: unknown }> {
  const cpu = startCpuTimer();
  try {
    await work();
    return { ms: cpu(), error: undefined };
  } catch (error) {
    return { ms: cpu(), error };
  }
}

/** Room for a loaded test machine above the bound itself. */
const SLACK_MS = 250;

/**
 * For tests about what a quick pattern answers: a busy machine can hold one past
 * the product's limit. Tests that prove a slow pattern is stopped must not use it.
 */
const PATIENT = { runMs: 30_000, requestMs: 60_000 };
const patientBudget = (): PatternBudget => ({ ...createPatternBudget(), ...PATIENT });

describe('the pattern time limits', () => {
  it('are 100 ms for one run and 250 ms for one request', () => {
    expect(PATTERN_RUN_TIMEOUT_MS).toBe(100);
    expect(PATTERN_REQUEST_BUDGET_MS).toBe(250);
    expect(PATTERN_REQUEST_MAX_RUNS).toBe(2000);
  });

  it('runs nothing once the request has started all its bounded runs', () => {
    const task = vi.fn(() => true);
    expect(() =>
      runWithinPatternBudget({ spentMs: 0, runs: PATTERN_REQUEST_MAX_RUNS }, task),
    ).toThrow(expect.objectContaining({ code: TIMED_OUT.code }));
    expect(task).not.toHaveBeenCalled();
  });

  // The watchdog's start-up waits for a free processor, so charging it would refuse
  // ordinary commands on a busy machine.
  it('charges the time inside a pattern, not the watchdog around it', () => {
    const budget = patientBudget();
    const started = performance.now();
    for (let index = 0; index < 100; index += 1) runWithinPatternBudget(budget, () => true);

    expect(budget.runs).toBe(100);
    expect(budget.spentMs).toBeLessThan((performance.now() - started) / 4);
  });

  it('runs nothing once the request budget is spent', () => {
    const task = vi.fn(() => true);
    expect(() =>
      runWithinPatternBudget({ spentMs: PATTERN_REQUEST_BUDGET_MS, runs: 0 }, task),
    ).toThrow(expect.objectContaining({ code: TIMED_OUT.code }));
    expect(task).not.toHaveBeenCalled();
  });

  it('returns the result, adds the time spent, and passes other errors through', () => {
    const budget = patientBudget();
    expect(runWithinPatternBudget(budget, () => 7)).toBe(7);
    expect(budget.spentMs).toBeGreaterThan(0);
    expect(() =>
      runWithinPatternBudget(budget, () => {
        throw new RangeError('boom');
      }),
    ).toThrow('boom');
  });

  it('takes a longer limit from its caller, and keeps the product limit when given none', () => {
    const task = (): boolean => {
      const end = performance.now() + PATTERN_RUN_TIMEOUT_MS * 2;
      while (performance.now() < end);
      return true;
    };
    expect(runWithinPatternBudget(patientBudget(), task)).toBe(true);
    expect(() => runWithinPatternBudget(createPatternBudget(), task)).toThrow(
      expect.objectContaining({ code: TIMED_OUT.code }),
    );
  });

  it('never evaluates a pattern or its text as code', () => {
    const marker = globalThis as { clawPatternMarker?: boolean };
    const hostile = 'globalThis.clawPatternMarker=true';
    expect(
      matchesCapabilityTarget(
        { contentRegex: hostile },
        input({ payload: { text: hostile } }),
        patientBudget(),
      ),
    ).toBe(true);
    expect(marker.clawPatternMarker).toBeUndefined();
  });
});

describe('slow written patterns through the real service entry points', () => {
  it.each(SLOW_SHAPES)('the shape check lets %s through', (pattern) => {
    expect(() => compilePolicyPattern(pattern)).not.toThrow();
  });

  it.each(SLOW_SHAPES)(
    'command assessment refuses %s: neither "no match" nor approval',
    async (pattern, text) => {
      const service = commandService([
        policy({ name: 'approve-all', kind: PolicyKind.AUTO_APPROVE, pattern: '.', priority: 900 }),
        policy({ name: 'slow-deny', pattern }),
      ]);

      const { ms, error } = await timed(() => service.assess(text));

      expect(error).toMatchObject(TIMED_OUT);
      expect(ms).toBeLessThan(PATTERN_RUN_TIMEOUT_MS + SLACK_MS);
    },
  );

  it.each(SLOW_SHAPES)('capability assessment refuses %s in contentRegex', async (regex, text) => {
    const service = new CapabilityRiskService(
      repoWith([
        policy({ name: 'auto', kind: PolicyKind.AUTO_APPROVE, riskScore: 1 }),
        policy({ name: 'slow-deny', targetMatcherJson: { contentRegex: regex } }),
      ]),
    );

    const { ms, error } = await timed(() => service.assess(input({ payload: { v: text } })));

    // The haystack is JSON, so an anchored shape may finish at once: it must then answer honestly.
    if (error === undefined) expect(ms).toBeLessThan(PATTERN_RUN_TIMEOUT_MS);
    else expect(error).toMatchObject(TIMED_OUT);
    expect(ms).toBeLessThan(PATTERN_RUN_TIMEOUT_MS + SLACK_MS);
  });

  it.each([
    ['recipientDomainRegex', CapabilityClass.NOTIFICATION, 'payload', 'recipientDomain'],
    ['binaryNameRegex', CapabilityClass.PROCESS, 'targetDescriptor', 'binaryName'],
    ['windowTitleRegex', CapabilityClass.APPLICATION, 'targetDescriptor', 'windowTitle'],
    ['activeAppDenyRegex', CapabilityClass.SCREEN, 'targetDescriptor', 'activeApp'],
    ['urlPathRegex', CapabilityClass.BROWSER, 'targetDescriptor', 'url'],
  ] as const)('refuses a slow %s', async (key, capabilityClass, side, field) => {
    const service = new CapabilityRiskService(
      repoWith([policy({ targetMatcherJson: { [key]: '(a|a)*$' } })]),
    );

    const { error } = await timed(() =>
      service.assess(input({ capabilityClass, [side]: { [field]: `${'a'.repeat(60)}!` } })),
    );

    expect(error).toMatchObject(TIMED_OUT);
  });

  it('stores and publishes nothing when a proposal times out', async () => {
    const create = vi.fn();
    const publish = vi.fn();
    const policies = repoWith([policy({ targetMatcherJson: { contentRegex: '(a|a)*$' } })]);
    const manager = new CapabilityApprovalManager(
      {
        create,
        deviceAgeDays: vi.fn().mockResolvedValue(30),
        countForUserClass: vi.fn().mockResolvedValue(100),
      } as unknown as CapabilityInvocationRepository,
      policies,
      new CapabilityRiskService(policies),
      { publish } as unknown as RabbitMQService,
    );

    await expect(
      manager.propose('u1', {
        deviceId: 'd1',
        capabilityClass: CapabilityClass.NOTIFICATION,
        capabilityOperation: CapabilityOperation.READ,
        targetDescriptor: {},
        // The JSON ends with a quote and braces, so `$` cannot match and the engine backtracks.
        payload: { v: 'a'.repeat(60) },
        blastRadius: CapabilityBlastRadius.NONE,
        reversibility: CapabilityReversibility.REVERSIBLE,
        requiredScopes: [],
      }),
    ).rejects.toMatchObject(TIMED_OUT);
    expect(create).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });
});

describe('many written patterns cannot add up to seconds', () => {
  it.each([5, 40, 200])('bounds %i slow command rules by the request budget', async (count) => {
    const rules = Array.from({ length: count }, (_, index) =>
      policy({ name: `slow-${String(index)}`, pattern: '(a|a)*$' }),
    );

    const { ms, error } = await timed(() => commandService(rules).assess(`${'a'.repeat(60)}!`));

    expect(error).toMatchObject(TIMED_OUT);
    expect(ms).toBeLessThan(PATTERN_REQUEST_BUDGET_MS + SLACK_MS);
  });

  // Each finishes well inside the per-run limit, so only the request budget can stop them.
  it('stops many rules that are each fast enough alone', async () => {
    const rules = Array.from({ length: 400 }, (_, index) =>
      policy({ name: `quadratic-${String(index)}`, pattern: 'a.*b' }),
    );

    const { ms, error } = await timed(() => commandService(rules).assess('a'.repeat(4000)));

    expect(error).toMatchObject(TIMED_OUT);
    expect(ms).toBeLessThan(PATTERN_REQUEST_BUDGET_MS + SLACK_MS);
  });

  it('shares one budget between a command rule run and its dual-write comparison', async () => {
    const assess = vi.fn().mockResolvedValue({});
    const service = new CommandRiskService(
      repoWith([policy({ pattern: 'zzz' })]),
      { assess } as unknown as CapabilityRiskService,
      new CapabilityDualWriteMetricsService(),
    );

    await service.assess('echo hi', patientBudget());

    const budget = assess.mock.calls[0]?.[1] as { spentMs: number };
    expect(budget.spentMs).toBeGreaterThan(0);
  });

  it('assesses the seeded file rules far inside the budget', async () => {
    const seeded = DEFAULT_CAPABILITY_POLICIES.filter(
      (entry) => entry.capabilityClass === CapabilityClass.FILESYSTEM,
    ).map((entry) => policy({ ...entry }));
    const budget = patientBudget();
    const cpu = startCpuTimer();

    await expect(
      new CapabilityRiskService(repoWith(seeded)).assess(
        input({
          capabilityClass: CapabilityClass.FILESYSTEM,
          targetDescriptor: { path: `/home/u/Documents/${'deep/'.repeat(100)}a.txt` },
        }),
        budget,
      ),
    ).resolves.toMatchObject({ status: CapabilityInvocationStatus.AUTO_APPROVED });
    // CPU time: a busy machine stretches `spentMs`, which is wall time.
    expect(cpu()).toBeLessThan(PATTERN_REQUEST_BUDGET_MS / 5);
  });

  it('does not run a file glob, and does not call it "no match", once the budget is spent', () => {
    expect(() =>
      matchesCapabilityTarget(
        { pathDenyGlob: ['**/.ssh/**'] },
        input({
          capabilityClass: CapabilityClass.FILESYSTEM,
          targetDescriptor: { path: '/home/u/.ssh/id' },
        }),
        { spentMs: PATTERN_REQUEST_BUDGET_MS, runs: 0 },
      ),
    ).toThrow(expect.objectContaining({ code: TIMED_OUT.code }));
  });
});
