import { Body, Controller, Delete, Get, Header, HttpCode, Param, Put } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type AuthenticatedUser, Permission } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { OAUTH_APP_CACHE_CONTROL } from '../constants/oauth-apps.constants';
import {
  oauthAppNameSchema,
  type PutOAuthAppBody,
  putOAuthAppBodySchema,
} from '../dto/oauth-app.dto';
import { OAuthAppsAdminService } from '../services/oauth-apps-admin.service';
import { type OAuthAppView } from '../types/oauth-app.types';

/** OAuth client apps for the platforms users sign in to (PLUGINS_ADMIN). A secret goes in, never out. */
@RequirePermissions(Permission.PLUGINS_ADMIN)
@Controller('plugins/admin/oauth-apps')
export class OAuthAppsAdminController {
  constructor(private readonly apps: OAuthAppsAdminService) {}

  @Get()
  @Header('Cache-Control', OAUTH_APP_CACHE_CONTROL)
  list(): Promise<OAuthAppView[]> {
    return this.apps.list();
  }

  @Put(':name')
  @Header('Cache-Control', OAUTH_APP_CACHE_CONTROL)
  put(
    @CurrentUser() user: AuthenticatedUser,
    @Param('name', new ZodValidationPipe(oauthAppNameSchema)) name: string,
    @Body(new ZodValidationPipe(putOAuthAppBodySchema)) body: PutOAuthAppBody,
  ): Promise<OAuthAppView> {
    return this.apps.put(user.id, name, body);
  }

  @Delete(':name')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('name', new ZodValidationPipe(oauthAppNameSchema)) name: string,
  ): Promise<void> {
    await this.apps.remove(user.id, name);
  }
}
