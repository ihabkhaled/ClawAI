import { UnprocessableEntityException } from '@nestjs/common';

import { LiveSourceErrorCode } from '../../../common/enums/live-source-error-code.enum';

/**
 * The SSRF guard refused a URL (`LIVE_SOURCE_UNSAFE`, 422; the body is unchanged).
 *
 * `internalTarget` is true only when the host IS, or resolves to, a non-public address. That, and
 * not a typo, an unresolvable name, a plain-http link or a stray port, is what a caller may report
 * for a URL the user pasted (ADR-233). The flag never reaches the response.
 */
export class SourceUnsafeException extends UnprocessableEntityException {
  constructor(readonly internalTarget: boolean = false) {
    super(LiveSourceErrorCode.SOURCE_UNSAFE);
  }
}
