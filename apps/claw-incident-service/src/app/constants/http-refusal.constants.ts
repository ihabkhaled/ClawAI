import { HttpStatus } from '@nestjs/common';

import { IncidentErrorCode } from '../../modules/incidents/enums/incident-error-code.enum';

/** Statuses that always carry this service's fixed body, whoever raised them (a guard, a parser, the throttler). */
export const FIXED_BODY_CODES: ReadonlyMap<number, IncidentErrorCode> = new Map([
  [HttpStatus.UNAUTHORIZED, IncidentErrorCode.UNAUTHORIZED],
  [HttpStatus.PAYLOAD_TOO_LARGE, IncidentErrorCode.BODY_TOO_LARGE],
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE, IncidentErrorCode.UNSUPPORTED_MEDIA_TYPE],
]);
