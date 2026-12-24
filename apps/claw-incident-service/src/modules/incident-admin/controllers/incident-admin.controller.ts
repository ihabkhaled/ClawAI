import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
  Query,
  UseFilters,
} from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type AuthenticatedUser, Permission, UserRole } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { INCIDENT_ADMIN_ROUTE } from '../../incidents/constants/incident-routes.constants';
import { INCIDENT_FIX_REVIEW } from '../../incidents/constants/incident-tokens.constants';
import {
  type IncidentAdminListDto,
  incidentAdminListSchema,
  incidentEventIdParamSchema,
  incidentIdParamSchema,
  type ReleaseQuarantineDto,
  releaseQuarantineSchema,
  type UpdateIncidentConfigDto,
  updateIncidentConfigSchema,
} from '../../incidents/dto/incident-admin.dto';
import {
  fixRequestIdParamSchema,
  type FixReviewDto,
  fixReviewSchema,
} from '../../incidents/dto/incident-fix.dto';
import {
  type IncidentEventPageDto,
  incidentEventPageSchema,
  type IncidentRowPageDto,
  incidentRowPageSchema,
} from '../../incidents/dto/incident-page.dto';
import type { IncidentAuditView } from '../../incidents/types/incident-audit.types';
import type { IncidentConfigView } from '../../incidents/types/incident-config.types';
import type { FixRequestView } from '../../incidents/types/incident-fix.types';
import type { IncidentFixReviewPort } from '../../incidents/types/incident-ports.types';
import type {
  IncidentPage,
  IncidentView,
  QuarantinedEventView,
} from '../../incidents/types/incident-view.types';
import { IncidentAdminDeniedFilter } from '../filters/incident-admin-denied.filter';
import { IncidentAdminService } from '../services/incident-admin.service';
import { IncidentQuarantineService } from '../services/incident-quarantine.service';
import type { QuarantineReleaseView } from '../types/incident-admin.types';

/** Admins only, on every route, with the same two permissions as the settings page. */
@Controller(INCIDENT_ADMIN_ROUTE)
@UseFilters(IncidentAdminDeniedFilter)
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
export class IncidentAdminController {
  constructor(
    private readonly admin: IncidentAdminService,
    private readonly quarantine: IncidentQuarantineService,
    @Inject(INCIDENT_FIX_REVIEW) private readonly fixes: IncidentFixReviewPort,
  ) {}

  @Get('fix-requests')
  listFixRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(incidentRowPageSchema)) page: IncidentRowPageDto,
  ): Promise<IncidentPage<FixRequestView>> {
    return this.fixes.list(user.id, page);
  }

  @Post('fix-requests/:id/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)
  reviewFixRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(fixRequestIdParamSchema)) id: string,
    @Body(new ZodValidationPipe(fixReviewSchema)) body: FixReviewDto,
  ): Promise<FixRequestView> {
    return this.fixes.review(user.id, id, body);
  }

  @Get('config')
  listConfig(): Promise<IncidentConfigView[]> {
    return this.admin.listConfig();
  }

  @Put('config')
  @RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)
  updateConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateIncidentConfigSchema)) body: UpdateIncidentConfigDto,
  ): Promise<IncidentConfigView> {
    return this.admin.updateConfig(user.id, body);
  }

  @Get('incidents')
  listIncidents(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(incidentAdminListSchema)) page: IncidentAdminListDto,
  ): Promise<IncidentPage<IncidentView>> {
    return this.admin.listIncidents(user.id, page);
  }

  @Get('incidents/:id')
  readIncident(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(incidentIdParamSchema)) id: string,
  ): Promise<IncidentView> {
    return this.admin.readIncident(user.id, id);
  }

  @Get('audit')
  listAudit(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(incidentRowPageSchema)) page: IncidentRowPageDto,
  ): Promise<IncidentPage<IncidentAuditView>> {
    return this.admin.listAudit(user.id, page);
  }

  @Get('quarantine')
  listQuarantine(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(incidentEventPageSchema)) page: IncidentEventPageDto,
  ): Promise<IncidentPage<QuarantinedEventView>> {
    return this.quarantine.list(user.id, page);
  }

  @Get('quarantine/:eventId')
  readQuarantined(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId', new ZodValidationPipe(incidentEventIdParamSchema)) eventId: string,
  ): Promise<QuarantinedEventView> {
    return this.quarantine.read(user.id, eventId);
  }

  @Post('quarantine/:eventId/release')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)
  releaseQuarantined(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId', new ZodValidationPipe(incidentEventIdParamSchema)) eventId: string,
    @Body(new ZodValidationPipe(releaseQuarantineSchema)) body: ReleaseQuarantineDto,
  ): Promise<QuarantineReleaseView> {
    return this.quarantine.release(user.id, eventId, body.reason);
  }
}
