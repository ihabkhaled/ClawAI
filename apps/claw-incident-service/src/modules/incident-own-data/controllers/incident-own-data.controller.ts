import { Controller, Delete, Get, Query } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import type { AuthenticatedUser } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { INCIDENT_OWN_DATA_ROUTE } from '../../incidents/constants/incident-routes.constants';
import {
  type IncidentEventPageDto,
  incidentEventPageSchema,
} from '../../incidents/dto/incident-page.dto';
import type {
  IncidentPage,
  OwnIncidentDeletionView,
  OwnIncidentEventView,
} from '../../incidents/types/incident-view.types';
import { IncidentOwnDataService } from '../services/incident-own-data.service';

/** The account is always the one of the verified token: there is no user id to pass. */
@Controller(INCIDENT_OWN_DATA_ROUTE)
export class IncidentOwnDataController {
  constructor(private readonly ownData: IncidentOwnDataService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(incidentEventPageSchema)) page: IncidentEventPageDto,
  ): Promise<IncidentPage<OwnIncidentEventView>> {
    return this.ownData.list(user.id, page);
  }

  @Delete()
  deleteAll(@CurrentUser() user: AuthenticatedUser): Promise<OwnIncidentDeletionView> {
    return this.ownData.deleteAll(user.id);
  }
}
