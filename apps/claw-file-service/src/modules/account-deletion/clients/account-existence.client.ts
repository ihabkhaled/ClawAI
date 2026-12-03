import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { declaredHost, httpGet } from '@claw/shared-utilities';
import { AppConfig } from '../../../app/config/app.config';
import { ACCOUNT_STANDING_TIMEOUT_MS } from '../constants/account-deletion.constants';
import { AccountStanding } from '../enums/account-standing.enum';
import {
  accountGoneReplySchema,
  accountIdentityReplySchema,
} from '../schemas/account-identity-reply.schema';

/**
 * Asks auth-service, on its service-token identity route, whether an account is really gone, so a
 * removal never rests on a broker message alone (ADR-266). Anything unclear is UNKNOWN.
 * The names in the reply are never logged.
 */
@Injectable()
export class AccountExistenceClient {
  private readonly logger = new Logger(AccountExistenceClient.name);

  async standing(userId: string): Promise<AccountStanding> {
    const base = AppConfig.get().AUTH_SERVICE_URL;
    try {
      const reply = await httpGet<unknown>(
        `${base}/api/v1/internal/users/${encodeURIComponent(userId)}/identity`,
        {
          timeout: ACCOUNT_STANDING_TIMEOUT_MS,
          headers: { Authorization: `Service ${AppConfig.get().INTER_SERVICE_AUTH_TOKEN}` },
          // "No such user" is an expected answer here, not a failed call.
          validateStatus: (status: number) =>
            status === Number(HttpStatus.OK) || status === Number(HttpStatus.NOT_FOUND),
        },
        declaredHost(base),
      );
      if (accountGoneReplySchema.safeParse(reply).success) {
        return AccountStanding.GONE;
      }
      if (accountIdentityReplySchema.safeParse(reply).success) {
        return AccountStanding.EXISTS;
      }
      this.logger.warn('standing: auth-service answered in a shape that says nothing');
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : 'unknown';
      this.logger.warn(`standing: auth-service did not answer (${name})`);
    }
    return AccountStanding.UNKNOWN;
  }
}
