import { HttpException, HttpStatus } from '@nestjs/common';

import {
  PASSWORD_CHANGE_REQUIRED_CODE,
  PASSWORD_CHANGE_REQUIRED_MESSAGE,
} from './password-change.constants';

/**
 * 403, not 401: the credential is good, so a client must not refresh and retry or sign the user
 * out. Deliberately NOT a `ForbiddenException`: auth-service counts that class as a probe and can
 * suspend the account (ADR-233), and an open tab hitting this is not probing.
 */
export class PasswordChangeRequiredException extends HttpException {
  constructor() {
    super(
      {
        statusCode: HttpStatus.FORBIDDEN,
        message: PASSWORD_CHANGE_REQUIRED_MESSAGE,
        code: PASSWORD_CHANGE_REQUIRED_CODE,
        errorCode: PASSWORD_CHANGE_REQUIRED_CODE,
      },
      HttpStatus.FORBIDDEN,
    );
  }
}
