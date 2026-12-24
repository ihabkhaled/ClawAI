import { Injectable } from '@nestjs/common';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { INCIDENT_CARDINALITY_KEY_PREFIX } from '../../incidents/constants/incident-redis.constants';
import { sha256Hex } from '../../incidents/utilities/incident-signature.utility';
import {
  INCIDENT_CARDINALITY_KEY_SECONDS,
  INCIDENT_CARDINALITY_SCRIPT,
} from '../constants/incident-grouping.constants';

/** The distinct groups each account opened on a day. A redelivered event finds its group already counted. */
@Injectable()
export class IncidentCardinalityRepository {
  constructor(private readonly redis: RedisService) {}

  /** True under the cap, false over it, null for a reply that is neither. A Redis error propagates. */
  async admit(
    userId: string,
    day: Date,
    identityKey: string,
    cap: number,
  ): Promise<boolean | null> {
    const subject = sha256Hex(JSON.stringify([userId, day.getTime()]));
    const reply = await this.redis.evalScript(
      INCIDENT_CARDINALITY_SCRIPT,
      [`${INCIDENT_CARDINALITY_KEY_PREFIX}${subject}`],
      [sha256Hex(identityKey), String(cap), String(INCIDENT_CARDINALITY_KEY_SECONDS)],
    );
    if (reply === 1) return true;
    return reply === 0 ? false : null;
  }
}
