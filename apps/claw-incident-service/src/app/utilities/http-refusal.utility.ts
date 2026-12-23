import { HttpException, HttpStatus } from '@nestjs/common';

import { IncidentErrorCode } from '../../modules/incidents/enums/incident-error-code.enum';
import { incidentErrorBody } from '../../modules/incidents/utilities/incident-error.utility';
import { FIXED_BODY_CODES } from '../constants/http-refusal.constants';
import type { HttpRefusal } from '../types/http-refusal.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function fixed(code: IncidentErrorCode): HttpRefusal {
  const body = incidentErrorBody(code);
  return { status: body.statusCode, body };
}

/** The body parser raises plain errors that carry a `statusCode`; Nest does not wrap them. */
function parserStatus(exception: unknown): number | undefined {
  const status = isRecord(exception) ? exception['statusCode'] : undefined;
  return typeof status === 'number' ? status : undefined;
}

function fromHttpException(exception: HttpException): HttpRefusal {
  const status = exception.getStatus();
  const fixedCode = FIXED_BODY_CODES.get(status);
  if (fixedCode !== undefined) return fixed(fixedCode);

  const response = exception.getResponse();
  const body = isRecord(response) ? response : { message: response, statusCode: status };
  const isCoded = 'code' in body || 'errors' in body;
  // A JSON syntax error quotes the body it failed on; the throttler has its own text. Neither is passed on.
  if (status === Number(HttpStatus.BAD_REQUEST) && !isCoded) {
    return fixed(IncidentErrorCode.REQUEST_INVALID);
  }
  if (status === Number(HttpStatus.TOO_MANY_REQUESTS) && !isCoded) {
    return fixed(IncidentErrorCode.RATE_LIMITED);
  }
  const retryAfter = body['retryAfterSeconds'];
  return {
    status,
    body,
    ...(typeof retryAfter === 'number' ? { retryAfterSeconds: retryAfter } : {}),
  };
}

/** The answer for a refusal, or null when `exception` is an unexpected failure (a 500). */
export function toHttpRefusal(exception: unknown): HttpRefusal | null {
  if (exception instanceof HttpException) return fromHttpException(exception);
  const status = parserStatus(exception);
  const isClientError =
    status !== undefined &&
    status >= Number(HttpStatus.BAD_REQUEST) &&
    status < Number(HttpStatus.INTERNAL_SERVER_ERROR);
  return isClientError
    ? fixed(FIXED_BODY_CODES.get(status) ?? IncidentErrorCode.REQUEST_INVALID)
    : null;
}
