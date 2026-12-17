import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { Permission, UserRole } from '@claw/shared-types';
import { RequirePermissions } from '@claw/shared-entitlements';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type CreateSearchProviderDto,
  createSearchProviderSchema,
} from '../dto/create-search-provider.dto';
import {
  type UpdateSearchProviderDto,
  updateSearchProviderSchema,
} from '../dto/update-search-provider.dto';
import { SearchProviderLifecycleService } from '../services/search-provider-lifecycle.service';
import {
  providerKindDetails,
  providerKindSummaries,
} from '../utilities/provider-kind-catalogue.utility';
import { SearchProviderService } from '../services/search-provider.service';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type {
  ProviderKindDetail,
  ProviderKindSummary,
} from '../types/provider-kind-catalogue.types';
import type { SanitizedSearchProvider } from '../types/sanitized-search-provider.types';
import type { ProviderTryResult, SearchProviderChoice } from '../types/search-provider-admin.types';
import type { ProviderHealthResult } from '../types/search.types';

@Controller('research/search-providers')
export class SearchProviderController {
  constructor(
    private readonly service: SearchProviderService,
    private readonly lifecycle: SearchProviderLifecycleService,
  ) {}

  // The full list and one provider's config are for ADMINS (Q6): they carry base URLs, mappings, status and
  // out-of-credit state. A research user calling the list (a browser tab or cached bundle from before this
  // change) gets the reduced row only: id, name, kind, enabled, the four fields the chat composer reads. The
  // composer itself now reads `choices`. `choices` is declared before `:id` so the path is never taken for an id.
  @Get()
  @RequirePermissions(Permission.RESEARCH_USE)
  list(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SanitizedSearchProvider[] | SearchProviderChoice[]> {
    return user.role === String(UserRole.ADMIN) ? this.service.list() : this.service.choices();
  }

  @Get('choices')
  @RequirePermissions(Permission.RESEARCH_USE)
  choices(): Promise<SearchProviderChoice[]> {
    return this.service.choices();
  }

  // The kinds catalogue (declared before `:id`, or "kinds" would be read as an id). Any researcher may read the labels;
  // the details (default addresses, key rules, accepted config, engines) help write a provider and are admin only.
  @Get('kinds')
  @RequirePermissions(Permission.RESEARCH_USE)
  kinds(): ProviderKindSummary[] {
    return providerKindSummaries();
  }

  @Get('kinds/details')
  @Roles(UserRole.ADMIN)
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  kindDetails(): ProviderKindDetail[] {
    return providerKindDetails();
  }

  @Get(':id')
  @Roles(UserRole.ADMIN)
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  getOne(@Param('id') id: string): Promise<SanitizedSearchProvider> {
    return this.service.getById(id);
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSearchProviderSchema))
    dto: CreateSearchProviderDto,
  ): Promise<SanitizedSearchProvider> {
    return this.service.create(dto, user.id);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateSearchProviderSchema))
    dto: UpdateSearchProviderDto,
  ): Promise<SanitizedSearchProvider> {
    return this.service.update(id, dto, user.id);
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN)
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string): Promise<void> {
    // Delete is archive: the run history stays and the name is freed.
    await this.lifecycle.archive(id, user.id);
  }

  @Post(':id/try')
  @Roles(UserRole.ADMIN)
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  @HttpCode(HttpStatus.OK)
  tryOut(@Param('id') id: string): Promise<ProviderTryResult> {
    return this.service.tryOut(id);
  }

  @Post(':id/test')
  @Roles(UserRole.ADMIN)
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  @HttpCode(HttpStatus.OK)
  test(@Param('id') id: string): Promise<ProviderHealthResult> {
    return this.service.testConnection(id);
  }
}
