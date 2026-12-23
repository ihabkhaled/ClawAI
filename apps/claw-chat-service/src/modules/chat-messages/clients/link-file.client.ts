import { Injectable, Logger } from '@nestjs/common';
import { LinkFileResultCode } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { fileCallLimits } from '../../file-turn/utilities/file-job.utility';
import { LINK_FILE_DELIVER_PATH } from '../constants/link-file.constants';
import type { LinkDeliverAnswer, LinkDeliverCall } from '../types/link-file-turn.types';

/** chat-service's one call for the real bytes behind a link or a file (ADR-315). */
@Injectable()
export class LinkFileClient {
  private readonly logger = new Logger(LinkFileClient.name);

  /** Never throws: a call that did not complete is a FAILED or TIMED_OUT result. */
  async deliver(request: LinkDeliverCall, timeoutMs: number): Promise<LinkDeliverAnswer> {
    try {
      const response = await httpRequest<LinkDeliverAnswer>({
        url: `${AppConfig.get().FILE_SERVICE_URL}${LINK_FILE_DELIVER_PATH}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: request,
        ...fileCallLimits(timeoutMs),
      });
      if (response.ok) {
        return response.data;
      }
      this.logger.warn(`deliver: status=${String(response.status)}`);
      return { code: LinkFileResultCode.FAILED, sourceName: '' };
    } catch (error: unknown) {
      const timedOut = error instanceof Error && /abort|timeout/iu.test(error.message);
      this.logger.warn(`deliver: did not complete timedOut=${String(timedOut)}`);
      return {
        code: timedOut ? LinkFileResultCode.TIMED_OUT : LinkFileResultCode.FAILED,
        sourceName: '',
      };
    }
  }
}
