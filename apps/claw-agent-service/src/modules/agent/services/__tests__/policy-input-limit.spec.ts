import { vi } from 'vitest';

import { DEFAULT_CAPABILITY_POLICIES } from '../../../../common/constants/capability-policy.constants';
import { MAX_POLICY_INPUT_LENGTH } from '../../../../common/constants/policy-regex.constants';
import { CapabilityBlastRadius } from '../../../../common/enums/capability-blast-radius.enum';
import { CapabilityClass } from '../../../../common/enums/capability-class.enum';
import { CapabilityInvocationStatus } from '../../../../common/enums/capability-invocation-status.enum';
import { CapabilityOperation } from '../../../../common/enums/capability-operation.enum';
import { CapabilityReversibility } from '../../../../common/enums/capability-reversibility.enum';
import { PolicyKind } from '../../../../common/enums/policy-kind.enum';
import { RiskLabel } from '../../../../common/enums/risk-label.enum';
import { matchesCapabilityTarget } from '../../../../common/utilities/policy-target-matcher.utility';
import { createCommandSchema } from '../../dto/create-command.dto';
import { CapabilityApprovalManager } from '../../managers/capability-approval.manager';
import { CapabilityDualWriteMetricsService } from '../capability-dual-write-metrics.service';
import { CapabilityRiskService } from '../capability-risk.service';
import { CommandRiskService } from '../command-risk.service';
import type { AccessPolicy } from '../../../../generated/prisma';
import type { PolicyRepository } from '../../repositories/policy.repository';
import type { CapabilityInvocationRepository } from '../../repositories/capability-invocation.repository';
import type { RiskAssessmentInput } from '../../types/capability.types';
import type { RabbitMQService } from '@claw/shared-rabbitmq';

const REFUSAL = { code: 'POLICY_INPUT_TOO_LONG', status: 413 };

function policy(overrides: Record<string, unknown>): AccessPolicy {
  return {
    id: 'p',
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

/** A payload whose JSON (with the empty target descriptor) is exactly `length` characters. */
function payloadOfHaystackLength(length: number, tail = ''): Record<string, unknown> {
  const overhead = '{}{"content":""}'.length;
  return { content: `${'x'.repeat(length - overhead - tail.length)}${tail}` };
}

const longPayload = payloadOfHaystackLength(MAX_POLICY_INPUT_LENGTH + 1, 'SECRET');

describe('access-policy regex input limit', () => {
  it('is 4096, the longest command a route accepts, so no valid command is refused', () => {
    expect(MAX_POLICY_INPUT_LENGTH).toBe(4096);
    const longest = { sessionId: `c${'a'.repeat(24)}`, command: 'x'.repeat(4096) };
    expect(createCommandSchema.safeParse(longest).success).toBe(true);
    expect(createCommandSchema.safeParse({ ...longest, command: 'x'.repeat(4097) }).success).toBe(
      false,
    );
  });

  it('still runs a contentRegex on input of exactly the limit', () => {
    const payload = payloadOfHaystackLength(MAX_POLICY_INPUT_LENGTH, 'SECRET');
    expect(matchesCapabilityTarget({ contentRegex: 'SECRET' }, input({ payload }))).toBe(true);
    expect(matchesCapabilityTarget({ contentRegex: 'NOPE' }, input({ payload }))).toBe(false);
  });

  it.each<[string, Record<string, unknown>, Partial<RiskAssessmentInput>]>([
    ['contentRegex', { contentRegex: 'SECRET' }, { payload: longPayload }],
    [
      'recipientDomainRegex',
      { recipientDomainRegex: 'evil' },
      { payload: { recipientDomain: 'a'.repeat(5000) } },
    ],
    [
      'binaryNameRegex (process)',
      { binaryNameRegex: 'sshd' },
      {
        capabilityClass: CapabilityClass.PROCESS,
        targetDescriptor: { command: 'a'.repeat(5000) },
      },
    ],
    [
      'binaryNameRegex (application)',
      { binaryNameRegex: 'x' },
      {
        capabilityClass: CapabilityClass.APPLICATION,
        targetDescriptor: { binaryName: 'a'.repeat(5000) },
      },
    ],
    [
      'windowTitleRegex',
      { windowTitleRegex: 'x' },
      {
        capabilityClass: CapabilityClass.APPLICATION,
        targetDescriptor: { windowTitle: 'a'.repeat(5000) },
      },
    ],
    [
      'urlPathRegex',
      { urlPathRegex: 'admin' },
      {
        capabilityClass: CapabilityClass.BROWSER,
        targetDescriptor: { url: `https://a.example/${'a'.repeat(5000)}` },
      },
    ],
    [
      'activeAppDenyRegex',
      { activeAppDenyRegex: 'Bank' },
      {
        capabilityClass: CapabilityClass.SCREEN,
        targetDescriptor: { activeApp: 'a'.repeat(5000) },
      },
    ],
  ])('refuses over-long input for %s instead of answering "no match"', (_key, matcher, over) => {
    expect(() => matchesCapabilityTarget(matcher, input(over))).toThrow(
      expect.objectContaining({ code: REFUSAL.code }),
    );
  });

  it('does not let over-long content skip a DENY rule', async () => {
    const service = new CapabilityRiskService(
      repoWith([policy({ targetMatcherJson: { contentRegex: 'SECRET' } })]),
    );
    await expect(service.assess(input({ payload: longPayload }))).rejects.toMatchObject(REFUSAL);
  });

  it('does not auto-approve content that a lower-priority DENY rule could not check', async () => {
    const service = new CapabilityRiskService(
      repoWith([
        policy({ id: 'auto', kind: PolicyKind.AUTO_APPROVE, riskScore: 1 }),
        policy({ id: 'deny', targetMatcherJson: { contentRegex: 'SECRET' } }),
      ]),
    );
    await expect(service.assess(input({ payload: longPayload }))).rejects.toMatchObject(REFUSAL);
  });

  it('leaves a long proposal alone when the regex rule is for another operation', async () => {
    const service = new CapabilityRiskService(
      repoWith([
        policy({
          capabilityOperation: CapabilityOperation.WRITE,
          targetMatcherJson: { contentRegex: 'SECRET' },
        }),
      ]),
    );
    await expect(service.assess(input({ payload: longPayload }))).resolves.toMatchObject({
      status: CapabilityInvocationStatus.PENDING_APPROVAL,
    });
  });

  it('leaves a 90,000-character file write alone under the seeded capability policies', async () => {
    const seeded = DEFAULT_CAPABILITY_POLICIES.filter(
      (entry) => entry.capabilityClass === CapabilityClass.FILESYSTEM,
    ).map((entry) => policy({ ...entry, id: entry.name }));
    const service = new CapabilityRiskService(repoWith(seeded));
    await expect(
      service.assess(
        input({
          capabilityClass: CapabilityClass.FILESYSTEM,
          capabilityOperation: CapabilityOperation.WRITE,
          targetDescriptor: { path: '/home/u/Documents/big.txt' },
          payload: { content: 'x'.repeat(90_000) },
        }),
      ),
    ).resolves.toMatchObject({ status: CapabilityInvocationStatus.PENDING_APPROVAL });
  });

  it('stores nothing and publishes nothing when a proposal is refused', async () => {
    const create = vi.fn();
    const publish = vi.fn();
    const policies = repoWith([policy({ targetMatcherJson: { contentRegex: 'SECRET' } })]);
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
        payload: longPayload,
        blastRadius: CapabilityBlastRadius.NONE,
        reversibility: CapabilityReversibility.REVERSIBLE,
        requiredScopes: [],
      }),
    ).rejects.toMatchObject(REFUSAL);
    expect(create).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });
});

describe('terminal command policy input limit', () => {
  const commandService = (policies: AccessPolicy[]): CommandRiskService =>
    new CommandRiskService(
      repoWith(policies),
      { assess: vi.fn().mockResolvedValue({}) } as unknown as CapabilityRiskService,
      new CapabilityDualWriteMetricsService(),
    );
  const denyWipe = policy({ pattern: 'wipe-disk' });

  it('checks a command of exactly the limit', async () => {
    const command = `${'a'.repeat(MAX_POLICY_INPUT_LENGTH - 9)}wipe-disk`;
    await expect(commandService([denyWipe]).assess(command)).resolves.toMatchObject({
      blockedByPolicy: true,
    });
  });

  it('refuses a longer command rather than skipping the DENY rule', async () => {
    const command = `${'a'.repeat(MAX_POLICY_INPUT_LENGTH)}wipe-disk`;
    await expect(commandService([denyWipe]).assess(command)).rejects.toMatchObject(REFUSAL);
  });

  it('refuses before an AUTO_APPROVE rule can match a long command', async () => {
    const autoApprove = policy({ kind: PolicyKind.AUTO_APPROVE, pattern: '^ls' });
    await expect(
      commandService([autoApprove, denyWipe]).assess(`ls ${'a'.repeat(5000)} wipe-disk`),
    ).rejects.toMatchObject(REFUSAL);
  });

  it('does not refuse when no rule has a pattern to run', async () => {
    await expect(
      commandService([policy({ kind: PolicyKind.ALLOW, pattern: '' })]).assess('a'.repeat(5000)),
    ).resolves.toMatchObject({ blockedByPolicy: false });
    await expect(commandService([]).assess('a'.repeat(5000))).resolves.toMatchObject({
      blockedByPolicy: false,
    });
  });
});
