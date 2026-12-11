import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  Optional,
} from '@nestjs/common';
import type { Request } from 'express';
import { type Observable, tap } from 'rxjs';

import { InvalidCredentialsException } from '../../../common/errors';
import { SecurityActivityService } from '../services/security-activity.service';
import { readSignInEmail } from '../utilities/security-activity.utility';

/** Tells the sign-in feed how a password sign-in ended. The answer is passed on untouched. */
@Injectable()
export class SignInActivityInterceptor implements NestInterceptor {
  constructor(@Optional() private readonly activity?: SecurityActivityService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const record = (succeeded: boolean): void => {
      const email = readSignInEmail(request.body);
      if (email !== null) {
        void this.activity?.recordSignIn(
          email,
          succeeded,
          request.headers,
          request.socket.remoteAddress,
        );
      }
    };
    return next.handle().pipe(
      tap({
        next: () => record(true),
        error: (error: unknown) => {
          if (error instanceof InvalidCredentialsException) {
            record(false);
          }
        },
      }),
    );
  }
}
