import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type CreateVideoProjectDto,
  createVideoProjectSchema,
  directorLimitsQuerySchema,
  type LinkVideoProjectMessageDto,
  linkVideoProjectMessageSchema,
  type OwnerQueryDto,
  ownerQuerySchema,
  type PreflightVideoProjectDto,
  preflightVideoProjectSchema,
  type ProjectByKeyQueryDto,
  projectByKeyQuerySchema,
  videoProjectIdParamSchema,
} from '../dto/video-project.dto';
import { VideoDirectorLimitsService } from '../services/video-director-limits.service';
import { VideoProjectCreateService } from '../services/video-project-create.service';
import { VideoProjectLifecycleService } from '../services/video-project-lifecycle.service';
import type { DirectorLimitsAnswer } from '../types/video-director-limits.types';
import type {
  CreateRefusal,
  CreateVideoRequest,
  VideoPreflightAnswer,
  VideoPreflightRequest,
} from '../types/video-project-plan.types';
import type { VideoProjectView } from '../types/video-project-view.types';

/** chat-service's door: a service token authenticates every route, the user id is named in the body or query. */
@Controller('internal/video-projects')
@UseGuards(ServiceTokenGuard)
export class InternalVideoProjectController {
  constructor(
    private readonly lifecycle: VideoProjectLifecycleService,
    private readonly creator: VideoProjectCreateService,
    private readonly limits: VideoDirectorLimitsService,
  ) {}

  @Public()
  @Get('director-limits')
  directorLimits(
    @Query(new ZodValidationPipe(directorLimitsQuerySchema)) query: Partial<OwnerQueryDto>,
  ): Promise<DirectorLimitsAnswer> {
    return this.limits.read(query.userId);
  }

  @Public()
  @Post('preflight')
  @HttpCode(HttpStatus.OK)
  preflight(
    @Body(new ZodValidationPipe(preflightVideoProjectSchema)) dto: PreflightVideoProjectDto,
  ): Promise<VideoPreflightAnswer> {
    return this.creator.preflight(dto as VideoPreflightRequest);
  }

  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  async create(
    @Body(new ZodValidationPipe(createVideoProjectSchema)) dto: CreateVideoProjectDto,
  ): Promise<{ projectId?: string; view?: VideoProjectView; refusal?: CreateRefusal }> {
    const result = await this.creator.create(dto as CreateVideoRequest);
    return result.ok
      ? { projectId: result.projectId, view: result.view }
      : { refusal: result.refusal };
  }

  @Public()
  @Get('by-key')
  byKey(
    @Query(new ZodValidationPipe(projectByKeyQuerySchema)) query: ProjectByKeyQueryDto,
  ): Promise<{ projectId?: string }> {
    return this.creator.findByKey(query.userId, query.idempotencyKey);
  }

  @Public()
  @Get(':id')
  async get(
    @Param('id', new ZodValidationPipe(videoProjectIdParamSchema)) id: string,
    @Query(new ZodValidationPipe(ownerQuerySchema)) query: OwnerQueryDto,
  ): Promise<VideoProjectView> {
    return this.lifecycle.get(query.userId, id);
  }

  @Public()
  @Post(':id/assistant-message')
  @HttpCode(HttpStatus.OK)
  async link(
    @Param('id', new ZodValidationPipe(videoProjectIdParamSchema)) id: string,
    @Body(new ZodValidationPipe(linkVideoProjectMessageSchema)) dto: LinkVideoProjectMessageDto,
  ): Promise<{ linked: 0 | 1 }> {
    return this.lifecycle.linkAssistantMessage(dto.userId, id, dto.assistantMessageId);
  }
}
