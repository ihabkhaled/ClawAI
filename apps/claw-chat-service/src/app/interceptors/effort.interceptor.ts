import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';

import { CLAW_EFFORT_HEADER } from '../../modules/chat-messages/constants/turn-effort.constants';
import { runWithTurnEffort } from '../../modules/chat-messages/utilities/turn-effort.utility';

/** Puts the effort the user picked (`X-Claw-Effort`, set by the page) around the whole request, for every surface. */
@Injectable()
export class EffortInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const header = context.switchToHttp().getRequest<Request>().header(CLAW_EFFORT_HEADER);
    return new Observable<unknown>((subscriber) =>
      runWithTurnEffort(header, () => next.handle().subscribe(subscriber)),
    );
  }
}
