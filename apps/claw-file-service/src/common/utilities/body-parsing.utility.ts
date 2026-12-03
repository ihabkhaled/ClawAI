import type { IncomingMessage } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request } from 'express';
import { REQUEST_JSON_BODY_LIMIT } from '../constants/whole-file-memory.constants';
import { createRequestBodyAdmission } from './request-body-admission.utility';
import { isScanStreamRequest } from './scan-stream-route.utility';
import { type ByteBudget } from './byte-budget.utility';

/** The `type` of the JSON body parser: JSON bodies, except the stream scan route's. */
export function isJsonBodyToParse(request: IncomingMessage): boolean {
  const express = request as Request;
  return !isScanStreamRequest(express) && Boolean(express.is('application/json'));
}

/**
 * The body handling of file-service, in one place so `main.ts` and the specs run the same wiring: a large body
 * is admitted against the memory budget BEFORE the parser, then JSON is parsed (up to 75 MB).
 */
export function applyBodyParsing(app: NestExpressApplication, budget: ByteBudget): void {
  // Before the body parser: a large body is read only when there is memory for it.
  app.use(createRequestBodyAdmission(budget));
  // Allow large file uploads (base64-encoded in JSON body, up to 75MB)
  app.useBodyParser('json', { limit: REQUEST_JSON_BODY_LIMIT, type: isJsonBodyToParse });
}
