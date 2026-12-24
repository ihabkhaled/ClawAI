import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type AuthenticatedUser, Permission, UserRole } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { resolveLocale } from '../../catalog/utilities/resolve-locale.utility';
import { CONNECTIONS_CACHE_CONTROL } from '../constants/platform-connections.constants';
import {
  connectionSlugSchema,
  type PermissionBody,
  permissionBodySchema,
} from '../dto/platform-connections.dto';
import { type InstallToolsOutcome } from '../../runtime/types/install-tools.types';
import { PlatformConnectionsService } from '../services/platform-connections.service';
import { type ConnectionToolView, type ConnectionView } from '../types/platform-connections.types';

const SLUG_PIPE = new ZodValidationPipe(connectionSlugSchema);

/** The user's connected platforms. The owner is always the JWT user. */
@Controller('plugins/connections')
export class PlatformConnectionsController {
  constructor(private readonly connections: PlatformConnectionsService) {}

  @Get()
  @RequirePermissions(Permission.PLUGINS_USE)
  @Header('Cache-Control', CONNECTIONS_CACHE_CONTROL)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('accept-language') acceptLanguage: string | undefined,
  ): Promise<ConnectionView[]> {
    return this.connections.list(
      user.id,
      user.role === UserRole.ADMIN,
      resolveLocale(undefined, acceptLanguage),
    );
  }

  @Patch(':slug/permissions')
  @RequirePermissions(Permission.PLUGINS_INSTALL)
  @Header('Cache-Control', CONNECTIONS_CACHE_CONTROL)
  setPermission(
    @CurrentUser() user: AuthenticatedUser,
    @Param('slug', SLUG_PIPE) slug: string,
    @Body(new ZodValidationPipe(permissionBodySchema)) body: PermissionBody,
  ): Promise<ConnectionToolView[]> {
    return this.connections.setPermission(user.id, slug, body);
  }

  @Post(':slug/refresh-tools')
  @HttpCode(200)
  @RequirePermissions(Permission.PLUGINS_INSTALL)
  @Header('Cache-Control', CONNECTIONS_CACHE_CONTROL)
  refreshTools(
    @CurrentUser() user: AuthenticatedUser,
    @Param('slug', SLUG_PIPE) slug: string,
  ): Promise<InstallToolsOutcome> {
    return this.connections.refreshTools(user.id, slug);
  }

  @Delete(':slug')
  @HttpCode(204)
  @RequirePermissions(Permission.PLUGINS_INSTALL)
  async disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('slug', SLUG_PIPE) slug: string,
  ): Promise<void> {
    await this.connections.disconnect(user.id, slug);
  }
}
