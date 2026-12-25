import { UserRole } from '@claw/shared-types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, type NextFunction, type Request, type RequestHandler, type Response } from 'express';

import { constantTimeEqual } from '../../common/utilities/constant-time-equal.utility';
import { verifyAccessToken } from '../../common/utilities/jwt.utility';
import { AppConfig } from '../config/app.config';
import {
  CREDIT_JOB_BODY_LIMIT,
  CREDIT_JOB_BODY_ROUTE,
  JSON_BODY_LIMIT,
  PLAN_MODEL_ACCESS_BODY_LIMIT,
  PLAN_MODEL_ACCESS_BODY_ROUTE,
  SERVICE_AUTHORIZATION_PREFIX,
  USER_AUTHORIZATION_PREFIX,
} from '../constants/body-limit.constants';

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

function holdsAdminToken(request: Request): boolean {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith(USER_AUTHORIZATION_PREFIX) !== true) {
    return false;
  }
  try {
    const payload = verifyAccessToken(
      authorization.slice(USER_AUTHORIZATION_PREFIX.length),
      AppConfig.get().JWT_SECRET,
    );
    return payload.role === UserRole.ADMIN;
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
  app.use(CREDIT_JOB_BODY_ROUTE, raisedBodyParser(CREDIT_JOB_BODY_LIMIT, holdsServiceToken));
  app.use(
    PLAN_MODEL_ACCESS_BODY_ROUTE,
    raisedBodyParser(PLAN_MODEL_ACCESS_BODY_LIMIT, holdsAdminToken),
  );
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
}
