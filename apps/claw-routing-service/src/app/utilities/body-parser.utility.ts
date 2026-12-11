import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, type NextFunction, type Request, type RequestHandler, type Response } from 'express';

import { verifyAccessToken } from '../../common/utilities/jwt.utility';
import { AppConfig } from '../config/app.config';
import {
  JSON_BODY_LIMIT,
  MESSAGE_BODY_LIMIT,
  MESSAGE_BODY_ROUTE,
  USER_AUTHORIZATION_PREFIX,
} from '../constants/body-limit.constants';

function holdsUserToken(request: Request): boolean {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith(USER_AUTHORIZATION_PREFIX) !== true) {
    return false;
  }
  try {
    verifyAccessToken(
      authorization.slice(USER_AUTHORIZATION_PREFIX.length),
      AppConfig.get().JWT_SECRET,
    );
    return true;
  } catch {
    return false;
  }
}

/** Runs before every guard, so it checks the caller itself. Everyone else keeps the default. */
function raisedBodyParser(limit: string, admits: (request: Request) => boolean): RequestHandler {
  const raised = json({ limit });
  return function raisedJsonBody(request: Request, response: Response, next: NextFunction): void {
    if (admits(request)) {
      raised(request, response, next);
      return;
    }
    next();
  };
}

export function configureBodyParser(app: NestExpressApplication): void {
  // Before the default parser: a body parsed here is not parsed again.
  app.use(MESSAGE_BODY_ROUTE, raisedBodyParser(MESSAGE_BODY_LIMIT, holdsUserToken));
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
}
