import { Injectable } from '@nestjs/common';
import { UserRole } from '@claw/shared-types';

import { UserStatus } from '../../../generated/prisma';
import { AuthRepository } from '../../auth/repositories/auth.repository';
import { PlansRepository } from '../../plans/repositories/plans.repository';
import {
  type DeepResearchPerson,
  type DeepResearchPlanInForce,
} from '../types/deep-research-allowance.types';
import { toDeepResearchPlanFacts } from '../utilities/deep-research-decision.utility';
import { startEligibility } from '../utilities/deep-research-start-policy.utility';

/** Who a Deep research decision is about: the account and the plan in force, read fresh every time. */
@Injectable()
export class DeepResearchSubjectService {
  constructor(
    private readonly users: AuthRepository,
    private readonly plans: PlansRepository,
  ) {}

  /** Null for an account that does not exist. */
  async find(userId: string, now: Date): Promise<DeepResearchPerson | null> {
    const user = await this.users.findUserById(userId);
    if (user === null) return null;
    const isAdmin = user.role === UserRole.ADMIN;
    return {
      subject: {
        userId,
        isAdmin,
        accountActive: user.status === UserStatus.ACTIVE,
        emailVerified: user.emailVerifiedAt !== null,
        accountCreatedAt: user.createdAt,
      },
      ...(isAdmin ? { facts: null, startPlan: null } : await this.planOf(userId, now)),
    };
  }

  /** May this person start a job paid from credit now? A running job takes more money only while the answer is yes. */
  async mayStart(userId: string, now: Date): Promise<boolean> {
    const person = await this.find(userId, now);
    return person !== null && startEligibility(person.subject, person.startPlan) === null;
  }

  private async planOf(userId: string, now: Date): Promise<DeepResearchPlanInForce> {
    const effective =
      (await this.plans.findEffectiveForUser(userId, now)) ?? (await this.plans.findDefault());
    if (effective === null) return { facts: null, startPlan: null };
    const freePlan = effective.isTrial ? await this.plans.findDefault() : null;
    return { facts: toDeepResearchPlanFacts(effective, freePlan), startPlan: effective };
  }
}
