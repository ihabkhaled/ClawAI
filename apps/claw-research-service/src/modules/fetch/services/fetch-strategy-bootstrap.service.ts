import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import { FetchStrategyConfigRepository } from '../repositories/fetch-strategy-config.repository';
import { FetchStrategyKind } from '../../../generated/prisma';
import { currentRoleRunsApiLoops } from '../../../common/utilities/research-role.utility';
import { strategyDefaultsFor } from '../utilities/strategy-defaults.utility';

/**
 * Idempotent seeder: every `FetchStrategyKind` gets exactly one
 * `FetchStrategyConfig` row at its default tier, enablement, timeout and base
 * URL — and a row that already exists is never touched, so an admin's
 * choice survives every reboot and every deploy.
 */
@Injectable()
export class FetchStrategyBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(FetchStrategyBootstrapService.name);

  constructor(private readonly configs: FetchStrategyConfigRepository) {}

  async onModuleInit(): Promise<void> {
    // Seeds and sweeps belong to the API role; the worker container must not repeat them.
    if (!currentRoleRunsApiLoops()) {
      return;
    }
    for (const kind of Object.values(FetchStrategyKind)) {
      await this.ensureSeeded(kind);
    }
  }

  private async ensureSeeded(kind: FetchStrategyKind): Promise<void> {
    const existing = await this.configs.findByKind(kind);
    if (existing !== null) {
      return;
    }
    const defaults = strategyDefaultsFor(kind);
    await this.configs.create({
      kind,
      enabled: defaults.enabled,
      tier: defaults.tier,
      timeoutMs: defaults.timeoutMs,
      publicConfig: toInputJson(
        defaults.baseUrl === undefined ? {} : { baseUrl: defaults.baseUrl },
      ),
    });
    this.logger.log(`Seeded fetch strategy ${kind} (enabled=${String(defaults.enabled)})`);
  }
}
