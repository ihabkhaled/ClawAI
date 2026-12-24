import { HttpStatus } from '@nestjs/common';

import { IncidentErrorCode } from '../enums/incident-error-code.enum';
import type { IncidentErrorDefinition } from '../types/incident-error.types';

/** The fixed status and text of every refusal. No text ever quotes the request. */
export const INCIDENT_ERRORS: Readonly<Record<IncidentErrorCode, IncidentErrorDefinition>> = {
  [IncidentErrorCode.UNAUTHORIZED]: {
    status: HttpStatus.UNAUTHORIZED,
    message: 'Request could not be authenticated',
  },
  [IncidentErrorCode.DISABLED]: {
    status: HttpStatus.FORBIDDEN,
    message: 'Diagnostics are not enabled for this account',
  },
  [IncidentErrorCode.BODY_TOO_LARGE]: {
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    message: 'Request body is too large',
  },
  [IncidentErrorCode.UNSUPPORTED_MEDIA_TYPE]: {
    status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    message: 'Send uncompressed application/json',
  },
  [IncidentErrorCode.REQUEST_INVALID]: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Request is not valid',
  },
  [IncidentErrorCode.RATE_LIMITED]: {
    status: HttpStatus.TOO_MANY_REQUESTS,
    message: 'Too many requests',
  },
  [IncidentErrorCode.UNAVAILABLE]: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message: 'Diagnostics are temporarily unavailable',
  },
  [IncidentErrorCode.NOT_FOUND]: { status: HttpStatus.NOT_FOUND, message: 'Not found' },
  [IncidentErrorCode.KEY_LIMIT_REACHED]: {
    status: HttpStatus.CONFLICT,
    message: 'This account already has the most installation keys allowed',
  },
  [IncidentErrorCode.KEY_CONFLICT]: {
    status: HttpStatus.CONFLICT,
    message: 'This installation key cannot be used',
  },
  [IncidentErrorCode.VERSION_CONFLICT]: {
    status: HttpStatus.CONFLICT,
    message: 'This setting changed since it was read',
  },
  [IncidentErrorCode.FIX_STATE_CONFLICT]: {
    status: HttpStatus.CONFLICT,
    message: 'This fix request cannot take that step',
  },
};

/** The same table as a map, so a lookup by a variable is not an object-key read. */
export const INCIDENT_ERROR_BY_CODE: ReadonlyMap<IncidentErrorCode, IncidentErrorDefinition> =
  new Map(
    Object.entries(INCIDENT_ERRORS).map(([code, definition]) => [
      code as IncidentErrorCode,
      definition,
    ]),
  );
