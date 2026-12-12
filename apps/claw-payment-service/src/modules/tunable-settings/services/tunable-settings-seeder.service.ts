import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { CachedSettingsReader, describeDrift, planSeed } from '@claw/shared-settings';

import { TunableSettingsRepository } from '../repositories/tunable-settings.repository';
import { paymentSettingsRegistry } from '../settings/payment.settings';

/**
 * Inserts the default of every key that has no row yet, on every boot. Idempotent and never an overwrite
 * (`INSERT ... ON CONFLICT DO NOTHING`): a value an admin set survives every deploy, a new key appears with
 * its default, and two replicas booting together do not collide. Soft-fails like `PermissionsSeederService`:
 * a database blip at boot must not take payment-service down, and the reader serves the registry defaults
 * until the table can be read.
 */
@Injectable()
export class TunableSettingsSeederService implements OnModuleInit {
  private readonly logger = new Logger(TunableSettingsSeederService.name);

  constructor(
    private readonly repository: TunableSettingsRepository,
    private readonly reader: CachedSettingsReader,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      const inserted = await this.seed();
      this.logger.log(`onModuleInit: seeded ${String(inserted)} missing setting(s)`);
    } catch (error: unknown) {
      this.logger.error(
        `onModuleInit: seeding failed, defaults are served - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
    await this.reader.ensureLoaded();
  }

  /** Inserts the missing defaults and reports drift (rows with no definition, rows on an old default). */
  async seed(): Promise<number> {
    const existing = await this.repository.list();
    const rows = planSeed(
      paymentSettingsRegistry,
      existing.map((row) => row.key),
    );
    const inserted = rows.length === 0 ? 0 : await this.repository.insertDefaults(rows);
    this.reportDrift(existing);
    return inserted;
  }

  private reportDrift(existing: Parameters<typeof describeDrift>[1]): void {
    const drift = describeDrift(paymentSettingsRegistry, existing);
    if (drift.orphans.length > 0) {
      this.logger.warn(
        `reportDrift: rows with no definition (ignored): ${drift.orphans.join(', ')}`,
      );
    }
    if (drift.defaultChanged.length > 0) {
      this.logger.warn(
        `reportDrift: rows still on a superseded default: ${drift.defaultChanged.map((item) => item.key).join(', ')}`,
      );
    }
  }
}
