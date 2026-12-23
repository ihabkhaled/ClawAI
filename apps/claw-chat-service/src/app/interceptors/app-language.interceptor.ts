import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';

import {
  appLanguageOf,
  runWithAppLanguage,
} from '../../modules/chat-messages/utilities/app-language.utility';

/**
 * Puts the language the app is shown in (`Accept-Language`, set by the page) around the whole request, so the work log
 * of every chat surface is written in it without each path passing it along.
 */
@Injectable()
export class AppLanguageInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const header = context.switchToHttp().getRequest<Request>().headers['accept-language'];
    return new Observable<unknown>((subscriber) =>
      runWithAppLanguage(appLanguageOf(header), () => next.handle().subscribe(subscriber)),
    );
  }
}
