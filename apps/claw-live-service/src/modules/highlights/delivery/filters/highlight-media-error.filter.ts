import { type ArgumentsHost, Catch, type ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';

import { HighlightError } from '../../contracts/errors/highlight.error';
import { HIGHLIGHT_MEDIA_ERROR_STATUS } from '../constants/highlight-delivery.constants';

/** A refusal is its status and stable code, never anything about the request or the file. */
@Catch(HighlightError)
export class HighlightMediaErrorFilter implements ExceptionFilter {
  catch(error: HighlightError, host: ArgumentsHost): void {
    const statusCode = HIGHLIGHT_MEDIA_ERROR_STATUS[error.code] ?? HttpStatus.UNPROCESSABLE_ENTITY;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(statusCode)
      .setHeader('Cache-Control', 'private, no-store')
      .json({ statusCode, message: error.code, errorCode: error.code });
  }
}
