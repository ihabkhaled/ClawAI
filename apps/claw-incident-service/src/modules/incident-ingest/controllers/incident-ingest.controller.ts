import { Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import type { AuthenticatedUser } from '@claw/shared-types';
import type { Request } from 'express';

import { INCIDENT_ROUTE } from '../../incidents/constants/incident-routes.constants';
import type { IncidentBatchReceipt } from '../../incidents/types/incident-event.types';
import { IncidentIngestService } from '../services/incident-ingest.service';
import { toIngestRequest } from '../utilities/incident-ingest-request.utility';

@Controller(INCIDENT_ROUTE)
export class IncidentIngestController {
  constructor(private readonly ingest: IncidentIngestService) {}

  /** The body stays the raw bytes the signature covers, so no pipe parses it here. 202 means stored, nothing more. */
  @Post('events')
  @HttpCode(HttpStatus.ACCEPTED)
  async receive(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
  ): Promise<IncidentBatchReceipt> {
    return this.ingest.receive(toIngestRequest(user.id, request));
  }
}
