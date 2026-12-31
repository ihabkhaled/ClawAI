import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { HttpMethod } from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors/business.exception';
import { deepAdmissionSettings } from '../../tunable-settings/settings/deep-admission.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import {
  DEEP_SHARE_OWNER_CHECK_PATH,
  DEEP_SHARE_UNAVAILABLE_CODE,
  DEEP_SHARE_UNAVAILABLE_MESSAGE_KEY,
} from '../constants/deep-share.constants';
import { blockedAccountsSchema } from '../schemas/deep-share-owner.schema';

/**
 * Asks auth-service whether a link's owner may still show a public page: `user.deactivated` can be lost, so the
 * read does not rely on it. No answer is a refusal (503), never a page.
 */
@Injectable()
export class DeepShareOwnerClient {
  private readonly logger = new Logger(DeepShareOwnerClient.name);

  constructor(@Optional() private readonly reader?: CachedSettingsReader) {}

  async isBlocked(userId: string): Promise<boolean> {
    const answer = await this.ask(userId).catch((error: unknown) => {
      this.logger.warn(
        `isBlocked: auth-service gave no answer: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return null;
    });
    const parsed = blockedAccountsSchema.safeParse(answer);
    if (!parsed.success) {
      throw new BusinessException(
        DEEP_SHARE_UNAVAILABLE_MESSAGE_KEY,
        DEEP_SHARE_UNAVAILABLE_CODE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return parsed.data.blocked.includes(userId);
  }

  /** The body of a successful answer, or null for any other status. */
  private async ask(userId: string): Promise<unknown> {
    const { AUTH_SERVICE_URL, INTER_SERVICE_AUTH_TOKEN } = AppConfig.get();
    const response = await httpRequest<unknown>({
      url: `${AUTH_SERVICE_URL}${DEEP_SHARE_OWNER_CHECK_PATH}`,
      method: HttpMethod.POST,
      headers: { Authorization: `Service ${INTER_SERVICE_AUTH_TOKEN}` },
      body: { ids: [userId] },
      timeoutMs: readResearchSetting(this.reader, deepAdmissionSettings.allowanceTimeoutMs),
      allowedHosts: declaredHost(AUTH_SERVICE_URL),
    });
    if (!response.ok) {
      this.logger.warn(`ask: auth-service answered status=${String(response.status)}`);
      return null;
    }
    return response.data;
  }
}
