import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { pickPasswordChangeRefusalCode } from '@claw/shared-auth';
import { isClientHttpError } from '@claw/shared-utilities';
import { Request, Response } from 'express';
import {
  BusinessException,
  FileSecurityRefusalException,
  TranscribeChunkException,
} from '../../common/errors';
import { INTERNAL_ROUTE_PREFIX } from '../../common/constants/internal-routes.constants';
import { ErrorResponseBody, SettingsErrorDetails } from './types/error-response-body.type';
import { pickSettingsErrorDetails } from './utilities/settings-error-details.utility';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const isInternal = (ctx.getRequest<Request>().originalUrl ?? '').startsWith(
      INTERNAL_ROUTE_PREFIX,
    );

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let code: string | undefined;
    let errors: unknown[] | undefined;
    let settingsDetails: SettingsErrorDetails | undefined;

    if (exception instanceof BusinessException) {
      status = exception.getStatus();
      const exResponse = exception.getResponse();
      if (typeof exResponse === 'object' && exResponse !== null) {
        const responseObj = exResponse as Record<string, unknown>;
        message = (responseObj['message'] as string) ?? message;
        code = responseObj['code'] as string | undefined;
        settingsDetails = pickSettingsErrorDetails(responseObj['details']);
      }
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exResponse = exception.getResponse();
      if (typeof exResponse === 'object' && exResponse !== null) {
        const responseObj = exResponse as Record<string, unknown>;
        message = (responseObj['message'] as string) ?? exception.message;
        errors = responseObj['errors'] as unknown[] | undefined;
        code = pickPasswordChangeRefusalCode(responseObj);
      } else {
        message = exception.message;
      }
    } else if (isClientHttpError(exception)) {
      // Thrown by body-parser before the request reaches Nest: an oversized or
      // malformed body is the caller's mistake, not a server fault (TD-032).
      status = exception.status;
      message = exception.message;
    } else if (exception instanceof Error) {
      this.logger.error(`Unhandled exception: ${exception.message}`, exception.stack);
    } else {
      this.logger.error('Unknown exception thrown', String(exception));
    }

    const body: ErrorResponseBody = {
      statusCode: status,
      message,
      timestamp: new Date().toISOString(),
    };

    if (code) {
      body.code = code;
    }

    if (errors) {
      body.errors = errors;
    }

    if (settingsDetails !== undefined) {
      Object.assign(body, settingsDetails);
    }

    if (exception instanceof FileSecurityRefusalException) {
      body.reasonCodes = [...exception.reasonCodes];
      // Only a sibling service reads this: to a user it would say whether their file got as far as the scanner.
      if (exception.scannerNeverReached && isInternal) {
        body.scannerNeverReached = true;
      }
    }

    if (exception instanceof TranscribeChunkException && exception.failedAttempts.length > 0) {
      body.failedAttempts = [...exception.failedAttempts];
    }

    response.status(status).json(body);
  }
}
