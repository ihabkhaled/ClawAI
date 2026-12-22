import { Injectable, Logger } from '@nestjs/common';
import {
  type DeliverFileRequest,
  type DeliverFileResponse,
  LinkFileResultCode,
} from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { LINK_FILE_DELIVER_PATH } from '../constants/link-file.constants';

/** chat-service's one call for the real bytes behind a link or a file (ADR-315). */
@Injectable()
export class LinkFileClient {
  private readonly logger = new Logger(LinkFileClient.name);

  /** Never throws: a call that did not complete is a FAILED or TIMED_OUT result. */
  async deliver(request: DeliverFileRequest, timeoutMs: number): Promise<DeliverFileResponse> {
    try {
      const response = await httpRequest<DeliverFileResponse>({
        url: `${AppConfig.get().FILE_SERVICE_URL}${LINK_FILE_DELIVER_PATH}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: request,
        timeoutMs,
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
