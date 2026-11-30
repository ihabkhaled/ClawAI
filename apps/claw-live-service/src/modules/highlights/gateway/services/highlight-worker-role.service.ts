import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { LiveRole } from '../../../../common/enums/live-role.enum';
import { deriveHighlightWorkerDbPassword } from '../../../../common/utilities/highlight-worker-db.utility';
import {
  HIGHLIGHT_WORKER_ROLE_ATTEMPTS,
  HIGHLIGHT_WORKER_ROLE_RETRY_MS,
} from '../constants/highlight-worker-grants.constants';
import { HighlightWorkerRoleRepository } from '../repositories/highlight-worker-role.repository';
import {
  highlightScramVerifier,
  highlightWorkerRoleStatements,
} from '../utilities/highlight-worker-role-sql.utility';

/**
 * Creates and grants the worker's database role at every boot of the production API container
 * (LIVE_ROLE=api, after the entrypoint migrated), so a new table starts denied and a rotated worker
 * token takes effect. It runs before the server listens, so a healthy live-service means the role is
 * there. A failure never stops Live: the worker then cannot connect and stays unhealthy.
 */
@Injectable()
export class HighlightWorkerRoleService implements OnApplicationBootstrap {
  private readonly logger = new Logger(HighlightWorkerRoleService.name);

  constructor(private readonly repository: HighlightWorkerRoleRepository) {}

  async onApplicationBootstrap(): Promise<void> {
    const config = AppConfig.get();
    if (config.LIVE_ROLE !== LiveRole.API) return;
    if (config.HIGHLIGHT_WORKER_TOKEN === undefined) {
      this.logger.warn(
        'HIGHLIGHT_WORKER_TOKEN is not set: the highlight worker gateway refuses every call and no worker database role is written',
      );
      return;
    }
    await this.provision(config.HIGHLIGHT_WORKER_TOKEN);
  }

  /** True when the role was written. */
  async provision(workerToken: string, waitMs = HIGHLIGHT_WORKER_ROLE_RETRY_MS): Promise<boolean> {
    const verifier = highlightScramVerifier(deriveHighlightWorkerDbPassword(workerToken));
    const statements = highlightWorkerRoleStatements(verifier);
    for (let attempt = 1; attempt <= HIGHLIGHT_WORKER_ROLE_ATTEMPTS; attempt += 1) {
      try {
        await this.repository.apply(statements);
        this.logger.log('the highlight worker database role is written');
        return true;
      } catch (error: unknown) {
        // The name only: a database error may quote the statement.
        this.logger.error(
          `the highlight worker database role was not written attempt=${String(attempt)} error=${error instanceof Error ? error.name : 'unknown'}`,
        );
        if (attempt < HIGHLIGHT_WORKER_ROLE_ATTEMPTS) {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
      }
    }
    return false;
  }
}
