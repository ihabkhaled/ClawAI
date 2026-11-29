import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import {
  type AuthenticatedUser,
  type HighlightAdminPolicyView,
  Permission,
} from '@claw/shared-types';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HighlightPolicyAdminService } from '../../policy/services/highlight-policy-admin.service';
import {
  highlightPolicyRollbackBodySchema,
  highlightPolicyUpdateBodySchema,
} from '../dto/highlight-admin.dto';
import type {
  HighlightPolicyRollbackBody,
  HighlightPolicyUpdateBody,
} from '../types/highlight-admin.types';

@UseGuards(PermissionGuard)
@RequirePermissions(Permission.ADMIN_HIGHLIGHTS_MANAGE)
@UseFilters(HighlightErrorFilter)
@Controller('highlights/admin/policy')
export class HighlightPolicyAdminController {
  constructor(private readonly policies: HighlightPolicyAdminService) {}

  @Get()
  current(): Promise<HighlightAdminPolicyView> {
    return this.policies.current();
  }

  @Put()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightPolicyUpdateBodySchema)) body: HighlightPolicyUpdateBody,
  ): Promise<HighlightAdminPolicyView> {
    return this.policies.update({
      adminId: user.id,
      baseVersion: body.baseVersion,
      config: body.config,
      note: body.note ?? null,
    });
  }

  @Post('rollback')
  @HttpCode(HttpStatus.OK)
  rollback(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightPolicyRollbackBodySchema))
    body: HighlightPolicyRollbackBody,
  ): Promise<HighlightAdminPolicyView> {
    return this.policies.rollback({ adminId: user.id, version: body.version });
  }
}
