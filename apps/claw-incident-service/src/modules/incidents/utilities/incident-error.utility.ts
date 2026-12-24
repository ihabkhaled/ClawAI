import { HttpException } from '@nestjs/common';

import { INCIDENT_ERROR_BY_CODE, INCIDENT_ERRORS } from '../constants/incident-errors.constants';
import { IncidentErrorCode } from '../enums/incident-error-code.enum';
import type { IncidentErrorBody, IncidentErrorDefinition } from '../types/incident-error.types';

/** A code that is somehow not in the table answers as "unavailable": a refusal, never a guess. */
function definitionOf(code: IncidentErrorCode): IncidentErrorDefinition {
  return INCIDENT_ERROR_BY_CODE.get(code) ?? INCIDENT_ERRORS[IncidentErrorCode.UNAVAILABLE];
}

export function incidentErrorBody(
  code: IncidentErrorCode,
  retryAfterSeconds?: number,
): IncidentErrorBody {
  const { status, message } = definitionOf(code);
  return {
    message,
    code,
    statusCode: status,
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  };
}

/**
 * The only way this service builds a refusal. The text is fixed, so nothing from the request can reach a response or
 * a log. `retryAfterSeconds` (429 and 503) also becomes the `Retry-After` header in `IncidentErrorFilter`.
 */
export function incidentException(
  code: IncidentErrorCode,
  retryAfterSeconds?: number,
): HttpException {
  return new HttpException(incidentErrorBody(code, retryAfterSeconds), definitionOf(code).status);
}
