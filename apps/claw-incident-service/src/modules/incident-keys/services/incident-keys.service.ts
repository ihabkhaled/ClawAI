import { Inject, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { orUnavailable } from '../../incident-guard/utilities/incident-unavailable.utility';
import { INCIDENT_METRICS } from '../../incidents/constants/incident-tokens.constants';
import type {
  RegisterIncidentKeyDto,
  RotateIncidentKeyDto,
} from '../../incidents/dto/incident-key.dto';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentMetric, IncidentRefusalReason } from '../../incidents/enums/incident-metric.enum';
import { InstallationKeyStatus } from '../../incidents/enums/incident-stored.enum';
import type {
  IncidentChallengeView,
  IncidentKeyView,
} from '../../incidents/types/incident-key.types';
import type { IncidentMetricsPort } from '../../incidents/types/incident-ports.types';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import {
  buildRegisterSigningText,
  buildRotateSigningText,
  verifyIncidentSignature,
} from '../../incidents/utilities/incident-signature.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { IncidentKeyWriteOutcome } from '../enums/incident-key-write-outcome.enum';
import { IncidentKeyGateManager } from '../managers/incident-key-gate.manager';
import { IncidentKeyRepository } from '../repositories/incident-key.repository';
import type {
  IncidentKeyRow,
  IncidentKeyWriteResult,
  IncidentRequestOrigin,
} from '../types/incident-keys.types';
import { toKeyView } from '../utilities/incident-key.utility';

/**
 * Installation keys. Nobody gets a key without proving they hold its private half, over a challenge that works once.
 * Every authentication failure is the same 401; an unknown key and another account's key are never told apart.
 */
@Injectable()
export class IncidentKeysService {
  private readonly logger = new Logger(IncidentKeysService.name);

  constructor(
    private readonly gate: IncidentKeyGateManager,
    private readonly keys: IncidentKeyRepository,
    @Inject(INCIDENT_METRICS) private readonly metrics: IncidentMetricsPort,
    private readonly settings: CachedSettingsReader,
  ) {}

  issueChallenge(userId: string): Promise<IncidentChallengeView> {
    return this.gate.issueChallenge(userId);
  }

  async list(userId: string): Promise<IncidentKeyView[]> {
    const rows = await this.stored(() => this.keys.listOwned(userId));
    return rows.map((row) => toKeyView(row));
  }

  async register(
    userId: string,
    dto: RegisterIncidentKeyDto,
    origin: IncidentRequestOrigin,
  ): Promise<IncidentKeyView> {
    await this.gate.admit(userId, dto.challenge, origin);
    if (!verifyIncidentSignature(dto.publicKey, buildRegisterSigningText(dto), dto.signature)) {
      throw this.gate.unauthorized(IncidentRefusalReason.SIGNATURE);
    }
    const result = await this.stored(async () =>
      this.keys.register({
        userId,
        installationId: dto.installationId,
        publicKey: dto.publicKey,
        maxActiveKeys: this.settings.get(incidentSettingsRegistry.settings.maxActiveKeysPerAccount),
      }),
    );
    return this.accept(result);
  }

  async rotate(
    userId: string,
    keyId: string,
    dto: RotateIncidentKeyDto,
    origin: IncidentRequestOrigin,
  ): Promise<IncidentKeyView> {
    await this.gate.admit(userId, dto.challenge, origin);
    const old = await this.stored(() => this.keys.findOwned(keyId, userId));
    // Only an ACTIVE key may name its successor: one in its grace period has already been replaced.
    if (old === null || old.status !== InstallationKeyStatus.ACTIVE) {
      throw this.gate.unauthorized(IncidentRefusalReason.UNKNOWN_KEY);
    }
    if (!this.bothKeysSigned(old, dto)) {
      throw this.gate.unauthorized(IncidentRefusalReason.SIGNATURE);
    }
    const result = await this.stored(async () => {
      const grace = this.settings.get(incidentSettingsRegistry.settings.rotationGraceSeconds);
      return this.keys.rotate({
        userId,
        keyId: old.id,
        newPublicKey: dto.newPublicKey,
        graceEndsAt: new Date(Date.now() + grace * 1000),
      });
    });
    return this.accept(result);
  }

  /** Works while every switch is OFF: a user can always take a key out of use. */
  async revoke(userId: string, keyId: string): Promise<void> {
    if (!(await this.stored(() => this.keys.revoke(keyId, userId)))) {
      throw incidentException(IncidentErrorCode.NOT_FOUND);
    }
    this.logger.log('incident key revoked');
  }

  private bothKeysSigned(old: IncidentKeyRow, dto: RotateIncidentKeyDto): boolean {
    const text = buildRotateSigningText({
      challenge: dto.challenge,
      keyId: old.id,
      newPublicKey: dto.newPublicKey,
    });
    return (
      verifyIncidentSignature(old.publicKey, text, dto.oldKeySignature) &&
      verifyIncidentSignature(dto.newPublicKey, text, dto.newKeySignature)
    );
  }

  private accept(result: IncidentKeyWriteResult): IncidentKeyView {
    switch (result.outcome) {
      case IncidentKeyWriteOutcome.STORED:
        this.metrics.increment(IncidentMetric.KEYS_REGISTERED);
        this.logger.log('incident key stored');
        return toKeyView(result.key);
      case IncidentKeyWriteOutcome.LIMIT_REACHED:
        throw incidentException(IncidentErrorCode.KEY_LIMIT_REACHED);
      case IncidentKeyWriteOutcome.CONFLICT:
        throw incidentException(IncidentErrorCode.KEY_CONFLICT);
      case IncidentKeyWriteOutcome.NOT_ACTIVE:
        throw this.gate.unauthorized(IncidentRefusalReason.UNKNOWN_KEY);
    }
  }

  private stored<T>(work: () => Promise<T>): Promise<T> {
    return orUnavailable(work, this.settings, this.logger, 'incident key store');
  }
}
