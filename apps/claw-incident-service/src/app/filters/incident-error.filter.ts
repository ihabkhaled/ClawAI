import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

import { toHttpRefusal } from '../utilities/http-refusal.utility';

/**
 * The one place an error becomes a response. Every 401 is the same body, whichever check refused. An unexpected
 * failure is logged by class name only: a database error message can quote the row it was writing.
 */
@Catch()
export class IncidentErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(IncidentErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const refusal = toHttpRefusal(exception);
    if (refusal === null) {
      this.logger.error(
        `catch: unexpected ${exception instanceof Error ? exception.name : 'non-error value'}`,
      );
    }
    if (response.headersSent) {
      response.end();
      return;
    }
    if (refusal === null) {
      response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
        message: 'Internal server error',
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      });
      return;
    }
    if (refusal.retryAfterSeconds !== undefined) {
      response.setHeader('Retry-After', String(refusal.retryAfterSeconds));
    }
    response.status(refusal.status).json(refusal.body);
  }
}
