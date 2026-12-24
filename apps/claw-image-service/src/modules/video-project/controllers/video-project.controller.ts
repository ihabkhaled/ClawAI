import { Controller, Get, Header, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';

import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type AuthenticatedUser } from '../../../common/types';
import {
  type ListVideoProjectsQueryDto,
  listVideoProjectsQuerySchema,
  videoProjectIdParamSchema,
} from '../dto/video-project.dto';
import { VideoProjectCreateService } from '../services/video-project-create.service';
import { VideoProjectLifecycleService } from '../services/video-project-lifecycle.service';
import type { VideoProjectView } from '../types/video-project-view.types';

const idPipe = new ZodValidationPipe(videoProjectIdParamSchema);
const queryPipe = new ZodValidationPipe(listVideoProjectsQuerySchema);

/** The user's routes of a video project. Every one names the signed-in user; a stranger's id is a 404. */
@Controller('video-projects')
export class VideoProjectController {
  constructor(
    private readonly lifecycle: VideoProjectLifecycleService,
    private readonly creator: VideoProjectCreateService,
  ) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(queryPipe) query: ListVideoProjectsQueryDto,
  ): Promise<{ items: VideoProjectView[]; nextCursor: string | null }> {
    return this.lifecycle.list(user.id, query.limit, query.cursor);
  }

  @Get(':id')
  async get(
    @Param('id', idPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<VideoProjectView> {
    return this.lifecycle.get(user.id, id);
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  async start(
    @Param('id', idPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<VideoProjectView> {
    return this.lifecycle.start(user.id, id);
  }

  @Post(':id/stop')
  @HttpCode(HttpStatus.OK)
  async stop(
    @Param('id', idPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<VideoProjectView> {
    return this.lifecycle.stop(user.id, id);
  }

  @Post(':id/retry')
  async retry(
    @Param('id', idPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<VideoProjectView> {
    this.lifecycle.assertOn();
    return this.creator.retry(user.id, id);
  }

  @Post(':id/shots/:shotId/retry')
  async retryShot(
    @Param('id', idPipe) id: string,
    @Param('shotId', new ZodValidationPipe(z.string().min(1).max(64))) shotId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<VideoProjectView> {
    this.lifecycle.assertOn();
    return this.creator.retryShot(user.id, id, shotId);
  }

  @Get(':id/captions')
  @Header('Content-Type', 'text/vtt; charset=utf-8')
  async captions(
    @Param('id', idPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<string> {
    return this.lifecycle.requireCaptions(user.id, id);
  }
}
