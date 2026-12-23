import { randomBytes } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  INCIDENT_CHALLENGE_KEY_PREFIX,
  INCIDENT_NONCE_KEY_PREFIX,
} from '../../incidents/constants/incident-redis.constants';
import { INCIDENT_CHALLENGE_BYTES } from '../../incidents/constants/incident-signature.constants';
import {
  IncidentChallengeOutcome,
  IncidentNonceOutcome,
} from '../../incidents/enums/incident-decision.enum';
import type {
  IncidentNonceDecision,
  IncidentNonceInput,
} from '../../incidents/types/incident-decision.types';
import type { IncidentNoncePort } from '../../incidents/types/incident-ports.types';
import { sha256Hex } from '../../incidents/utilities/incident-signature.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { INCIDENT_SHA256_PATTERN } from '../constants/incident-guard.constants';
import { failureName } from '../utilities/incident-unavailable.utility';
import { withDeadline } from '../utilities/with-deadline.utility';

/** Single-use nonces and challenges. **Fails CLOSED** like the budgets, and never throws. */
@Injectable()
export class IncidentNonceRepository implements IncidentNoncePort {
  private readonly logger = new Logger(IncidentNonceRepository.name);

  constructor(
    private readonly redis: RedisService,
    private readonly settings: CachedSettingsReader,
  ) {}

  async claim(input: IncidentNonceInput): Promise<IncidentNonceDecision> {
    try {
      return { outcome: await this.bounded(() => this.claimOnce(input)) };
    } catch (error: unknown) {
      this.logger.error(`incident nonce store unavailable, refusing: ${failureName(error)}`);
      return { outcome: IncidentNonceOutcome.UNAVAILABLE };
    }
  }

  /** One live challenge per account: a new one replaces the last, so asking in a loop cannot fill Redis. */
  async issueChallenge(userId: string): Promise<{ challenge: string; expiresAt: Date } | null> {
    try {
      const ttlSeconds = this.settings.get(incidentSettingsRegistry.settings.challengeTtlSeconds);
      const challenge = randomBytes(INCIDENT_CHALLENGE_BYTES).toString('base64url');
      const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
      await this.bounded(() =>
        this.redis.set(this.challengeKey(userId), sha256Hex(challenge), ttlSeconds),
      );
      return { challenge, expiresAt };
    } catch (error: unknown) {
      this.logger.error(`incident challenge store unavailable, refusing: ${failureName(error)}`);
      return null;
    }
  }

  async consumeChallenge(userId: string, challenge: string): Promise<IncidentChallengeOutcome> {
    try {
      const stored: unknown = await this.bounded(() =>
        this.redis.getDel(this.challengeKey(userId)),
      );
      if (stored === null) return IncidentChallengeOutcome.UNKNOWN;
      if (typeof stored === 'string' && INCIDENT_SHA256_PATTERN.test(stored)) {
        return stored === sha256Hex(challenge)
          ? IncidentChallengeOutcome.CONSUMED
          : IncidentChallengeOutcome.UNKNOWN;
      }
      this.logger.error('incident challenge store gave a malformed reply, refusing');
    } catch (error: unknown) {
      this.logger.error(`incident challenge store unavailable, refusing: ${failureName(error)}`);
    }
    return IncidentChallengeOutcome.UNAVAILABLE;
  }

  /** SET NX decides the race: of two requests with one nonce, Redis lets exactly one claim it. */
  private async claimOnce(input: IncidentNonceInput): Promise<IncidentNonceOutcome> {
    const key = `${INCIDENT_NONCE_KEY_PREFIX}${sha256Hex(`${input.keyId}\n${input.nonce}`)}`;
    const claimed: unknown = await this.redis.setNxEx(
      key,
      input.bodySha256,
      this.nonceTtlSeconds(),
    );
    if (claimed === true) return IncidentNonceOutcome.CLAIMED;
    // Not claimed must mean a stored body hash. A missing or odd value proves nothing, so it refuses.
    const firstBody: unknown = await this.redis.get(key);
    if (typeof firstBody !== 'string' || !INCIDENT_SHA256_PATTERN.test(firstBody)) {
      return IncidentNonceOutcome.UNAVAILABLE;
    }
    return firstBody === input.bodySha256
      ? IncidentNonceOutcome.SAME_BODY
      : IncidentNonceOutcome.REUSED;
  }

  /**
   * At least the whole time a signed batch can stay fresh (from skew before to skew after, plus the part of a second
   * the timestamp cannot show), so no pair of settings lets a nonce expire before its batch.
   */
  private nonceTtlSeconds(): number {
    const { nonceTtlSeconds, signatureSkewSeconds } = incidentSettingsRegistry.settings;
    return Math.max(
      this.settings.get(nonceTtlSeconds),
      this.settings.get(signatureSkewSeconds) * 2 + 1,
    );
  }

  /** The account is the key, so a challenge given to one account is unknown to every other. */
  private challengeKey(userId: string): string {
    return `${INCIDENT_CHALLENGE_KEY_PREFIX}${sha256Hex(userId)}`;
  }

  private bounded<T>(work: () => Promise<T>): Promise<T> {
    return withDeadline(
      work,
      this.settings.get(incidentSettingsRegistry.settings.limiterTimeoutMs),
    );
  }
}
