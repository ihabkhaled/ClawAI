import type { AbuseSignalCode } from '../../../common/enums/abuse-signal-code.enum';

/** Body of `POST /internal/abuse/signals`: auth-service's schema is strict, so nothing else may ride along. */
export type AbuseSignalBody = {
  userId: string;
  code: AbuseSignalCode;
  source: string;
};
