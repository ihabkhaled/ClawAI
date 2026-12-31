import { Body, Controller, Param, Post } from '@nestjs/common';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { type AuthenticatedUser } from '../../../common/types';
import { type ChatMessage } from '../../../generated/prisma';
import {
  DEEP_RESEARCH_ID_SCHEMA,
  DEEP_RESEARCH_PREFLIGHT_SCHEMA,
} from '../constants/deep-research-preflight-schema.constants';
import { DeepResearchChatService } from '../services/deep-research-chat.service';
import { DeepResearchThreadSeedService } from '../services/deep-research-thread-seed.service';
import type {
  DeepResearchPreflight,
  DeepResearchPreflightBody,
} from '../types/deep-research.types';

@Controller('deep-research')
export class DeepResearchController {
  constructor(
    private readonly service: DeepResearchChatService,
    private readonly threadSeed: DeepResearchThreadSeedService,
  ) {}

  /** "Use in a new chat": the job's question and report become the start of this chat. */
  @Post('threads/:threadId/jobs/:jobId')
  useInThread(
    @Param('threadId', new ZodValidationPipe(DEEP_RESEARCH_ID_SCHEMA)) threadId: string,
    @Param('jobId', new ZodValidationPipe(DEEP_RESEARCH_ID_SCHEMA)) jobId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ seeded: boolean }> {
    return this.threadSeed.seed(user.id, threadId, jobId);
  }

  /** What the chosen model can do for a report and what it would take from the user's allowance. */
  @Post('preflight')
  preflight(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(DEEP_RESEARCH_PREFLIGHT_SCHEMA)) dto: DeepResearchPreflightBody,
  ): Promise<DeepResearchPreflight> {
    return this.service.preflightFor(user.id, dto.provider, dto.model, dto.smallerReport === true);
  }

  @Post('messages/:id/stop')
  stop(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ stopped: boolean }> {
    return this.service.stop(user.id, id);
  }

  @Post('messages/:id/summary')
  summarize(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser): Promise<ChatMessage> {
    return this.service.summarize(user.id, id);
  }
}
