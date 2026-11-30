import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

import { AppConfig } from '../../../../app/config/app.config';
import { HighlightGatewayRefusal } from '../enums/highlight-gateway-refusal.enum';
import { isHighlightWorkerAuthorization } from '../utilities/highlight-gateway-auth.utility';

/**
 * Opens the worker gateway for HIGHLIGHT_WORKER_TOKEN and nothing else: not the inter-service token,
 * not a user token. With no worker token configured every call is refused.
 */
@Injectable()
export class HighlightWorkerTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const config = AppConfig.get();
    const isWorker = isHighlightWorkerAuthorization(
      request.headers.authorization,
      config.HIGHLIGHT_WORKER_TOKEN,
      config.INTER_SERVICE_AUTH_TOKEN,
    );
    if (!isWorker) {
      throw new UnauthorizedException({ gatewayCode: HighlightGatewayRefusal.UNAUTHORIZED });
    }
    return true;
  }
}
