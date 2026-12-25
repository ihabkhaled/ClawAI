import { Inject, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  INCIDENT_CONFIG,
  INCIDENT_SANITIZER,
} from '../../incidents/constants/incident-tokens.constants';
import type { FixResultDto } from '../../incidents/dto/incident-fix.dto';
import { IncidentConfigKey } from '../../incidents/enums/incident-config-key.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { FixRequestResultOutcome } from '../../incidents/enums/incident-fix.enum';
import { FixRequestState, IncidentTrustStatus } from '../../incidents/enums/incident-stored.enum';
import type {
  ClaimedFixRequest,
  FixClaimView,
  FixHeartbeatView,
  FixResultView,
  FixRunLimits,
} from '../../incidents/types/incident-fix.types';
import type {
  IncidentConfigPort,
  IncidentSanitizerPort,
} from '../../incidents/types/incident-ports.types';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import { sha256Hex } from '../../incidents/utilities/incident-signature.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { FixRequestRepository } from '../repositories/fix-request.repository';
import type { EligibleFixRequest } from '../types/incident-fixes.types';
import { newClaimToken, severitiesFrom } from '../utilities/fix-request.utility';

/**
 * The runner's side of a fix request (REQ-HEAL-001). Per ADR-229 this service only records: it runs no model, no
 * command and no git. A person-started runner outside the service claims one request and reports what it prepared.
 * Claiming needs the `repair_jobs` switch, and only reports of enrolled accounts count towards a request.
 */
@Injectable()
export class FixRunnerService {
  private readonly logger = new Logger(FixRunnerService.name);

  constructor(
    private readonly repository: FixRequestRepository,
    private readonly settings: CachedSettingsReader,
    @Inject(INCIDENT_CONFIG) private readonly config: IncidentConfigPort,
    @Inject(INCIDENT_SANITIZER) private readonly sanitizer: IncidentSanitizerPort,
  ) {}

  async claim(runnerId: string): Promise<FixClaimView> {
    if (!(await this.config.isOn(IncidentConfigKey.REPAIR_JOBS))) {
      throw incidentException(IncidentErrorCode.DISABLED);
    }
    const keys = incidentSettingsRegistry.settings;
    const maxAttempts = this.settings.get(keys.fixMaxAttempts);
    await this.repository.releaseExpired(new Date(), maxAttempts);
    await this.propose();
    const next = await this.nextEligible();
    if (next === null) return { fix: null };
    const claimToken = newClaimToken();
    const leaseSeconds = this.settings.get(keys.fixLeaseSeconds);
    const limits = this.runLimits();
    const claimed = await this.repository.claim(
      {
        id: next.request.id,
        runnerId,
        claimTokenHash: sha256Hex(claimToken),
        claimExpiresAt: new Date(Date.now() + leaseSeconds * 1000),
      },
      {
        day: new Date().toISOString().slice(0, 10),
        cents: limits.maxUsdCents,
        dailyCapCents: this.settings.get(keys.fixDailyCapCents),
      },
    );
    if (claimed === null) {
      this.logger.log('claim: nothing handed out (taken by another runner, or daily cap reached)');
      return { fix: null };
    }
    this.logger.log(`claim: id=${claimed.id} attempt=${String(claimed.attempts)}`);
    return {
      fix: {
        id: claimed.id,
        claimToken,
        leaseSeconds,
        attempt: claimed.attempts,
        maxAttempts,
        limits,
        evidence: await this.evidence(claimed.incidentId, next.reporters),
      },
    };
  }

  /** The runner asks this while it works: an admin stops a run by rejecting it or turning `repair_jobs` off. */
  async heartbeat(id: string, claimToken: string): Promise<FixHeartbeatView> {
    const current = await this.repository.findById(id);
    const live =
      current !== null &&
      current.state === FixRequestState.CLAIMED &&
      current.claimTokenHash === sha256Hex(claimToken) &&
      current.claimExpiresAt !== null &&
      current.claimExpiresAt > new Date();
    return { stop: !live || !(await this.config.isOn(IncidentConfigKey.REPAIR_JOBS)) };
  }

  async submitResult(id: string, result: FixResultDto): Promise<FixResultView> {
    const text = this.sanitizer.sanitize({ message: result.summary, logTail: null });
    const state = this.stateAfter(result.outcome, await this.repository.findById(id));
    const saved = await this.repository.saveResult({
      id,
      claimTokenHash: sha256Hex(result.claimToken),
      now: new Date(),
      state,
      summary: text.message,
      summaryFlagged: text.trustStatus !== IncidentTrustStatus.VALIDATED,
      changedFiles: [...new Set(result.changedFiles)],
    });
    if (!saved) throw incidentException(IncidentErrorCode.FIX_STATE_CONFLICT);
    this.logger.log(`submitResult: id=${id} state=${state}`);
    return { id, state };
  }

  /** A failed attempt goes back to the queue while attempts remain. */
  private stateAfter(
    outcome: FixRequestResultOutcome,
    current: { attempts: number } | null,
  ): FixRequestState {
    if (outcome === FixRequestResultOutcome.PREPARED) return FixRequestState.PREPARED;
    const limit = this.settings.get(incidentSettingsRegistry.settings.fixMaxAttempts);
    return current !== null && current.attempts < limit
      ? FixRequestState.PROPOSED
      : FixRequestState.FAILED;
  }

  private runLimits(): FixRunLimits {
    const keys = incidentSettingsRegistry.settings;
    return {
      maxUsdCents: this.settings.get(keys.fixRunCapCents),
      memoryMb: this.settings.get(keys.fixRunMemoryMb),
      cpus: this.settings.get(keys.fixRunCpus),
      maxModelRequests: this.settings.get(keys.fixMaxModelRequests),
    };
  }

  private async propose(): Promise<void> {
    const keys = incidentSettingsRegistry.settings;
    let room = this.settings.get(keys.fixMaxOpen) - (await this.repository.countOpen());
    if (room <= 0) return;
    const minAccounts = this.settings.get(keys.fixMinAccounts);
    const candidates = await this.repository.findCandidates({
      minOccurrences: this.settings.get(keys.fixMinOccurrences),
      severities: severitiesFrom(this.settings.get(keys.fixMinSeverity)),
      scanLimit: this.settings.get(keys.fixScanLimit),
    });
    for (const incident of candidates) {
      if (room <= 0) return;
      if ((await this.enrolledReporters(incident.id)).length < minAccounts) continue;
      await this.repository.propose(incident.id);
      room -= 1;
    }
  }

  private async enrolledReporters(incidentId: string): Promise<string[]> {
    const reporters = await this.repository.findReporters(incidentId);
    const enrolled = await Promise.all(reporters.map((userId) => this.config.isEnrolled(userId)));
    return reporters.filter((_userId, index) => enrolled.at(index) === true);
  }

  /**
   * The oldest waiting request whose group still has enough enrolled accounts. Enrolment may have been taken back,
   * or the reports may have expired, since it was proposed: such a request waits and costs nothing.
   */
  private async nextEligible(): Promise<EligibleFixRequest | null> {
    const keys = incidentSettingsRegistry.settings;
    const minAccounts = this.settings.get(keys.fixMinAccounts);
    for (const request of await this.repository.findProposed(this.settings.get(keys.fixMaxOpen))) {
      const reporters = await this.enrolledReporters(request.incidentId);
      if (reporters.length >= minAccounts) return { request, reporters };
    }
    return null;
  }

  private async evidence(
    incidentId: string,
    reporters: string[],
  ): Promise<ClaimedFixRequest['evidence']> {
    const incident = await this.repository.findIncident(incidentId);
    if (incident === null) throw incidentException(IncidentErrorCode.NOT_FOUND);
    const take = this.settings.get(incidentSettingsRegistry.settings.fixSampleCount);
    return {
      component: incident.component,
      version: incident.version,
      severity: incident.severity,
      count: incident.count,
      samples: await this.repository.findSamples(incidentId, reporters, take),
    };
  }
}
