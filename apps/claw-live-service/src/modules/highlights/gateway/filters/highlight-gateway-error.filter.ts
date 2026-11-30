import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HighlightError } from '../../contracts/errors/highlight.error';
import {
  HIGHLIGHT_DEFAULT_ERROR_STATUS,
  HIGHLIGHT_ERROR_STATUS,
} from '../../shared/constants/highlight-http.constants';
import { HighlightGatewayRefusal } from '../enums/highlight-gateway-refusal.enum';
import { HighlightGatewayRefusalError } from '../errors/highlight-gateway-refusal.error';
import type { HighlightGatewayErrorAnswer } from '../types/highlight-gateway-record.types';

/**
 * Every failure of a gateway route as a status and a code, which the worker turns back into the same
 * error. No message, stack or request value goes out.
 */
@Catch()
export class HighlightGatewayErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HighlightGatewayErrorFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const answer = this.answer(error);
    host.switchToHttp().getResponse<Response>().status(answer.status).json(answer.body);
  }

  private answer(error: unknown): HighlightGatewayErrorAnswer {
    if (error instanceof HighlightGatewayRefusalError) {
      this.logger.warn(`refused ${error.refusal}: ${error.message}`);
      return { status: error.status, body: { gatewayCode: error.refusal } };
    }
    if (error instanceof HighlightLeaseLostError) {
      return {
        status: HttpStatus.CONFLICT,
        body: { gatewayCode: HighlightGatewayRefusal.LEASE_LOST },
      };
    }
    if (error instanceof HighlightError) {
      const status = HIGHLIGHT_ERROR_STATUS[error.code] ?? HIGHLIGHT_DEFAULT_ERROR_STATUS;
      return { status, body: { errorCode: error.code } };
    }
    if (error instanceof RangeError) {
      this.logger.warn(`refused an out-of-range call: ${error.message}`);
      return {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        body: { gatewayCode: HighlightGatewayRefusal.OUT_OF_SCOPE },
      };
    }
    if (error instanceof HttpException) {
      const status = error.getStatus();
      const gatewayCode =
        status === HttpStatus.UNAUTHORIZED.valueOf()
          ? HighlightGatewayRefusal.UNAUTHORIZED
          : HighlightGatewayRefusal.INVALID_REQUEST;
      return { status, body: { gatewayCode } };
    }
    this.logger.error(`gateway call failed: ${error instanceof Error ? error.name : 'unknown'}`);
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, body: {} };
  }
}
