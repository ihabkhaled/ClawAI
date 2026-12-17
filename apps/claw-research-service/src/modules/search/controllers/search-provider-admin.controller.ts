import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { Permission, UserRole } from '@claw/shared-types';
import { RequirePermissions } from '@claw/shared-entitlements';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type CreateProviderFromTemplateDto,
  createProviderFromTemplateSchema,
  type DuplicateProviderDto,
  duplicateProviderSchema,
  type UpdateProviderTemplateDto,
  updateProviderTemplateSchema,
  type VendorKeyDto,
  vendorKeySchema,
} from '../dto/search-provider-template.dto';
import { SearchProviderLifecycleService } from '../services/search-provider-lifecycle.service';
import { SearchProviderTemplateService } from '../services/search-provider-template.service';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type { SanitizedSearchProvider } from '../types/sanitized-search-provider.types';
import type {
  ArchiveResult,
  ProviderUsage,
  VendorKeyResult,
} from '../types/search-provider-admin.types';
import type {
  SearchProviderTemplateDetail,
  SearchProviderTemplateView,
} from '../types/search-provider-template.types';

/**
 * Templates and the provider actions that need more than a field edit. Every route is administrator only (the roles
 * guard and the admin permission), and every change is audited. A key is write-only: it is read from the body, encrypted
 * and never returned, logged or audited.
 */
@Controller('research')
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
export class SearchProviderAdminController {
  constructor(
    private readonly templates: SearchProviderTemplateService,
    private readonly lifecycle: SearchProviderLifecycleService,
  ) {}

  @Get('search-provider-templates')
  listTemplates(): Promise<SearchProviderTemplateView[]> {
    return this.templates.list();
  }

  @Get('search-provider-templates/:id')
  templateDetail(@Param('id') id: string): Promise<SearchProviderTemplateDetail> {
    return this.templates.detail(id);
  }

  /** Edit a template or switch it off or on. Audited; the seed never overwrites an edited template. */
  @Patch('search-provider-templates/:id')
  updateTemplate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateProviderTemplateSchema)) dto: UpdateProviderTemplateDto,
  ): Promise<SearchProviderTemplateView> {
    return this.templates.update(id, dto, user.id);
  }

  @Post('search-providers/from-template')
  @HttpCode(HttpStatus.CREATED)
  createFromTemplate(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProviderFromTemplateSchema))
    dto: CreateProviderFromTemplateDto,
  ): Promise<SanitizedSearchProvider> {
    return this.templates.createProvider(dto, user.id);
  }

  @Post('search-providers/vendor-key')
  @HttpCode(HttpStatus.OK)
  setVendorKey(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(vendorKeySchema)) dto: VendorKeyDto,
  ): Promise<VendorKeyResult> {
    return this.lifecycle.setVendorKey(dto, user.id);
  }

  @Post('search-providers/:id/duplicate')
  @HttpCode(HttpStatus.CREATED)
  duplicate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(duplicateProviderSchema)) dto: DuplicateProviderDto,
  ): Promise<SanitizedSearchProvider> {
    return this.lifecycle.duplicate(id, dto, user.id);
  }

  @Get('search-providers/:id/usage')
  usage(@Param('id') id: string): Promise<ProviderUsage> {
    return this.lifecycle.usage(id);
  }

  @Post('search-providers/:id/archive')
  @HttpCode(HttpStatus.OK)
  archive(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string): Promise<ArchiveResult> {
    return this.lifecycle.archive(id, user.id);
  }

  @Post('search-providers/:id/clear-credit')
  @HttpCode(HttpStatus.OK)
  clearCredit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<SanitizedSearchProvider> {
    return this.lifecycle.clearCredit(id, user.id);
  }
}
