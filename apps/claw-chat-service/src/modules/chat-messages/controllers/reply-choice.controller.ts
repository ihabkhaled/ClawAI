import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';

import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type AuthenticatedUser } from '../../../common/types';
import { type ReplyChoiceDto, replyChoiceSchema } from '../dto/reply-choice.dto';
import { ReplyChoiceService } from '../services/reply-choice.service';
import type { ReplyChoiceResult } from '../types/reply-choice.types';

@Controller('chat-messages')
export class ReplyChoiceController {
  constructor(private readonly replyChoices: ReplyChoiceService) {}

  /** The answer of a comparison this chat goes on with; can be changed until the next message. */
  @Post('thread/:threadId/reply-choice')
  @HttpCode(HttpStatus.OK)
  async choose(
    @Param('threadId') threadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(replyChoiceSchema)) dto: ReplyChoiceDto,
  ): Promise<ReplyChoiceResult> {
    return this.replyChoices.choose({ userId: user.id, threadId, messageId: dto.messageId });
  }
}
