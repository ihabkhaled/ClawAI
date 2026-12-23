import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';

import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type AuthenticatedUser } from '../../../common/types';
import { type AnswerFileDeleteDto, answerFileDeleteSchema } from '../dto/answer-file-delete.dto';
import { FileDeleteAnswerService } from '../services/file-delete-answer.service';
import type { FileDeleteCard } from '../types/file-library.types';

/** The buttons of the file cards in a chat. */
@Controller('chat-messages')
export class FileTurnController {
  constructor(private readonly deletes: FileDeleteAnswerService) {}

  @Post(':messageId/file-delete')
  @HttpCode(HttpStatus.OK)
  answerDelete(
    @Param('messageId') messageId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(answerFileDeleteSchema)) dto: AnswerFileDeleteDto,
  ): Promise<FileDeleteCard> {
    return this.deletes.answer(user.id, messageId, dto.confirm);
  }
}
