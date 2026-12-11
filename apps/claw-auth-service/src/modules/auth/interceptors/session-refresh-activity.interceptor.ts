import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  Optional,
} from '@nestjs/common';
import type { Request } from 'express';
import { type Observable, tap } from 'rxjs';

import { SecurityActivityService } from '../services/security-activity.service';
import { readIssuedAccessToken } from '../utilities/security-activity.utility';

/** Tells the sign-in feed where a session was just refreshed from. */
@Injectable()
export class SessionRefreshActivityInterceptor implements NestInterceptor {
  constructor(@Optional() private readonly activity?: SecurityActivityService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    return next.handle().pipe(
      tap((result: unknown) => {
        const issued = readIssuedAccessToken(result);
        if (issued !== null) {
          void this.activity?.recordRefresh(issued, request.headers, request.socket.remoteAddress);
        }
      }),
    );
  }
}
