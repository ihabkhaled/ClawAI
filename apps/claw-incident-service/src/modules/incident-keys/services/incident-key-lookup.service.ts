import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { INCIDENT_HOUR_SECONDS } from '../../incident-guard/constants/incident-guard.constants';
import { orUnavailable } from '../../incident-guard/utilities/incident-unavailable.utility';
import { INCIDENT_KEY_ID_PATTERN } from '../../incidents/constants/incident-signature.constants';
import type { IncidentSigningKey } from '../../incidents/types/incident-key.types';
import type { IncidentKeyPort } from '../../incidents/types/incident-ports.types';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { IncidentKeyRepository } from '../repositories/incident-key.repository';
import type { IncidentKeyRow } from '../types/incident-keys.types';
import { canSign } from '../utilities/incident-key.utility';

/** What the other modules may ask about keys. Read from the table each time, so a revocation holds at once. */
@Injectable()
export class IncidentKeyLookupService implements IncidentKeyPort {
  private readonly logger = new Logger(IncidentKeyLookupService.name);

  constructor(
    private readonly keys: IncidentKeyRepository,
    private readonly settings: CachedSettingsReader,
  ) {}

  async findSigningKey(keyId: string, userId: string): Promise<IncidentSigningKey | null> {
    if (!INCIDENT_KEY_ID_PATTERN.test(keyId)) return null;
    return orUnavailable(
      async () => {
        const key = await this.keys.findOwned(keyId, userId);
        return key !== null && canSign(key, Date.now()) ? this.toSigningKey(key) : null;
      },
      this.settings,
      this.logger,
      'incident key lookup',
    );
  }

  /** A failure is thrown as it is: the erasure consumer must retry it, not report it done. */
  async deleteAllForUser(userId: string): Promise<number> {
    const count = await this.keys.deleteAllForUser(userId);
    this.logger.log(`incident keys erased count=${String(count)}`);
    return count;
  }

  private async toSigningKey(key: IncidentKeyRow): Promise<IncidentSigningKey> {
    const firstKeyAt = (await this.keys.firstKeyCreatedAt(key.userId)) ?? key.createdAt;
    const ageHours = this.settings.get(incidentSettingsRegistry.settings.newAccountAgeHours);
    return {
      id: key.id,
      userId: key.userId,
      installationId: key.installationId,
      publicKey: key.publicKey,
      isNewAccount: Date.now() - firstKeyAt.getTime() < ageHours * INCIDENT_HOUR_SECONDS * 1000,
    };
  }
}
