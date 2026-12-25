import {
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { LiveErrorCode } from '../../../common/enums/live-error-code.enum';
import { LiveSourceKind } from '../../../generated/prisma';
import { LiveStartGateManager } from '../../billing/managers/live-start-gate.manager';
import { RunCoordinatorService } from '../../processing/services/run-coordinator.service';
import type { ActiveLivePolicy } from '../../policy/types/live-policy.types';
import type { SourceResolution } from '../../sources/types/source-resolution.types';
import { LiveSessionRepository } from '../repositories/live-session.repository';
import { LivePresenceManager } from './live-presence.manager';

/** The gates a new analysable session passes, in order, before a run is attached. */
@Injectable()
export class LiveSessionAdmissionManager {
  constructor(
    private readonly sessions: LiveSessionRepository,
    private readonly presence: LivePresenceManager,
    private readonly coordinator: RunCoordinatorService,
    private readonly startGate: LiveStartGateManager,
  ) {}

  /** The plan's monthly money limit, asked once before a run is attached. 402 or 503. */
  assertMayStart(userId: string): Promise<void> {
    return this.startGate.assertMayStart(userId);
  }

  assertProcessingAllowed(policy: ActiveLivePolicy): void {
    if (policy.config.killSwitch) {
      throw new ServiceUnavailableException({
        message: 'Live analysis is paused',
        errorCode: LiveErrorCode.LIVE_DISABLED,
      });
    }
  }

  /** HLS needs the viewer's own rights attestation; FIXTURE is platform content. */
  assertAttestation(resolution: SourceResolution, attestRights: boolean): void {
    if (resolution.sourceKind === LiveSourceKind.HLS && !attestRights) {
      throw new UnprocessableEntityException({
        message: 'Confirm you have the right to analyse this stream',
        errorCode: LiveErrorCode.LIVE_RIGHTS_ATTESTATION_REQUIRED,
      });
    }
  }

  /** The 429 of the concurrent-session limit. */
  limitReached(): HttpException {
    return new HttpException(
      { message: 'Too many live sessions open', errorCode: LiveErrorCode.LIVE_SESSION_LIMIT },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  /**
   * Refuses early, before a run is attached; the limit is checked again when the session is
   * written. `maxOpen` is the caller's plan limit.
   */
  async assertLimits(userId: string, policy: ActiveLivePolicy, maxOpen: number): Promise<void> {
    if ((await this.sessions.countOpen(userId)) >= maxOpen) throw this.limitReached();
    const started = await this.presence.countHourlyStart(userId, Date.now());
    if (started > policy.config.sessionsPerUserPerHour) {
      throw new HttpException(
        {
          message: 'Too many live sessions started this hour',
          errorCode: LiveErrorCode.LIVE_SESSION_RATE_LIMITED,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async assertCapacity(): Promise<void> {
    const refusal = await this.coordinator.admissionRefusal();
    if (refusal !== null) {
      throw new ServiceUnavailableException({
        message: 'Live analysis is at capacity, try again shortly',
        errorCode: LiveErrorCode.CAPACITY,
        reason: refusal,
      });
    }
  }
}
