import { finished } from 'node:stream';
import { Logger } from '@nestjs/common';
import { type NextFunction, type Request, type Response } from 'express';
import { REQUEST_BODY_BYPASS_BYTES } from '../constants/whole-file-memory.constants';
import { type ByteBudget } from './byte-budget.utility';
import { isScanStreamRequest } from './scan-stream-route.utility';

const logger = new Logger('RequestBodyAdmission');

/**
 * The size a request says its body has. A body sent in pieces with no length cannot be weighed
 * (`NaN`, which the budget treats as the heaviest). A request with neither header has no body.
 */
export function declaredBodyBytes(headers: Request['headers']): number {
  const length = headers['content-length'];
  if (length !== undefined) {
    return Number(length);
  }
  return headers['transfer-encoding'] === undefined ? 0 : Number.NaN;
}

/**
 * Express middleware, mounted BEFORE the body parser: a large body is read only once it has a place
 * in `budget`, and keeps it until the response closes. Nothing is refused.
 */
export function createRequestBodyAdmission(
  budget: ByteBudget,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    // The stream scan route pipes its body to clamd and never holds it: nothing to weigh, and it must not
    // take the place of every ordinary upload for minutes.
    if (isScanStreamRequest(req)) {
      next();
      return;
    }
    const bytes = declaredBodyBytes(req.headers);
    if (bytes < REQUEST_BODY_BYPASS_BYTES) {
      next();
      return;
    }
    if (budget.wouldWait(bytes)) {
      logger.log(
        `admit: ${req.method} (${String(bytes)} bytes) waits for memory, ${String(budget.queued)} already queued`,
      );
    }
    void budget.run(
      bytes,
      () =>
        new Promise<void>((release) => {
          // The sender gave up while waiting: nothing to read and nothing to keep.
          if (res.destroyed || req.socket.destroyed) {
            release();
            return;
          }
          // `finished`, not a `close` listener: it also fires for a response that has already
          // ended, so a place can never be kept for ever.
          finished(res, () => release());
          next();
        }),
    );
  };
}
