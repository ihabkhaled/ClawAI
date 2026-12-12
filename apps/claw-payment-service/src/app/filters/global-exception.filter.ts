import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { pickPasswordChangeRefusalCode } from '@claw/shared-auth';
import { SettingErrorCode, SettingsError } from '@claw/shared-settings';
import { isClientHttpError } from '@claw/shared-utilities';
import { type Response } from 'express';

import { BusinessException } from '../../common/errors/business.exception';
import { pickSettingsErrorDetails } from './utilities/settings-error-details.utility';
import type { ErrorResponseBody, SettingsErrorDetails } from './types/error-response-body.type';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (response.headersSent) {
      return;
    }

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
        message = (responseObj['messageKey'] as string | undefined) ?? message;
        code = responseObj['code'] as string | undefined;
        settingsDetails = pickSettingsErrorDetails(responseObj['details']);
      }
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exResponse = exception.getResponse();
      if (typeof exResponse === 'object' && exResponse !== null) {
        const responseObj = exResponse as Record<string, unknown>;
        message = (responseObj['message'] as string | undefined) ?? exception.message;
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
    } else if (
      exception instanceof SettingsError &&
      exception.code === SettingErrorCode.Unavailable
    ) {
      // A fail-closed setting before the registry has loaded: nothing was charged, a retry works.
      status = HttpStatus.SERVICE_UNAVAILABLE;
      message = 'A setting this request needs is not available yet';
      code = SettingErrorCode.Unavailable;
    } else if (exception instanceof Error) {
      // The stack goes to the log sink, never to the client: an unexpected
      // failure in a payment path must not leak provider or query internals.
      this.logger.error(`Unhandled exception: ${exception.message}`, exception.stack);
    } else {
      this.logger.error('Unknown exception thrown', String(exception));
    }

    const body: ErrorResponseBody = {
      statusCode: status,
      message,
      timestamp: new Date().toISOString(),
    };
    if (code !== undefined) {
      body.code = code;
    }
    if (errors !== undefined) {
      body.errors = errors;
    }
    if (settingsDetails !== undefined) {
      Object.assign(body, settingsDetails);
    }

    response.status(status).json(body);
  }
}
