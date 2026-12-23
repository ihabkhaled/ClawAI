import { Module } from '@nestjs/common';

import { RunLedgerSettingsManager } from './managers/run-ledger-settings.manager';
import { RunLedgerSweeper } from './managers/run-ledger-sweeper.manager';
import { RunLedgerManager } from './managers/run-ledger.manager';
import { RunLedgerSettingsRepository } from './repositories/run-ledger-settings.repository';
import { RunLedgerRepository } from './repositories/run-ledger.repository';

/**
 * The run ledger: one claim per non-READ tool call of one user request, so a change happens once however many
 * lanes, fallbacks, tiers, steps or redeliveries ask for it. Used by the invoke path.
 */
@Module({
  providers: [
    RunLedgerManager,
    RunLedgerSettingsManager,
    RunLedgerSettingsRepository,
    RunLedgerRepository,
    RunLedgerSweeper,
  ],
  exports: [RunLedgerManager],
})
export class RunLedgerModule {}
