import type { PinnedEgressErrorCode } from './pinned-egress-error-code.enum';

/** A refusal or failure of a pinned request. The message names a host, never a full URL. */
export class PinnedEgressError extends Error {
  constructor(
    readonly code: PinnedEgressErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PinnedEgressError';
  }
}
