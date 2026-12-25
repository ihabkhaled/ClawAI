import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type AddMemberDto,
  addMemberSchema,
  type CreateOrganizationDto,
  createOrganizationSchema,
} from '../dto/organization.dto';
import {
  type UpdateOrganizationPolicyDto,
  updateOrganizationPolicySchema,
} from '../dto/organization-policy.dto';
import {
  type EffectivePolicyQueryDto,
  effectivePolicyQuerySchema,
} from '../dto/effective-policy-query.dto';
import { OrganizationMembershipService } from '../services/organization-membership.service';
import { OrganizationPolicyService } from '../services/organization-policy.service';
import type { Organization, OrganizationMember } from '../../../generated/prisma';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type { DeviceMatrixRow } from '../types/device-matrix.types';
import type { EffectivePolicy } from '../types/organization-policy.types';
import type { RunnerPolicy } from '../types/runner-policy.types';

@Controller('agent/organizations')
export class FleetController {
  constructor(
    private readonly organizations: OrganizationMembershipService,
    private readonly policies: OrganizationPolicyService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createOrganizationSchema)) dto: CreateOrganizationDto,
  ): Promise<Organization> {
    return this.organizations.create(user.id, dto);
  }

  @Get()
  async listMine(@CurrentUser() user: AuthenticatedUser): Promise<Organization[]> {
    return this.organizations.listForUser(user.id);
  }

  @Get(':id/members')
  async listMembers(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<OrganizationMember[]> {
    return this.organizations.listMembers(id, user.id);
  }

  // V2 Stream 07 — device matrix for fleet governance: every member's
  // devices, last-seen + pending capability count. OWNER/ADMIN only.
  @Get(':id/devices')
  async listDevices(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<DeviceMatrixRow[]> {
    return this.organizations.listDevices(id, user.id);
  }

  /**
   * The policy this client must obey, for the signed-in user.
   *
   * Deliberately not under `:id`: a client does not know which organizations
   * its user belongs to, and should not have to ask. The answer is the
   * intersection of all of them, so belonging to a permissive organization
   * cannot loosen a stricter one.
   */
  @Get('policy/effective')
  async effectivePolicy(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(effectivePolicyQuerySchema)) query: EffectivePolicyQueryDto = {},
  ): Promise<EffectivePolicy> {
    return this.policies.effectiveForUser(user.id, {
      desktopScreen: query.capabilities === 'desktop-screen',
    });
  }

  @Get(':id/policy')
  async organizationPolicy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<EffectivePolicy> {
    return this.policies.forOrganization(id, user.id);
  }

  /** F100: the organization's runner policy; any member may read it. */
  @Get(':id/runner-policy')
  async runnerPolicy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<RunnerPolicy> {
    return this.policies.runnerPolicyForOrganization(id, user.id);
  }

  @Put(':id/policy')
  async updatePolicy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateOrganizationPolicySchema)) dto: UpdateOrganizationPolicyDto,
  ): Promise<EffectivePolicy> {
    return this.policies.update(id, user.id, dto);
  }

  @Post(':id/members')
  @HttpCode(HttpStatus.CREATED)
  async addMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(addMemberSchema)) dto: AddMemberDto,
  ): Promise<OrganizationMember> {
    return this.organizations.addMember(id, user.id, dto);
  }
}
