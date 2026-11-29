import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, type NextFunction, type Request, type RequestHandler, type Response } from 'express';

import { constantTimeEqual } from '../../common/utilities/constant-time-equal.utility';
import { AppConfig } from '../config/app.config';
import {
  CHAT_INTERNAL_GENERATE_BODY_LIMIT_BYTES,
  CHAT_INTERNAL_GENERATE_PATH,
  CHAT_REQUEST_BODY_LIMIT_BYTES,
  SERVICE_AUTHORIZATION_PREFIX,
} from '../constants/http.constants';

function holdsServiceToken(request: Request): boolean {
  const authorization = request.headers.authorization;
  return (
    authorization?.startsWith(SERVICE_AUTHORIZATION_PREFIX) === true &&
    constantTimeEqual(
      authorization.slice(SERVICE_AUTHORIZATION_PREFIX.length),
      AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
    )
  );
}

/**
 * The larger parser of the internal generate path. It runs before any guard, so it checks the
 * service token itself: an anonymous caller can never make the service buffer more than the default.
 * Mounted on a path prefix, so `path` must be `/` (that exact route, not one below it).
 */
function internalGenerateBodyParser(): RequestHandler {
  const large = json({ limit: CHAT_INTERNAL_GENERATE_BODY_LIMIT_BYTES });
  return function chatInternalGenerateBody(
    request: Request,
    response: Response,
    next: NextFunction,
  ): void {
    if (request.path === '/' && holdsServiceToken(request)) {
      large(request, response, next);
      return;
    }
    next();
  };
}

export function configureChatBodyParser(app: NestExpressApplication): void {
  // Before the default parser: a body parsed here is not parsed again.
  app.use(CHAT_INTERNAL_GENERATE_PATH, internalGenerateBodyParser());
  app.useBodyParser('json', {
    limit: CHAT_REQUEST_BODY_LIMIT_BYTES,
  });
}
