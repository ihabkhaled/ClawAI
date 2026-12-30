import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import type { Observable } from 'rxjs';

import { withCurrentRequestModels } from '../../common/utilities/model-retirement.utility';

/**
 * A request naming a model its provider has retired (an old browser tab, the
 * coding agent, an API client, another service) is answered by the successor
 * instead of failing. One place, before any DTO is read, so every chat surface
 * gets it.
 */
@Injectable()
export class RetiredModelInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() === 'http') {
      const request = context.switchToHttp().getRequest<Request>();
      const body: unknown = request.body;
      const current = withCurrentRequestModels(body);
      if (current !== body) {
        request.body = current;
      }
    }
    return next.handle();
  }
}
