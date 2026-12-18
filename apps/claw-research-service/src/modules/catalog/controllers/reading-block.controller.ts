import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { Permission, UserRole } from '@claw/shared-types';
import { RequirePermissions } from '@claw/shared-entitlements';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import { CATALOG_BLOCK_ROUTE } from '../constants/catalog.constants';
import { type CreateReadingBlockDto, createReadingBlockSchema } from '../dto/catalog-block.dto';
import { ReadingBlockService } from '../services/reading-block.service';
import type { CatalogBlockView } from '../types/catalog.types';

/** The admin block list: a domain blocked here is refused by every reader at once. Every change is audited. */
@Controller(CATALOG_BLOCK_ROUTE)
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.RESEARCH_PROVIDERS_MANAGE)
export class ReadingBlockController {
  constructor(private readonly blocks: ReadingBlockService) {}

  @Get()
  list(): Promise<CatalogBlockView[]> {
    return this.blocks.list();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  add(
    @Body(new ZodValidationPipe(createReadingBlockSchema)) dto: CreateReadingBlockDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CatalogBlockView> {
    return this.blocks.add(dto, user.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.blocks.remove(id, user.id);
  }
}
