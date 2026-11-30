import {
  Body,
  Controller,
  Delete,
  Get,
  type MessageEvent,
  Param,
  Post,
  Query,
  Res,
  Sse,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { type Observable } from 'rxjs';
import { type Response } from 'express';
import { Permission } from '@claw/shared-types';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type PullJob, type RuntimeConfig } from '../../generated/prisma';
import { Public } from '../../app/decorators/public.decorator';
import { AllowServiceToken } from '../../app/decorators/allow-service-token.decorator';
import { SkipLogging } from '../../app/decorators/skip-logging.decorator';
import { ZodValidationPipe } from '../../app/pipes/zod-validation.pipe';
import { type PaginatedResult } from '../../common/types';
import { callerDisconnectSignal } from '../../common/utilities/caller-disconnect.utility';
import { OllamaService } from './ollama.service';
import { type PullModelDto, pullModelSchema } from './dto/pull-model.dto';
import { type AssignRoleDto, assignRoleSchema } from './dto/assign-role.dto';
import { type GenerateDto, generateSchema } from './dto/generate.dto';
import { type ChatDto, chatSchema } from './dto/chat.dto';
import { type ChatResponse } from './types/ollama-chat.types';
import { type ListModelsQueryDto, listModelsQuerySchema } from './dto/list-models-query.dto';
import { type ListCatalogQueryDto, listCatalogQuerySchema } from './dto/list-catalog-query.dto';
import {
  type GenerateResponse,
  type LocalModel,
  type LocalModelRoleAssignment,
  type RuntimeHealth,
} from './types/ollama.types';
import type { CatalogEntryWithInstallStatus } from './types/catalog.types';

@Controller('ollama')
export class OllamaController {
  constructor(private readonly ollamaService: OllamaService) {}

  @Get('models')
  async listModels(
    @Query(new ZodValidationPipe(listModelsQuerySchema)) query: ListModelsQueryDto,
  ): Promise<PaginatedResult<LocalModel>> {
    return this.ollamaService.getModels(query);
  }

  @Get('catalog')
  async listCatalog(
    @Query(new ZodValidationPipe(listCatalogQuerySchema)) query: ListCatalogQueryDto,
  ): Promise<PaginatedResult<CatalogEntryWithInstallStatus>> {
    return this.ollamaService.getCatalog(query);
  }

  @Get('catalog/:id')
  async getCatalogEntry(@Param('id') id: string): Promise<CatalogEntryWithInstallStatus> {
    return this.ollamaService.getCatalogEntry(id);
  }

  @Post('catalog/:id/pull')
  @RequirePermissions(Permission.ADMIN_MODELS_MANAGE)
  async pullFromCatalog(@Param('id') id: string): Promise<{ pullJobId: string }> {
    return this.ollamaService.pullFromCatalog(id);
  }

  @Get('pull-jobs')
  async getPullJobs(): Promise<PullJob[]> {
    return this.ollamaService.getPullJobs();
  }

  @Sse('pull-jobs/:id/progress')
  @SkipLogging()
  @SkipThrottle()
  getPullJobProgress(@Param('id') id: string): Observable<MessageEvent> {
    return this.ollamaService.getPullJobProgress(id);
  }

  @Delete('models/:id')
  @RequirePermissions(Permission.ADMIN_MODELS_MANAGE)
  async deleteModel(@Param('id') id: string): Promise<void> {
    return this.ollamaService.deleteModel(id);
  }

  @Delete('pull-jobs/:id')
  @RequirePermissions(Permission.ADMIN_MODELS_MANAGE)
  async cancelPullJob(@Param('id') id: string): Promise<PullJob> {
    return this.ollamaService.cancelPullJob(id);
  }

  @Post('pull')
  @RequirePermissions(Permission.ADMIN_MODELS_MANAGE)
  async pullModel(
    @Body(new ZodValidationPipe(pullModelSchema)) dto: PullModelDto,
  ): Promise<LocalModel> {
    return this.ollamaService.pullModel(dto);
  }

  @Post('assign-role')
  @RequirePermissions(Permission.ADMIN_MODELS_MANAGE)
  async assignRole(
    @Body(new ZodValidationPipe(assignRoleSchema)) dto: AssignRoleDto,
  ): Promise<LocalModelRoleAssignment> {
    return this.ollamaService.assignRole(dto);
  }

  // ADR-144: inference costs compute, so it needs a user JWT or the
  // inter-service token. It was @Public() — anyone who reached nginx could run it.
  @AllowServiceToken()
  @Post('generate')
  async generate(
    @Body(new ZodValidationPipe(generateSchema)) dto: GenerateDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<GenerateResponse> {
    // A caller that stops or gives up cancels the model run too.
    return this.ollamaService.generate(dto, callerDisconnectSignal(response));
  }

  @AllowServiceToken()
  @Post('chat')
  async chat(
    @Body(new ZodValidationPipe(chatSchema)) dto: ChatDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ChatResponse> {
    return this.ollamaService.chat(dto, callerDisconnectSignal(response));
  }

  @Public()
  @Get('health')
  async healthCheck(@Query('runtime') runtime: string): Promise<RuntimeHealth> {
    return this.ollamaService.checkHealth(runtime || 'OLLAMA');
  }

  @Get('runtimes')
  async getRuntimes(): Promise<RuntimeConfig[]> {
    return this.ollamaService.getRuntimes();
  }
}
