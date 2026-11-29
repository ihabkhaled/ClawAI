import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';

import { HighlightError } from '../../contracts/errors/highlight.error';
import {
  HIGHLIGHT_DEFAULT_ERROR_STATUS,
  HIGHLIGHT_ERROR_STATUS,
} from '../constants/highlight-http.constants';

/**
 * A port or service failure becomes its HTTP status and its stable code, which the client
 * translates. The body never carries other text.
 */
@Catch(HighlightError)
export class HighlightErrorFilter implements ExceptionFilter {
  catch(error: HighlightError, host: ArgumentsHost): void {
    const statusCode = HIGHLIGHT_ERROR_STATUS[error.code] ?? HIGHLIGHT_DEFAULT_ERROR_STATUS;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(statusCode)
      .json({ statusCode, message: error.code, errorCode: error.code });
  }
}
