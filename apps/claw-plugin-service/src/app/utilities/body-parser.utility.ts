import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { verifyUserAccessToken } from '@claw/shared-utilities';

import { AppConfig } from '../config/app.config';
import {
  CURATED_ENTRY_BODY_LIMIT,
  CURATED_ENTRY_BODY_ROUTE,
  JSON_BODY_LIMIT,
  USER_AUTHORIZATION_PREFIX,
} from '../constants/body-limit.constants';

function holdsUserToken(request: Request): boolean {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith(USER_AUTHORIZATION_PREFIX) !== true) {
    return false;
  }
  try {
    verifyUserAccessToken(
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
  app.use(CURATED_ENTRY_BODY_ROUTE, raisedBodyParser(CURATED_ENTRY_BODY_LIMIT, holdsUserToken));
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
}
