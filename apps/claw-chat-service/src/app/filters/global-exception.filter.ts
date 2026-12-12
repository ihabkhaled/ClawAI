import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { SettingErrorCode, SettingsError } from '@claw/shared-settings';
import { isClientHttpError } from '@claw/shared-utilities';
import { Response } from 'express';
import { BusinessException } from '../../common/errors';
import type { ErrorResponseBody, SettingsErrorDetails } from './types/error-response-body.type';
import { pickSettingsErrorDetails } from './utilities/settings-error-details.utility';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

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
        const bodyCode = responseObj['code'];
        if (typeof bodyCode === 'string') code = bodyCode;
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
      // A fail-closed setting before the registry has loaded: nothing was spent, a retry works.
      status = HttpStatus.SERVICE_UNAVAILABLE;
      message = 'A setting this request needs is not available yet';
      code = SettingErrorCode.Unavailable;
    } else if (exception instanceof Error) {
      this.logger.error(`Unhandled exception: ${exception.message}`, exception.stack);
    } else {
      this.logger.error('Unknown exception thrown', String(exception));
    }

    if (response.headersSent) {
      this.logger.warn(`Headers already sent, cannot send error response: ${message}`);
      return;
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

    response.status(status).json(body);
  }
}
