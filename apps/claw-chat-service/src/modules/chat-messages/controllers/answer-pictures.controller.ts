import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';

import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { type AuthenticatedUser } from '../../../common/types';
import { AnswerPicturesService } from '../services/answer-pictures.service';
import type {
  AnswerPicturesResponse,
  AnswerPicturesSettings,
} from '../types/answer-pictures.types';

@Controller('chat-messages')
export class AnswerPicturesController {
  constructor(private readonly answerPictures: AnswerPicturesService) {}

  /** Whether answers have picture cards, and how old an answer may be to get them. */
  @Get('pictures/settings')
  publicSettings(): AnswerPicturesSettings {
    return this.answerPictures.publicSettings();
  }

  /** The picture cards of one of the caller's answers; the first ask of a fresh answer starts making them. */
  @Post(':messageId/pictures')
  @HttpCode(HttpStatus.OK)
  async open(
    @Param('messageId') messageId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AnswerPicturesResponse> {
    return this.answerPictures.open({ messageId, userId: user.id });
  }
}
