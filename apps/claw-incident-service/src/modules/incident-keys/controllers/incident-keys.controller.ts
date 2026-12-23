import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import type { AuthenticatedUser } from '@claw/shared-types';
import type { Request } from 'express';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { INCIDENT_ROUTE } from '../../incidents/constants/incident-routes.constants';
import {
  incidentKeyIdParamSchema,
  type RegisterIncidentKeyDto,
  registerIncidentKeySchema,
  type RotateIncidentKeyDto,
  rotateIncidentKeySchema,
} from '../../incidents/dto/incident-key.dto';
import type {
  IncidentChallengeView,
  IncidentKeyView,
} from '../../incidents/types/incident-key.types';
import { IncidentKeysService } from '../services/incident-keys.service';

@Controller(INCIDENT_ROUTE)
export class IncidentKeysController {
  constructor(private readonly keys: IncidentKeysService) {}

  @Get('challenge')
  @Header('Cache-Control', 'no-store')
  challenge(@CurrentUser() user: AuthenticatedUser): Promise<IncidentChallengeView> {
    return this.keys.issueChallenge(user.id);
  }

  @Get('keys')
  list(@CurrentUser() user: AuthenticatedUser): Promise<IncidentKeyView[]> {
    return this.keys.list(user.id);
  }

  @Post('keys')
  register(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(registerIncidentKeySchema)) dto: RegisterIncidentKeyDto,
    @Req() request: Request,
  ): Promise<IncidentKeyView> {
    return this.keys.register(user.id, dto, request);
  }

  @Post('keys/:id/rotate')
  rotate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(incidentKeyIdParamSchema)) keyId: string,
    @Body(new ZodValidationPipe(rotateIncidentKeySchema)) dto: RotateIncidentKeyDto,
    @Req() request: Request,
  ): Promise<IncidentKeyView> {
    return this.keys.rotate(user.id, keyId, dto, request);
  }

  @Delete('keys/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(incidentKeyIdParamSchema)) keyId: string,
  ): Promise<void> {
    return this.keys.revoke(user.id, keyId);
  }
}
