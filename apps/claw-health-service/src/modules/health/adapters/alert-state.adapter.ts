import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

import { AppConfig } from '../../../app/config/app.config';
import {
  SCANNER_ALERT_KEY_PREFIX,
  SCANNER_ALERT_OPEN_TTL_SECONDS,
  SCANNER_ALERT_PENDING_TTL_SECONDS,
  SCANNER_ALERT_PHASE_PENDING,
  SCANNER_ALERT_PHASE_SENT,
  SCANNER_ALERT_PHASE_SEPARATOR,
  SCANNER_ALERT_REDIS_TIMEOUT_MS,
} from '../constants/scanner-alert.constants';
import { IncidentClaim } from '../enums/incident-claim.enum';
import { type StoredIncident } from '../types/scanner-alert.types';
import { readStoredSince } from '../utilities/scanner-alert.utility';

/**
 * The record of open scanner incidents (ADR-268), in the shared Redis, so a
 * restart or a deploy does not mail the same outage again. Every method answers
 * instead of throwing: a Redis outage must never silence an alert.
 */
@Injectable()
export class AlertStateAdapter implements OnModuleDestroy {
  private readonly logger = new Logger(AlertStateAdapter.name);
  private client: Redis | null = null;

  async claim(row: string, sinceIso: string): Promise<IncidentClaim> {
    return this.run(IncidentClaim.UNAVAILABLE, async (redis) => {
      const key = this.key(row);
      const pending = this.value(SCANNER_ALERT_PHASE_PENDING, sinceIso);
      const set = await redis.set(key, pending, 'EX', SCANNER_ALERT_PENDING_TTL_SECONDS, 'NX');
      if (set === 'OK') {
        return IncidentClaim.CLAIMED;
      }
      const held = await redis.get(key);
      return held?.startsWith(SCANNER_ALERT_PHASE_SENT) === true
        ? IncidentClaim.ALREADY_SENT
        : IncidentClaim.PENDING;
    });
  }

  async confirm(row: string, sinceIso: string): Promise<void> {
    await this.run(null, async (redis) => {
      const sent = this.value(SCANNER_ALERT_PHASE_SENT, sinceIso);
      await redis.set(this.key(row), sent, 'EX', SCANNER_ALERT_OPEN_TTL_SECONDS);
      return null;
    });
  }

  async clear(row: string): Promise<void> {
    await this.run(null, async (redis) => {
      await redis.del(this.key(row));
      return null;
    });
  }

  async read(row: string): Promise<StoredIncident> {
    return this.run<StoredIncident>({ available: false, since: null }, async (redis) => {
      return { available: true, since: readStoredSince(await redis.get(this.key(row))) };
    });
  }

  async onModuleDestroy(): Promise<void> {
    const client = this.client;
    this.client = null;
    await client?.quit().catch(() => 'OK');
  }

  private key(row: string): string {
    return `${SCANNER_ALERT_KEY_PREFIX}${row}`;
  }

  private value(phase: string, sinceIso: string): string {
    return `${phase}${SCANNER_ALERT_PHASE_SEPARATOR}${sinceIso}`;
  }

  private async run<T>(fallback: T, work: (redis: Redis) => Promise<T>): Promise<T> {
    const redis = this.connection();
    if (redis === null) {
      return fallback;
    }
    try {
      return await work(redis);
    } catch (error: unknown) {
      // The name only: a connection error message can carry the Redis URL.
      this.logger.warn(`incident record unavailable (${(error as Error).name})`);
      return fallback;
    }
  }

  private connection(): Redis | null {
    const url = AppConfig.get().REDIS_URL;
    if (!url) {
      return null;
    }
    if (this.client === null) {
      this.client = new Redis(url, {
        connectTimeout: SCANNER_ALERT_REDIS_TIMEOUT_MS,
        commandTimeout: SCANNER_ALERT_REDIS_TIMEOUT_MS,
        maxRetriesPerRequest: 1,
      });
      // An unhandled 'error' event would take the process down.
      this.client.on('error', () => {
        this.logger.debug('incident record connection error');
      });
    }
    return this.client;
  }
}
