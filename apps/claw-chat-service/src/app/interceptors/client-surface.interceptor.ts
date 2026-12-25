import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { resolveClientSurface } from '@claw/shared-types';

import type { AuthenticatedRequest } from '../../common/types';
import { CLIENT_VERSION_HEADER } from '../../modules/chat-messages/constants/client-surface.constants';
import { runWithClientSurface } from '../../modules/chat-messages/utilities/client-surface.utility';

/**
 * Puts the app named by the signed token claim around the whole request, so
 * every model call it starts (a send, Compare, a lab, a background task) is
 * attributed without each path passing it along. Analytics only. A request with
 * no user (internal, public) is UNKNOWN.
 */
@Injectable()
export class ClientSurfaceInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest<Partial<AuthenticatedRequest>>();
    const surface = resolveClientSurface(request.user?.clientSurface);
    return new Observable<unknown>((subscriber) =>
      runWithClientSurface(
        surface,
        () => next.handle().subscribe(subscriber),
        request.header?.(CLIENT_VERSION_HEADER),
      ),
    );
  }
}
