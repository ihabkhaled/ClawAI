import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { Prisma } from '../../../generated/prisma';

import { UNCONSTRAINED_POLICY } from '../constants/organization-policy.constants';
import { OrganizationRepository } from '../repositories/organization.repository';
import { OrganizationAccessService } from './organization-access.service';
import { INERT_RUNNER_POLICY } from '../constants/runner-policy.constants';
import { readRunnerPolicy } from '../utilities/runner-compliance.utility';
import { intersectPolicies, toEffectivePolicy } from '../utilities/policy-intersection.utility';
import { agentSettingsRegistry } from '../../tunable-settings/settings/agent.settings';

import type { UpdateOrganizationPolicyDto } from '../dto/organization-policy.dto';
import type { ClientCapabilities, EffectivePolicy } from '../types/organization-policy.types';
import type { RunnerPolicy } from '../types/runner-policy.types';

@Injectable()
export class OrganizationPolicyService {
  private readonly logger = new Logger(OrganizationPolicyService.name);

  constructor(
    private readonly repo: OrganizationRepository,
    private readonly access: OrganizationAccessService,
    private readonly settings: CachedSettingsReader,
  ) {}

  /**
   * What the caller's client must obey, across every organization they are in.
   *
   * Ownership is not checked because there is nothing to own: the answer is
   * derived from the caller's own memberships and constrains only them. It also
   * never names the organization that imposed a constraint, so a member of two
   * organizations cannot learn one's policy from the other's.
   *
   * `desktopUse: 'allow'` is added only for a client that says it knows the field, and only while
   * the admin setting `agent.desktopControlAllowed` is on. Organizations still narrow it: a tool
   * list without `desktop.screen` closes it on the client.
   */
  async effectiveForUser(
    userId: string,
    client: ClientCapabilities = {},
  ): Promise<EffectivePolicy> {
    const policies = await this.repo.listPoliciesForUser(userId);
    const policy =
      policies.length === 0
        ? UNCONSTRAINED_POLICY
        : intersectPolicies(policies.map(toEffectivePolicy));
    return client.desktopScreen === true && this.desktopControlAllowed()
      ? { ...policy, desktopUse: 'allow' }
      : policy;
  }

  /** Unreadable is off, and never fails the policy itself: a client without one is unconstrained. */
  private desktopControlAllowed(): boolean {
    try {
      return this.settings.get(agentSettingsRegistry.settings.desktopControlAllowed);
    } catch (error: unknown) {
      this.logger.warn(
        `desktopControlAllowed: unreadable, kept off - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return false;
    }
  }

  async forOrganization(organizationId: string, userId: string): Promise<EffectivePolicy> {
    await this.access.requireMember(organizationId, userId);
    const policy = await this.repo.findPolicy(organizationId);
    return policy === null ? UNCONSTRAINED_POLICY : toEffectivePolicy(policy);
  }

  /**
   * F100: the organization's runner policy, for any member (they are entitled to
   * know what their runners are held to). Separate from `forOrganization`
   * because the extension parses that payload strictly.
   */
  async runnerPolicyForOrganization(organizationId: string, userId: string): Promise<RunnerPolicy> {
    await this.access.requireMember(organizationId, userId);
    const policy = await this.repo.findPolicy(organizationId);
    return policy === null ? INERT_RUNNER_POLICY : readRunnerPolicy(policy);
  }

  /**
   * Writing a policy is an administrative act, so it needs a role rather than
   * membership. Reading the organization's own policy needs only membership:
   * a member is entitled to know the rules they are being held to.
   */
  async update(
    organizationId: string,
    userId: string,
    dto: UpdateOrganizationPolicyDto,
  ): Promise<EffectivePolicy> {
    await this.access.requireAdministrator(organizationId, userId);
    const saved = await this.repo.upsertPolicy(organizationId, {
      allowedTools: [...dto.allowedTools],
      allowedModels: [...dto.allowedModels],
      maximumRisk: dto.maximumRisk,
      deniedEffects: [...dto.deniedEffects],
      requireApproval: [...dto.requireApproval],
      maximumRetentionDays: dto.maximumRetentionDays,
      minimumPermissionMode: dto.minimumPermissionMode,
      rules: dto.rules,
      trust: dto.trust,
      mcpServers: dto.mcpServers,
      allowedPluginMarketplaces: dto.allowedPluginMarketplaces ?? Prisma.DbNull,
      minRunnerVersion: dto.minRunnerVersion,
      allowedRunnerPlatforms: dto.allowedRunnerPlatforms ?? Prisma.DbNull,
      runnerPolicyMode: dto.runnerPolicyMode,
      requireVersionReport: dto.requireVersionReport,
    });
    return toEffectivePolicy(saved);
  }
}
