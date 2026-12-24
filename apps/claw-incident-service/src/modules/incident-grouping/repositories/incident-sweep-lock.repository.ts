import { Injectable } from '@nestjs/common';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  INCIDENT_RELEASE_LOCK_SCRIPT,
  INCIDENT_SWEEP_LOCK_KEY,
} from '../constants/incident-sweep.constants';

/** One sweeper at a time across replicas (rule 17 item 8). Only the owner's token can release the lock. */
@Injectable()
export class IncidentSweepLockRepository {
  constructor(private readonly redis: RedisService) {}

  /** `lockSeconds` is the registry setting `incident.sweepLockSeconds`. */
  async acquire(ownerToken: string, lockSeconds: number): Promise<boolean> {
    return this.redis.setNxEx(INCIDENT_SWEEP_LOCK_KEY, ownerToken, lockSeconds);
  }

  async release(ownerToken: string): Promise<boolean> {
    const reply = await this.redis.evalScript(
      INCIDENT_RELEASE_LOCK_SCRIPT,
      [INCIDENT_SWEEP_LOCK_KEY],
      [ownerToken],
    );
    return reply === 1;
  }
}
