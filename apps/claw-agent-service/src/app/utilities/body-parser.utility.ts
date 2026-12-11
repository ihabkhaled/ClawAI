import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, type NextFunction, type Request, type RequestHandler, type Response } from 'express';

import {
  BEARER_AUTHORIZATION_PREFIX,
  COMMAND_OUTPUT_BODY_LIMIT,
  COMMAND_OUTPUT_BODY_ROUTE,
  JSON_BODY_LIMIT,
} from '../constants/body-limit.constants';

/**
 * A device token, a session key or a runner token: each needs a database read to check, which the
 * route's guard does after parsing. This only keeps a request with no credential at the default.
 */
function presentsBearerCredential(request: Request): boolean {
  return request.headers.authorization?.startsWith(BEARER_AUTHORIZATION_PREFIX) === true;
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
  app.use(
    COMMAND_OUTPUT_BODY_ROUTE,
    raisedBodyParser(COMMAND_OUTPUT_BODY_LIMIT, presentsBearerCredential),
  );
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
}
