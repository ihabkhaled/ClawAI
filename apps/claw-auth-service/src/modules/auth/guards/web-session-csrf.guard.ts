import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { assertOwnWebAppRequest } from '../utilities/web-session-request.utility';

/** Refuses a cookie request that did not come from our own web app (ADR-279). */
@Injectable()
export class WebSessionCsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    assertOwnWebAppRequest(context.switchToHttp().getRequest<Request>().headers);
    return true;
  }
}
