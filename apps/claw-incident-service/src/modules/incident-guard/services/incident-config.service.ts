import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { INCIDENT_ENROL_EVERYONE } from '../../incidents/constants/incident-config.constants';
import {
  IncidentConfigKey,
  IncidentSwitchValue,
} from '../../incidents/enums/incident-config-key.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import type {
  IncidentConfigChange,
  IncidentConfigView,
} from '../../incidents/types/incident-config.types';
import type { IncidentConfigPort } from '../../incidents/types/incident-ports.types';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { IncidentConfigRepository } from '../repositories/incident-config.repository';
import type { IncidentConfigSnapshot, IncidentConfigValues } from '../types/incident-guard.types';
import {
  isStorableConfigValue,
  parseEnrolledUsers,
  toConfigView,
} from '../utilities/incident-config-value.utility';
import { orUnavailable } from '../utilities/incident-unavailable.utility';
import { withDeadline } from '../utilities/with-deadline.utility';

/**
 * The kill switches. Everything is OFF until an admin turns it on. A value is served from memory for at most
 * `incident.configCacheSeconds`, counted from when the read STARTED: that is the bound for every replica to honour a
 * change. After it the table must be read again; if it cannot be, the answer is 503. An old value is never kept.
 */
@Injectable()
export class IncidentConfigService implements IncidentConfigPort {
  private readonly logger = new Logger(IncidentConfigService.name);
  private cache: IncidentConfigSnapshot | null = null;
  private inflight: Promise<IncidentConfigValues> | null = null;

  constructor(
    private readonly repository: IncidentConfigRepository,
    private readonly settings: CachedSettingsReader,
  ) {}

  async isOn(key: IncidentConfigKey): Promise<boolean> {
    return (await this.values()).get(key) === IncidentSwitchValue.ON;
  }

  async isEnrolled(userId: string): Promise<boolean> {
    const enrolled = parseEnrolledUsers(
      (await this.values()).get(IncidentConfigKey.ENROLLED_USERS),
    );
    return enrolled.includes(INCIDENT_ENROL_EVERYONE) || enrolled.includes(userId);
  }

  /** Read from the table, not the cache: an admin edits against the current version. */
  async list(): Promise<IncidentConfigView[]> {
    const rows = await this.guarded(() => this.repository.findAll());
    const byKey = new Map(rows.map((row) => [row.key, row]));
    return Object.values(IncidentConfigKey).map((key) => toConfigView(key, byKey.get(key)));
  }

  async update(change: IncidentConfigChange): Promise<IncidentConfigView> {
    if (!isStorableConfigValue(change.key, change.value)) {
      throw incidentException(IncidentErrorCode.REQUEST_INVALID);
    }
    try {
      const row = await this.guarded(() => this.repository.change(change));
      if (row === null) throw incidentException(IncidentErrorCode.VERSION_CONFLICT);
      this.logger.log(`incident config changed key=${change.key} version=${String(row.version)}`);
      return toConfigView(change.key, row);
    } finally {
      // Also after a failure: the commit may have gone through before the connection was lost.
      this.cache = null;
      this.inflight = null;
    }
  }

  private async values(): Promise<IncidentConfigValues> {
    return this.cache !== null && Date.now() < this.cache.expiresAt
      ? this.cache.values
      : this.guarded(() => this.load());
  }

  /** One read at a time. A read that is too slow is abandoned, so the next request starts a new one. */
  private async load(): Promise<IncidentConfigValues> {
    const flight = this.inflight ?? this.startRead();
    try {
      return await withDeadline(
        () => flight,
        this.settings.get(incidentSettingsRegistry.settings.limiterTimeoutMs),
      );
    } catch (error: unknown) {
      if (this.inflight === flight) this.inflight = null;
      throw error;
    }
  }

  private startRead(): Promise<IncidentConfigValues> {
    const ttlSeconds = this.settings.get(incidentSettingsRegistry.settings.configCacheSeconds);
    const expiresAt = Date.now() + ttlSeconds * 1000;
    const flight: Promise<IncidentConfigValues> = this.repository.findAll().then((rows) => {
      const values = new Map(rows.map((row) => [row.key, row.value]));
      // An abandoned read, or one a change overtook, may hold old values: it never fills the cache.
      if (this.inflight === flight) {
        this.cache = { values, expiresAt };
        this.inflight = null;
      }
      return values;
    });
    this.inflight = flight;
    return flight;
  }

  private guarded<T>(work: () => Promise<T>): Promise<T> {
    return orUnavailable(work, this.settings, this.logger, 'incident config');
  }
}
