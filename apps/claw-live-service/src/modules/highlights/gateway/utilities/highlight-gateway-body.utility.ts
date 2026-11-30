import { HttpStatus, type INestApplication } from '@nestjs/common';
import { json, type NextFunction, type Request, type RequestHandler, type Response } from 'express';

import { AppConfig } from '../../../../app/config/app.config';
import {
  HIGHLIGHT_GATEWAY_BODY_LIMITS,
  HIGHLIGHT_GATEWAY_DEFAULT_BODY_LIMIT,
  HIGHLIGHT_GATEWAY_URL_PREFIX,
} from '../constants/highlight-gateway.constants';
import { HighlightGatewayRefusal } from '../enums/highlight-gateway-refusal.enum';
import { isHighlightWorkerAuthorization } from './highlight-gateway-auth.utility';

/** The byte ceiling of one gateway route; the path is relative to the gateway prefix. */
export function highlightGatewayBodyLimit(path: string): number {
  const lower = path.toLowerCase();
  const rule = HIGHLIGHT_GATEWAY_BODY_LIMITS.find(([prefix]) => lower.startsWith(prefix));
  return rule?.[1] ?? HIGHLIGHT_GATEWAY_DEFAULT_BODY_LIMIT;
}

/**
 * The gateway's own body handling, mounted before Nest's parser: the token is checked first, so an
 * unauthenticated caller's body is never read, then the route's own size ceiling applies. The class
 * guard checks the token again.
 */
export function mountHighlightWorkerGatewayBody(app: Pick<INestApplication, 'use'>): void {
  const parsers = new Map<number, RequestHandler>();
  app.use(
    HIGHLIGHT_GATEWAY_URL_PREFIX,
    (request: Request, response: Response, next: NextFunction) => {
      const config = AppConfig.get();
      const isWorker = isHighlightWorkerAuthorization(
        request.headers.authorization,
        config.HIGHLIGHT_WORKER_TOKEN,
        config.INTER_SERVICE_AUTH_TOKEN,
      );
      if (!isWorker) {
        response
          .status(HttpStatus.UNAUTHORIZED)
          .json({ gatewayCode: HighlightGatewayRefusal.UNAUTHORIZED });
        return;
      }
      const limit = highlightGatewayBodyLimit(request.path);
      const parser = parsers.get(limit) ?? json({ limit });
      parsers.set(limit, parser);
      parser(request, response, next);
    },
  );
}
