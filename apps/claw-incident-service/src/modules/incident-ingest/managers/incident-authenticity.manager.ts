import { Inject, Injectable } from '@nestjs/common';
import { resolveClientAddress } from '@claw/shared-auth';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  INCIDENT_BUDGETS,
  INCIDENT_KEYS,
  INCIDENT_NONCES,
} from '../../incidents/constants/incident-tokens.constants';
import { IncidentNonceOutcome } from '../../incidents/enums/incident-decision.enum';
import { IncidentRefusalReason } from '../../incidents/enums/incident-metric.enum';
import type { IncidentSender } from '../../incidents/types/incident-event.types';
import type { IncidentSigningKey } from '../../incidents/types/incident-key.types';
import type {
  IncidentBudgetPort,
  IncidentKeyPort,
  IncidentNoncePort,
} from '../../incidents/types/incident-ports.types';
import type { IncidentSignatureHeaders } from '../../incidents/types/incident-signature.types';
import {
  buildBatchSigningText,
  verifyIncidentSignature,
} from '../../incidents/utilities/incident-signature.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import {
  UNKNOWN_ADDRESS,
  UNREGISTERED_SUBJECT_PREFIX,
} from '../constants/incident-ingest.constants';
import { IncidentRefusalService } from '../services/incident-refusal.service';
import type { IncidentIngestRequest } from '../types/incident-ingest.types';
import {
  isFreshTimestamp,
  readSignatureHeaders,
} from '../utilities/incident-ingest-request.utility';

/**
 * Who sent these bytes. The lookup budget, the key lookup, the request budget, then freshness, then the signature, then the nonce. Every "no" is the same 401, and a
 * request with a missing or unknown key is charged too, so guessing keys is not free.
 */
@Injectable()
export class IncidentAuthenticityManager {
  constructor(
    @Inject(INCIDENT_BUDGETS) private readonly budgets: IncidentBudgetPort,
    @Inject(INCIDENT_NONCES) private readonly nonces: IncidentNoncePort,
    @Inject(INCIDENT_KEYS) private readonly keys: IncidentKeyPort,
    private readonly settings: CachedSettingsReader,
    private readonly refusals: IncidentRefusalService,
  ) {}

  /** `bodySha256` is the server's own hash of the received bytes. */
  async authenticate(
    request: IncidentIngestRequest,
    bodySha256: string,
    now: Date,
  ): Promise<IncidentSender> {
    const headers = readSignatureHeaders(request.headers);
    const address = await this.chargeLookup(request);
    const key = headers === null ? null : await this.findKey(headers.keyId, request.userId);
    await this.chargeRequest(request, key, address);
    if (headers === null) throw this.refusals.unauthorized(IncidentRefusalReason.HEADERS);
    await this.assertFresh(headers.timestamp, now);
    if (key === null) throw this.refusals.unauthorized(IncidentRefusalReason.UNKNOWN_KEY);
    this.assertSigned(request, headers, key, bodySha256);
    await this.claimNonce(headers, bodySha256);
    return { userId: request.userId, installationId: key.installationId, keyId: key.id };
  }

  private async findKey(keyId: string, userId: string): Promise<IncidentSigningKey | null> {
    const key = await this.refusals.orUnavailable('signing key lookup', () =>
      this.keys.findSigningKey(keyId, userId),
    );
    // The lookup already binds the key to the account; a mistake there must not become someone else's report.
    return key?.userId === userId ? key : null;
  }

  /** Before the first database read: the account of the token and the address pay for every lookup. */
  private async chargeLookup(request: IncidentIngestRequest): Promise<string> {
    const client = await this.refusals.orUnavailable('client address', () =>
      resolveClientAddress(request.headers, request.socketAddress),
    );
    const address = client?.address ?? UNKNOWN_ADDRESS;
    await this.refusals.charge('lookup budget', () =>
      this.budgets.consumeLookup({ address, userId: request.userId }),
    );
    return address;
  }

  private async chargeRequest(
    request: IncidentIngestRequest,
    key: IncidentSigningKey | null,
    address: string,
  ): Promise<void> {
    const unregistered = `${UNREGISTERED_SUBJECT_PREFIX}${request.userId}`;
    await this.refusals.charge('request budget', () =>
      this.budgets.consumeRequest({
        address,
        userId: request.userId,
        installationId: key?.installationId ?? unregistered,
        keyId: key?.id ?? unregistered,
        isNewAccount: key?.isNewAccount ?? true,
      }),
    );
  }

  private async assertFresh(timestamp: string, now: Date): Promise<void> {
    const skewSeconds = await this.refusals.orUnavailable('signature skew setting', () =>
      this.settings.get(incidentSettingsRegistry.settings.signatureSkewSeconds),
    );
    if (!isFreshTimestamp(timestamp, now.getTime(), skewSeconds)) {
      throw this.refusals.unauthorized(IncidentRefusalReason.STALE);
    }
  }

  private assertSigned(
    request: IncidentIngestRequest,
    headers: IncidentSignatureHeaders,
    key: IncidentSigningKey,
    bodySha256: string,
  ): void {
    const signedText = buildBatchSigningText({
      method: request.method,
      path: request.originalUrl,
      bodySha256,
      timestamp: headers.timestamp,
      nonce: headers.nonce,
      installationId: key.installationId,
      keyId: key.id,
    });
    if (!verifyIncidentSignature(key.publicKey, signedText, headers.signature)) {
      throw this.refusals.unauthorized(IncidentRefusalReason.SIGNATURE);
    }
  }

  /** Only after the signature: a stranger must not be able to use up a nonce. The same bytes again is a retry. */
  private async claimNonce(headers: IncidentSignatureHeaders, bodySha256: string): Promise<void> {
    const { outcome } = await this.nonces.claim({
      keyId: headers.keyId,
      nonce: headers.nonce,
      bodySha256,
    });
    if (outcome === IncidentNonceOutcome.CLAIMED || outcome === IncidentNonceOutcome.SAME_BODY) {
      return;
    }
    throw outcome === IncidentNonceOutcome.REUSED
      ? this.refusals.unauthorized(IncidentRefusalReason.NONCE_REUSED)
      : this.refusals.unavailable();
  }
}
