import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PASSWORD_CHANGE_MARKER_REFRESH_MS } from '@claw/shared-auth';

import { SessionRevocationCacheService } from '../../auth/services/session-revocation-cache.service';
import { UsersRepository } from '../repositories/users.repository';

/**
 * Keeps the per-user "must change password" markers true to the database (ADR-265).
 *
 * The write paths set one at once. This covers what they cannot: accounts flagged before this
 * shipped, the seeded administrator, and a Redis that lost its data. A flag cleared by any path
 * stops being refreshed and its TTL retires it; the only marker removed here is one this run
 * wrote for someone who changed their password while it was writing.
 */
@Injectable()
export class PasswordChangeMarkerService implements OnModuleInit {
  private readonly logger = new Logger(PasswordChangeMarkerService.name);

  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly revocationCache: SessionRevocationCacheService,
  ) {}

  /** Not awaited: startup must not wait on Redis. `refresh` never rejects. */
  onModuleInit(): void {
    void this.refresh();
  }

  @Interval(PASSWORD_CHANGE_MARKER_REFRESH_MS)
  async refresh(): Promise<void> {
    try {
      const written = await this.usersRepository.findIdsPendingPasswordChange();
      if (written.length === 0) return;
      await this.revocationCache.requirePasswordChange(written);
      const still = new Set(await this.usersRepository.findIdsPendingPasswordChange());
      const changed = written.filter((userId) => !still.has(userId));
      if (changed.length > 0) await this.revocationCache.clearPasswordChangeRequired(changed);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`refresh: password change markers not written (${message})`);
    }
  }
}
