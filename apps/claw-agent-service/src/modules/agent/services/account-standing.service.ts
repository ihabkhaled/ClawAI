import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { BusinessException } from '../../../common/errors/business.exception';
import { AccountStandingClient } from '../clients/account-standing.client';
import {
  ACCOUNT_BLOCKED_REVOKE_REASON,
  ACCOUNT_STANDING_BATCH_SIZE,
} from '../constants/account-standing.constants';
import { AccountCredentialRepository } from '../repositories/account-credential.repository';

/**
 * A banned, suspended, deactivated or deleted account loses every agent credential (ADR-269).
 * Revocation is permanent: a lifted ban means pairing again.
 */
@Injectable()
export class AccountStandingService {
  private readonly logger = new Logger(AccountStandingService.name);

  constructor(
    private readonly client: AccountStandingClient,
    private readonly credentials: AccountCredentialRepository,
    private readonly rabbitMQ: RabbitMQService,
  ) {}

  /** Before a new credential is issued. Unknown refuses with 503, so the device retries. */
  async assertAllowed(userId: string): Promise<void> {
    const blocked = await this.client.findBlocked([userId]);
    if (blocked === null) {
      throw new BusinessException(
        'agent.refresh.unavailable',
        'refresh_unavailable',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (blocked.includes(userId)) {
      await this.revoke(userId);
      throw new BusinessException(
        'agent.device.revoked',
        'device_revoked',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }

  /** Returns how many accounts were cut off. An unknown answer revokes nothing. */
  async sweep(): Promise<number> {
    const userIds = await this.credentials.findUserIdsWithLiveCredentials();
    let revoked = 0;
    for (let start = 0; start < userIds.length; start += ACCOUNT_STANDING_BATCH_SIZE) {
      const blocked = await this.client.findBlocked(
        userIds.slice(start, start + ACCOUNT_STANDING_BATCH_SIZE),
      );
      if (blocked === null) break;
      for (const userId of blocked) {
        try {
          await this.revoke(userId);
          revoked += 1;
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : 'unknown error';
          this.logger.error(`sweep: revocation failed for user ${userId} (${message})`);
        }
      }
    }
    return revoked;
  }

  private async revoke(userId: string): Promise<void> {
    const closed = await this.credentials.revokeAllForUser(userId);
    this.logger.warn(
      `revoke: user ${userId} blocked; devices=${String(closed.devices.length)} sessions=${String(closed.sessions)} runners=${String(closed.runners)}`,
    );
    for (const device of closed.devices) {
      void this.rabbitMQ
        .publish(EventPattern.AGENT_DEVICE_REVOKED, {
          deviceId: device.id,
          userId,
          reason: ACCOUNT_BLOCKED_REVOKE_REASON,
          tokenClass: device.tokenClass,
          timestamp: new Date().toISOString(),
        })
        .catch(() => this.logger.error(`revoke: event not published for device ${device.id}`));
    }
  }
}
