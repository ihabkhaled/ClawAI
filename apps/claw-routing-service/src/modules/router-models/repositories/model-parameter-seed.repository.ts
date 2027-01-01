import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import { ModelLifecycle } from '../../../generated/prisma';
import { acquireTransactionLock } from '../../../common/utilities/advisory-lock.utility';
import { toDecimal } from '../../../common/utilities/decimal.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { SeedApplyOutcome } from '../../../common/enums';
import {
  MODEL_PARAMETER_SEED_LOCK_ID,
  PARAMETER_COUNT_PINNED_FIELD,
} from '../constants/model-parameter-count.constants';
import { SEED_STATUS_COMPLETED, SEED_STATUS_RUNNING } from '../constants/router-models.constants';
import {
  type ModelParameterSeedInput,
  type ModelParameterSeedResult,
} from '../types/model-parameter-count.types';
import { lookupPublishedParameterCount } from '../utilities/model-parameter-count.utility';

@Injectable()
export class ModelParameterSeedRepository {
  private readonly logger = new Logger(ModelParameterSeedRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Backfills the parameter count of registry rows that have none, once per
   * (name, version).
   *
   * Same three-layer run-once mechanism as the other routing seeds: a
   * transaction-scoped advisory lock so booting replicas serialise, a
   * `SeedExecution` ledger row keyed on (name, version), and a checksum so a
   * COMPLETED row whose rule table has since changed is REPORTED, not
   * re-applied (bump the version to apply an edited table).
   *
   * It only ever FILLS A GAP. A row that already carries a count (a runtime's
   * report, an earlier sync, an admin) is untouched, and so is a row whose
   * `parameterCountBillions` an admin pinned, including one pinned to NULL
   * ("this model's size is unknown"). A row no rule matches stays NULL: the
   * picker then shows the context window alone.
   */
  async applyOnce(input: ModelParameterSeedInput): Promise<ModelParameterSeedResult> {
    this.logger.debug(`applyOnce: name=${input.name} version=${String(input.version)}`);

    return this.prisma.transaction(async (transaction) => {
      await acquireTransactionLock(transaction, MODEL_PARAMETER_SEED_LOCK_ID);

      const execution = await transaction.orm.public.SeedExecution.where({
        name: input.name,
        version: input.version,
      }).first();
      if (execution?.status === SEED_STATUS_COMPLETED) {
        const outcome =
          execution.checksum === input.checksum
            ? SeedApplyOutcome.ALREADY_APPLIED
            : SeedApplyOutcome.CHECKSUM_MISMATCH;
        return { outcome, filled: 0, skipped: 0 };
      }

      await transaction.orm.public.SeedExecution.upsert({
        create: {
          name: input.name,
          version: input.version,
          checksum: input.checksum,
          status: SEED_STATUS_RUNNING,
        },
        update: { checksum: input.checksum, status: SEED_STATUS_RUNNING, error: null },
        conflictOn: ['name', 'version'],
      });

      const empty = await transaction.orm.public.RouterModelRegistry.where({
        parameterCountBillions: null,
        isLocal: false,
      })
        .where((registry) => registry.lifecycle.neq(ModelLifecycle.REMOVED))
        .select('id', 'modelKey')
        .all();
      const pinned = await transaction.orm.public.RouterAdminOverride.where({
        fieldName: PARAMETER_COUNT_PINNED_FIELD,
        isActive: true,
      })
        .select('profileId')
        .all();
      const pinnedIds = new Set(pinned.map((override) => override.profileId));

      let filled = 0;
      for (const row of empty) {
        const count = pinnedIds.has(row.id) ? null : lookupPublishedParameterCount(row.modelKey);
        if (count === null) {
          continue;
        }
        requireRow(
          await transaction.orm.public.RouterModelRegistry.where({ id: row.id }).updateFirst({
            parameterCountBillions: toDecimal(count.totalBillions),
            activeParameterCountBillions: toDecimal(count.activeBillions),
          }),
          'RouterModelRegistry',
        );
        filled += 1;
      }

      requireRow(
        await transaction.orm.public.SeedExecution.where({
          name: input.name,
          version: input.version,
        }).updateFirst({ status: SEED_STATUS_COMPLETED, completedAt: new Date(), error: null }),
        'SeedExecution',
      );

      this.logger.log(
        `applyOnce: filled ${String(filled)} of ${String(empty.length)} rows without a count for ${input.name} v${String(input.version)}`,
      );
      return { outcome: SeedApplyOutcome.APPLIED, filled, skipped: empty.length - filled };
    });
  }
}
