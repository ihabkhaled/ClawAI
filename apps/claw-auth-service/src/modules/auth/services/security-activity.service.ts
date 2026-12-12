import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { hashBearerToken } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { verifyAccessToken } from '../../../common/utilities';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { maskEmail } from '../../admin-statistics/utilities/usage-row-mapper.utility';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import {
  SECURITY_ACTIVITY_KEY_PURPOSE,
  SECURITY_ACTIVITY_LIST_KEY,
  SECURITY_ACTIVITY_PAGE_SIZE,
  SECURITY_ACTIVITY_PUSH_SCRIPT,
  SECURITY_ACTIVITY_READ_SCRIPT,
  SECURITY_ACTIVITY_SEQUENCE_KEY,
} from '../constants/security-activity.constants';
import { SecurityActivityType } from '../enums/security-activity-type.enum';
import { AuthRepository } from '../repositories/auth.repository';
import type {
  SecurityActivityAccount,
  SecurityActivityPage,
  SecurityActivityRecord,
} from '../types/security-activity.types';
import type { RequestHeaders } from '../types/session.types';
import { toActivityOrigin, toActivityPage } from '../utilities/security-activity.utility';
import { originOf, resolveSessionOrigin } from '../utilities/session-origin.utility';

/**
 * What the security watchdog needs to see per account (ADR-283): sign-ins that
 * worked or failed, and where each session is refreshed from. Recording never
 * throws and nothing waits for it, so it cannot break or slow a sign-in.
 */
@Injectable()
export class SecurityActivityService {
  private readonly logger = new Logger(SecurityActivityService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly repository: AuthRepository,
    private readonly settings: CachedSettingsReader,
  ) {}

  async recordSignIn(
    email: string,
    succeeded: boolean,
    headers: RequestHeaders,
    socketAddress: string | undefined,
  ): Promise<void> {
    await this.safely(async () => {
      const origin = await resolveSessionOrigin(headers, socketAddress);
      await this.push({
        ...toActivityOrigin(origin),
        ...this.accountOf(email),
        at: new Date().toISOString(),
        type: succeeded ? SecurityActivityType.SIGN_IN_OK : SecurityActivityType.SIGN_IN_FAILED,
        sessionId: null,
        client: null,
        start: null,
      });
    });
  }

  async recordRefresh(
    accessToken: string,
    headers: RequestHeaders,
    socketAddress: string | undefined,
  ): Promise<void> {
    await this.safely(async () => {
      const { sessionId } = verifyAccessToken(accessToken, AppConfig.get().JWT_SECRET);
      const session = await this.repository.findSessionById(sessionId);
      const user = session === null ? null : await this.repository.findUserById(session.userId);
      if (session === null || user === null) {
        return;
      }
      const origin = await resolveSessionOrigin(headers, socketAddress);
      await this.push({
        ...toActivityOrigin(origin),
        ...this.accountOf(user.email),
        at: new Date().toISOString(),
        type: SecurityActivityType.SESSION_REFRESH,
        sessionId: session.familyId,
        client: session.clientKind,
        start: toActivityOrigin(originOf(session)),
      });
    });
  }

  /** Entries after number `after`, oldest first. */
  async read(after: number): Promise<SecurityActivityPage> {
    const reply: unknown = await this.redis
      .getClient()
      .eval(
        SECURITY_ACTIVITY_READ_SCRIPT,
        2,
        SECURITY_ACTIVITY_SEQUENCE_KEY,
        SECURITY_ACTIVITY_LIST_KEY,
        String(after),
        String(SECURITY_ACTIVITY_PAGE_SIZE),
      );
    return toActivityPage(reply);
  }

  private accountOf(email: string): SecurityActivityAccount {
    const normalised = email.trim().toLowerCase();
    const pepper = `${SECURITY_ACTIVITY_KEY_PURPOSE}:${AppConfig.get().JWT_SECRET}`;
    return { accountKey: hashBearerToken(normalised, pepper), account: maskEmail(normalised) };
  }

  private async push(record: SecurityActivityRecord): Promise<void> {
    // Both limits are Lua ARGV strings, read per call so an admin change applies to the next entry.
    const maxEntries = this.settings.get(authSettingsRegistry.settings.securityActivityMaxEntries);
    const ttlSeconds = this.settings.get(authSettingsRegistry.settings.securityActivityTtlSeconds);
    await this.redis
      .getClient()
      .eval(
        SECURITY_ACTIVITY_PUSH_SCRIPT,
        2,
        SECURITY_ACTIVITY_SEQUENCE_KEY,
        SECURITY_ACTIVITY_LIST_KEY,
        JSON.stringify(record),
        String(maxEntries),
        String(ttlSeconds),
      );
  }

  private async safely(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn(
        `security activity not recorded: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
